import cron from 'node-cron';
import { Workspace } from '@lead-engine/shared';
import { runDigest } from '../services/digestService.js';

/**
 * The digest job ticks every minute. It walks the workspaces and `runDigest` decides, per
 * workspace, whether this is the configured minute in that workspace's `defaultTz`. One
 * schedule therefore serves every tenant and survives settings changes without a new timer.
 */
export function startDigestJob({ schedule = '* * * * *', log = console } = {}) {
  return cron.schedule(schedule, async () => {
    let workspaces;
    try {
      workspaces = await Workspace.find({}).select('_id').lean();
    } catch (error) {
      log.error(`Telegram digest failed: ${error.message}`);
      return;
    }

    for (const workspace of workspaces) {
      try {
        const result = await runDigest({ workspaceId: workspace._id });
        if (result.sent) log.log(`Telegram digest sent (${workspace._id}): ${result.text}`);
        else if (result.reason && result.reason !== 'disabled' && result.reason !== 'not the digest minute') {
          log.error(`Telegram digest failed (${workspace._id}): ${result.reason}`);
        }
      } catch (error) {
        log.error(`Telegram digest failed (${workspace._id}): ${error.message}`);
      }
    }
  });
}
