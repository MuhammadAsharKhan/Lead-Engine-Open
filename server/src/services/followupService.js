import { DEFAULTS, OPEN_TASK_STATUSES, Task, requireWorkspaceId } from '@lead-engine/shared';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Creates one task per follow-up day, counted from the first send.
 * Upserts keyed by the source message so a retry never multiplies tasks.
 */
export async function createFollowUpTasks({ leadId, sentAt, followUpDays, sourceMessageId, workspaceId }) {
  const tenant = requireWorkspaceId(workspaceId);
  const days = Array.isArray(followUpDays) && followUpDays.length ? followUpDays : DEFAULTS.followUpDays;
  const base = new Date(sentAt).getTime();

  await Task.bulkWrite(
    days.map((offset, index) => ({
      updateOne: {
        filter: { workspaceId: tenant, leadId, kind: 'followup', step: index + 1, sourceMessageId },
        update: {
          $setOnInsert: {
            workspaceId: tenant,
            leadId,
            kind: 'followup',
            step: index + 1,
            dueAt: new Date(base + offset * DAY_MS),
            status: 'open',
            ruleId: `followup-${index + 1}`,
            sourceMessageId,
          },
        },
        upsert: true,
      },
    })),
  );

  return Task.find({ workspaceId: tenant, sourceMessageId }).sort({ step: 1 });
}

/** Marks the follow-up task of this step done. Follow-ups never create new tasks. */
export async function completeFollowUpTask({ leadId, step, workspaceId }) {
  const tenant = requireWorkspaceId(workspaceId);
  return Task.findOneAndUpdate(
    { workspaceId: tenant, leadId, kind: 'followup', step, status: { $in: OPEN_TASK_STATUSES } },
    { $set: { status: 'done' } },
    { new: true },
  );
}

/** Cancels every task still pending for the lead. */
export async function cancelOpenTasks(leadId, workspaceId) {
  const tenant = requireWorkspaceId(workspaceId);
  const result = await Task.updateMany(
    { workspaceId: tenant, leadId, status: { $in: OPEN_TASK_STATUSES } },
    { $set: { status: 'cancelled' } },
  );
  return result.modifiedCount;
}

/** Moves a pending follow-up task, if there is one, to the given date. */
export async function rescheduleOpenTask(leadId, dueAt, workspaceId) {
  const tenant = requireWorkspaceId(workspaceId);
  const task = await Task.findOne({
    workspaceId: tenant,
    leadId,
    kind: 'followup',
    status: { $in: OPEN_TASK_STATUSES },
  }).sort({ dueAt: 1 });
  if (!task) return null;
  task.dueAt = dueAt;
  task.status = 'snoozed';
  await task.save();
  return task;
}
