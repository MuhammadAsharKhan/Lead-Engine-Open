import {
  DEFAULTS,
  Lead,
  Message,
  MessageTemplate,
  OPEN_TASK_STATUSES,
  Task,
  effectiveCap,
  isUsableEmail,
  isWhatsAppCapable,
  leadSendWindow,
  loadSettings,
  requireWorkspaceId,
  zonedDayRange,
  zonedParts,
} from '@lead-engine/shared';

const DAY_MS = 24 * 60 * 60 * 1000;
const CANDIDATE_LIMIT = 5000;

/** Channel eligibility (DOCUMENTATION-4 section 3). */
function isChannelEligible(lead, channel) {
  if (channel === 'whatsapp') return isWhatsAppCapable(lead);
  if (channel === 'email') {
    return (lead.emails ?? []).some((email) => isUsableEmail(email) && !email.bouncedAt);
  }
  if (channel === 'linkedin') return Boolean(lead.social?.linkedin) || Boolean(lead.name);
  return false;
}

/** The address or number the cockpit would use, after the same eligibility rules. */
function channelContact(lead, channel) {
  if (channel === 'email') {
    const email = (lead.emails ?? []).find((entry) => isUsableEmail(entry) && !entry.bouncedAt);
    return email
      ? {
          address: email.address,
          verified: email.verified ?? 'unknown',
          mxOk: email.mxOk ?? null,
          bouncedAt: email.bouncedAt ?? null,
        }
      : null;
  }
  if (channel === 'whatsapp') {
    const phone = (lead.phones ?? []).find((entry) => entry.type === 'mobile' && entry.e164);
    return phone ? { e164: phone.e164, type: phone.type } : null;
  }
  return lead.social?.linkedin ? { linkedin: lead.social.linkedin } : null;
}

/** Working day and send window of the lead's country, in its own time zone. */
function sendWindowState(lead, settings, now) {
  const { tz, window, workingDays } = leadSendWindow(lead, settings);
  const parts = zonedParts(now, tz);
  const minutes = parts.hour * 60 + parts.minute;
  const start = window?.start ?? DEFAULTS.sendWindow.start;
  const end = window?.end ?? DEFAULTS.sendWindow.end;
  const [startHour, startMinute] = start.split(':').map(Number);
  const [endHour, endMinute] = end.split(':').map(Number);
  const insideHours = minutes >= startHour * 60 + startMinute && minutes < endHour * 60 + endMinute;
  return {
    open: workingDays.includes(parts.weekday) && insideHours,
    tz,
    localTime: `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`,
    window,
  };
}

/** A lead contacted too recently stays out of the queue. */
function contactedTooRecently(lead, settings, now) {
  if (!lead.lastContactedAt) return false;
  const minDays = Number(settings?.minDaysBetweenContacts ?? DEFAULTS.minDaysBetweenContacts);
  if (minDays <= 0) return false;
  return now.getTime() - new Date(lead.lastContactedAt).getTime() < minDays * DAY_MS;
}

function snoozedUntilFuture(lead, now) {
  return Boolean(lead.nextActionAt) && new Date(lead.nextActionAt).getTime() > now.getTime();
}

function tierRank(tier) {
  if (tier === 'A') return 0;
  if (tier === 'B') return 1;
  if (tier === 'C') return 2;
  return 3;
}

/** New mode: stage `new` only, ordered by tier, then score, then oldest. */
function compareNewMode(a, b) {
  const byTier = tierRank(a.tier) - tierRank(b.tier);
  if (byTier !== 0) return byTier;
  const byScore = (b.score ?? 0) - (a.score ?? 0);
  if (byScore !== 0) return byScore;
  return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
}

async function newModeCandidates(channel, settings, now, workspaceId) {
  const leads = await Lead.find({ workspaceId, stage: 'new', optedOut: { $ne: true } })
    .sort({ createdAt: 1 })
    .limit(CANDIDATE_LIMIT);

  // New mode needs a draft for the channel, or a template that can make one (DOC-4 section 3).
  const [draftLeadIds, templateExists] = await Promise.all([
    Message.distinct('leadId', { workspaceId, channel, kind: 'first', step: 0, status: 'draft' }),
    MessageTemplate.exists({ workspaceId, channel, kind: 'first', step: 0, active: true }),
  ]);
  const withDraft = new Set(draftLeadIds.map(String));

  return leads
    .filter((lead) => Boolean(templateExists) || withDraft.has(String(lead._id)))
    .filter((lead) => isChannelEligible(lead, channel))
    .filter((lead) => !contactedTooRecently(lead, settings, now))
    .filter((lead) => !snoozedUntilFuture(lead, now))
    .sort(compareNewMode)
    .map((lead) => ({ lead, task: null }));
}

