import { loadSettings } from '@lead-engine/shared';
import { sendTelegram } from './telegramService.js';
import { todayData } from './todayService.js';

/** "Today: N to message, N follow-ups, N demos" (DOC-3 section 7). */
export function digestText({ toMessage, followUps, demos }) {
  return `Today: ${toMessage} to message, ${followUps} follow-ups, ${demos} demos`;
}

/** Local HH:mm in the workspace time zone, so the digest follows `defaultTz`. */
export function localClock(now, timeZone) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timeZone || 'UTC',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
}

/**
 * Send the digest of one workspace when it is enabled and the local clock matches `digest.time`.
 * `counts` exists so a test can pin the numbers.
 *
 * @returns {Promise<{ sent: boolean, reason?: string, text?: string }>}
 */
export async function runDigest({ now = new Date(), settings, counts, send = sendTelegram, workspaceId } = {}) {
  const active = settings ?? (await loadSettings(workspaceId));
  if (!active?.digest?.enabled) return { sent: false, reason: 'disabled' };

  const wanted = active.digest.time ?? '08:00';
  if (localClock(now, active.defaultTz) !== wanted) return { sent: false, reason: 'not the digest minute' };

  const data = counts ?? (await todayData({ now, workspaceId: workspaceId ?? active.workspaceId }));
  const text = digestText({
    toMessage: data.toMessageTotal ?? Object.values(data.toMessage ?? {}).reduce((sum, value) => sum + value, 0),
    followUps: data.followUpsDue,
    demos: data.demosToday,
  });

  const result = await send(text);
  return { ...result, text };
}
