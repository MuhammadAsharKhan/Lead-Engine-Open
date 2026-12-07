import { createHmac, timingSafeEqual } from 'node:crypto';
import { Activity, Lead, STAGE_RANK, Task, requireWorkspaceId } from '@lead-engine/shared';
import { moveStage } from './stageService.js';
import { sendTelegram } from './telegramService.js';

/**
 * Cal.com signs the raw request body with HMAC-SHA256 and sends the hex digest in
 * `X-Cal-Signature-256` (docs.cal.com, webhooks). If Cal.com changes the header or
 * algorithm this one function is the place to change it.
 */
export function calcomSignature(rawBody, secret) {
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}

export function verifyCalcomSignature({ rawBody, secret, signature }) {
  if (!secret || !signature || !rawBody) return false;
  const expected = Buffer.from(calcomSignature(rawBody, secret), 'utf8');
  const given = Buffer.from(String(signature).trim().toLowerCase(), 'utf8');
  return expected.length === given.length && timingSafeEqual(expected, given);
}

function bookingTime(booking) {
  const start = new Date(booking.startTime);
  return Number.isNaN(start.getTime()) ? null : start;
}

/**
 * Match the attendee to a lead by `leads.emails.address`; on a match move to `demo_booked`,
 * add a demo task at the meeting time and an activity; otherwise alert Telegram (DOC-3 §7).
 *
 * The webhook is public, so the workspace comes from the booking URL the tenant configured;
 * a booking is only ever matched against leads of that one workspace.
 *
 * @returns {Promise<{ matched: boolean, leadId?: string, stage?: string, taskId?: string|null,
 *   alerted: boolean }>}
 */
export async function handleCalcomBooking(payload, { send = sendTelegram, workspaceId } = {}) {
  const tenant = requireWorkspaceId(workspaceId);
  const booking = payload?.payload ?? payload;
  const attendee = booking?.attendees?.[0];
  const email = String(attendee?.email ?? '').trim().toLowerCase();
  const start = bookingTime(booking ?? {});

  const lead = email
    ? await Lead.findOne({ workspaceId: tenant, 'emails.address': email, optedOut: { $ne: true } }).exec()
    : null;

  if (!lead) {
    const alert = await send(
      `Unmatched booking: ${email || 'unknown attendee'} at ${start ? start.toISOString() : 'unknown time'}`,
    );
    return { matched: false, alerted: alert.sent };
  }

  // Forward-only: a lead already further along keeps its stage.
  if (STAGE_RANK.demo_booked > (STAGE_RANK[lead.stage] ?? -1)) {
    await moveStage(lead, 'demo_booked', {
      manual: false,
      reason: 'Cal.com booking',
      at: new Date(),
      workspaceId: tenant,
    });
    await lead.save();
  }

  let task = null;
  let created = false;
  if (start) {
    task = await Task.findOne({ workspaceId: tenant, leadId: lead._id, kind: 'demo', dueAt: start }).exec();
    if (!task) {
      task = await Task.create({
        workspaceId: tenant,
        leadId: lead._id,
        kind: 'demo',
        dueAt: start,
        status: 'open',
        ruleId: 'calcom-booking',
      });
      created = true;
    }
  }

  // A retried delivery must not add a second activity for the same booking.
  if (created || !start) {
    await Activity.create({
      workspaceId: tenant,
      leadId: lead._id,
      type: 'demo',
      summary: `Demo booked for ${start ? start.toISOString() : 'an unknown time'}`,
      at: new Date(),
      meta: { source: 'calcom', bookingUid: booking.uid ?? null, attendee: email },
    });
  }

  const alert = await send(
    `New demo booked: ${lead.name} at ${start ? start.toISOString() : 'an unknown time'}`,
  );

  return {
    matched: true,
    leadId: String(lead._id),
    stage: lead.stage,
    taskId: task ? String(task._id) : null,
    alerted: alert.sent,
  };
}