/** Follow-up mode: leads with a pending follow-up task that is due, ordered by dueAt. */
async function followUpCandidates(channel, settings, now, workspaceId) {
  const tasks = await Task.find({
    workspaceId,
    kind: 'followup',
    status: { $in: OPEN_TASK_STATUSES },
    dueAt: { $lte: now },
  })
    .sort({ dueAt: 1 })
    .limit(CANDIDATE_LIMIT);
  if (!tasks.length) return [];

  const leadIds = [...new Set(tasks.map((task) => String(task.leadId)))];
  const leads = await Lead.find({
    workspaceId,
    _id: { $in: leadIds },
    optedOut: { $ne: true },
    stage: { $nin: ['do_not_contact', 'won', 'lost'] },
  });
  const byId = new Map(leads.map((lead) => [String(lead._id), lead]));

  const entries = [];
  const seen = new Set();
  for (const task of tasks) {
    const key = String(task.leadId);
    if (seen.has(key)) continue;
    const lead = byId.get(key);
    if (!lead) continue;
    if (!isChannelEligible(lead, channel)) continue;
    if (contactedTooRecently(lead, settings, now)) continue;
    if (snoozedUntilFuture(lead, now)) continue;
    seen.add(key);
    entries.push({ lead, task });
  }
  return entries;
}

async function candidatesFor(mode, channel, settings, now, workspaceId) {
  return mode === 'followup'
    ? followUpCandidates(channel, settings, now, workspaceId)
    : newModeCandidates(channel, settings, now, workspaceId);
}

async function draftFor(leadId, channel, mode, task, workspaceId) {
  if (mode === 'followup') {
    return Message.findOne({ workspaceId, leadId, channel, kind: 'followup', step: task?.step ?? 0, status: 'draft' });
  }
  return Message.findOne({ workspaceId, leadId, channel, kind: 'first', step: 0, status: 'draft' });
}

/** Queue page. Out-of-window leads come last and are marked `window.open: false`. */
export async function listQueue({
  mode = 'new',
  channel = 'email',
  limit = 20,
  cursor = 0,
  now = new Date(),
  settings,
  workspaceId,
} = {}) {
  const tenant = requireWorkspaceId(workspaceId ?? settings?.workspaceId);
  const config = settings ?? (await loadSettings(tenant));
  const candidates = await candidatesFor(mode, channel, config, now, tenant);

  const openNow = [];
  const later = [];
  for (const entry of candidates) {
    const window = sendWindowState(entry.lead, config, now);
    (window.open ? openNow : later).push({ ...entry, window });
  }
  const ordered = [...openNow, ...later];
  const page = ordered.slice(cursor, cursor + limit);

  const items = [];
  for (const entry of page) {
    items.push({
      lead: entry.lead.toObject({ depopulate: false }),
      task: entry.task ? entry.task.toObject() : null,
      draft: (await draftFor(entry.lead._id, channel, mode, entry.task, tenant))?.toObject() ?? null,
      contact: channelContact(entry.lead, channel),
      window: entry.window,
    });
  }

  const nextCursor = cursor + limit < ordered.length ? String(cursor + limit) : null;
  return { items, nextCursor, total: ordered.length, inWindow: openNow.length };
}

/** Sends counted for the channel today, in `Setting.defaultTz`. */
async function sentToday(channel, settings, now, workspaceId) {
  const tz = settings?.defaultTz ?? 'UTC';
  const { start, end } = zonedDayRange(now, tz);
  return Message.countDocuments({ workspaceId, channel, status: 'sent', sentAt: { $gte: start, $lt: end } });
}

/**
 * Queue size capped by the remaining daily cap. `GET /today` and `GET /cockpit/counters`
 * both call this, so the two can never disagree.
 */
export async function countQueue({ mode = 'new', channel = 'email', now = new Date(), settings, workspaceId } = {}) {
  const tenant = requireWorkspaceId(workspaceId ?? settings?.workspaceId);
  const config = settings ?? (await loadSettings(tenant));
  const candidates = await candidatesFor(mode, channel, config, now, tenant);
  const queue = candidates.filter((entry) => sendWindowState(entry.lead, config, now).open).length;
  const cap = effectiveCap(channel, config, now);
  const sent = await sentToday(channel, config, now, tenant);
  const remaining = Math.max(0, cap - sent);
  return { queue, cap, sent, remaining, count: Math.min(queue, remaining) };
}
