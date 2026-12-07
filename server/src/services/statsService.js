import { Activity, Lead, Message, MessageTemplate, STAGE_RANK, requireWorkspaceId } from '@lead-engine/shared';

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_MESSAGES_FOR_DATA = 30;

export const STATS_GROUPS = ['country', 'industry', 'template', 'variant'];

function rate(numerator, denominator) {
  return denominator ? numerator / denominator : null;
}

function round(value, digits = 3) {
  return value === null ? null : Number(value.toFixed(digits));
}

function groupKeyFor(groupBy, { lead, firstMessage, templateNames }) {
  if (groupBy === 'country') return lead.country || 'unknown';
  if (groupBy === 'industry') return lead.industry || 'unknown';
  if (groupBy === 'template') {
    if (!firstMessage.templateId) return 'no template';
    return templateNames.get(String(firstMessage.templateId)) ?? 'deleted template';
  }
  return firstMessage.variant || 'none';
}

/**
 * Stats for one date range (DOC-3 section 6). The cohort is every lead whose **first**
 * message was sent inside the range; groups are built from the lead (country, industry) or
 * from that same first message (template, variant).
 *
 * @param {{ from: Date, to: Date, groupBy?: string, workspaceId: unknown }} query
 */
export async function computeStats({ from, to, groupBy = 'country', workspaceId }) {
  const tenant = requireWorkspaceId(workspaceId);
  const cohortMessages = await Message.find({
    workspaceId: tenant,
    kind: 'first',
    status: 'sent',
    sentAt: { $gte: from, $lt: to },
  })
    .select('leadId templateId variant sentAt')
    .lean();

  // A lead can have first messages on several channels; the earliest one defines the cohort.
  const firstByLead = new Map();
  for (const message of cohortMessages) {
    const key = String(message.leadId);
    const current = firstByLead.get(key);
    if (!current || message.sentAt < current.sentAt) firstByLead.set(key, message);
  }

  const leadIds = [...firstByLead.keys()];
  const empty = {
    range: { from, to },
    groupBy,
    totals: {
      messages: 0,
      replied: 0,
      demoBooked: 0,
      demoDone: 0,
      won: 0,
      replyRate: null,
      demoRate: null,
      closeRate: null,
      avgDaysToClose: null,
    },
    groups: [],
  };
  if (!leadIds.length) return empty;

  const [leads, replies, stageChanges, templateDocs] = await Promise.all([
    Lead.find({ workspaceId: tenant, _id: { $in: leadIds } })
      .select('name country industry stage firstContactedAt updatedAt')
      .lean(),
    Message.find({ workspaceId: tenant, leadId: { $in: leadIds }, replyType: { $ne: null } })
      .select('leadId')
      .lean(),
    Activity.find({ workspaceId: tenant, leadId: { $in: leadIds }, type: 'stage_change' })
      .select('leadId meta at')
      .lean(),
    MessageTemplate.find({ workspaceId: tenant }).select('name').lean(),
  ]);

  const repliedLeads = new Set(replies.map((message) => String(message.leadId)));
  const templateNames = new Map(templateDocs.map((template) => [String(template._id), template.name]));

  // Highest stage ever reached, from the stage_change log plus the current stage.
  const reached = new Map();
  const wonAt = new Map();
  for (const activity of stageChanges) {
    const leadId = String(activity.leadId);
    const to = activity.meta?.to;
    if (to in STAGE_RANK) reached.set(leadId, Math.max(reached.get(leadId) ?? -1, STAGE_RANK[to]));
    if (to === 'won' && !wonAt.has(leadId)) wonAt.set(leadId, activity.at);
  }

  const rows = [];
  for (const lead of leads) {
    const leadId = String(lead._id);
    const firstMessage = firstByLead.get(leadId);
    const currentRank = STAGE_RANK[lead.stage] ?? -1;
    rows.push({
      lead,
      firstMessage,
      key: groupKeyFor(groupBy, { lead, firstMessage, templateNames }),
      replied: repliedLeads.has(leadId),
      reached: Math.max(reached.get(leadId) ?? -1, currentRank),
      won: lead.stage === 'won',
      wonDate: wonAt.get(leadId) ?? (lead.stage === 'won' ? lead.updatedAt : null),
      startedAt: lead.firstContactedAt ?? firstMessage.sentAt ?? null,
    });
  }

  const summarize = (subset) => {
    const messages = subset.length;
    const replied = subset.filter((row) => row.replied).length;
    const demoBooked = subset.filter((row) => row.reached >= STAGE_RANK.demo_booked).length;
    const demoDone = subset.filter((row) => row.reached >= STAGE_RANK.demo_done).length;
    const wonRows = subset.filter((row) => row.won);
    const durations = wonRows
      .filter((row) => row.startedAt && row.wonDate)
      .map((row) => (new Date(row.wonDate) - new Date(row.startedAt)) / DAY_MS)
      .filter((days) => Number.isFinite(days) && days >= 0);

    return {
      messages,
      replied,
      demoBooked,
      demoDone,
      won: wonRows.length,
      replyRate: round(rate(replied, messages)),
      demoRate: round(rate(demoBooked, messages)),
      closeRate: round(rate(wonRows.length, demoDone)),
      avgDaysToClose: durations.length
        ? round(durations.reduce((sum, days) => sum + days, 0) / durations.length, 1)
        : null,
      enoughData: messages >= MIN_MESSAGES_FOR_DATA,
    };
  };

  const byKey = new Map();
  for (const row of rows) {
    if (!byKey.has(row.key)) byKey.set(row.key, []);
    byKey.get(row.key).push(row);
  }

  const groups = [...byKey.entries()]
    .map(([key, subset]) => ({ key, ...summarize(subset) }))
    .sort((left, right) => right.messages - left.messages || left.key.localeCompare(right.key));

  return { range: { from, to }, groupBy, totals: summarize(rows), groups };
}
