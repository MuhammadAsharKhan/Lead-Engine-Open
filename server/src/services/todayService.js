import {
  CHANNELS,
  Lead,
  OPEN_TASK_STATUSES,
  Task,
  loadSettings,
  requireWorkspaceId,
  zonedDayRange,
} from '@lead-engine/shared';
import { countQueue } from './queueService.js';

/**
 * Everything the Today screen and the Telegram digest need. One function so the two can
 * never disagree (DOC-3 section 4). "To message" is already capped by the remaining daily cap.
 */
export async function todayData({ now = new Date(), workspaceId } = {}) {
  const tenant = requireWorkspaceId(workspaceId);
  const settings = await loadSettings(tenant);

  const stats = {};
  const toMessage = {};
  for (const channel of CHANNELS) {
    const result = await countQueue({ mode: 'new', channel, now, settings, workspaceId: tenant });
    stats[channel] = result;
    toMessage[channel] = result.count;
  }

  const { start, end } = zonedDayRange(now, settings.defaultTz);
  const [followUpsDue, demosToday, repliesWaiting] = await Promise.all([
    Task.countDocuments({ workspaceId: tenant, kind: 'followup', status: { $in: OPEN_TASK_STATUSES }, dueAt: { $lte: now } }),
    Task.countDocuments({ workspaceId: tenant, kind: 'demo', status: { $in: OPEN_TASK_STATUSES }, dueAt: { $gte: start, $lt: end } }),
    Lead.countDocuments({ workspaceId: tenant, stage: 'replied', optedOut: { $ne: true } }),
  ]);

  return {
    generatedAt: now,
    toMessage,
    toMessageTotal: Object.values(toMessage).reduce((sum, value) => sum + value, 0),
    followUpsDue,
    demosToday,
    repliesWaiting,
    caps: stats,
  };
}
