import express from 'express';
import { Activity, Lead, Message, Task, idParamSchema, loadSettings } from '@lead-engine/shared';
import { asyncHandler, httpError, parseParams } from '../http.js';

export function createActivitiesRouter() {
  const router = express.Router();

  router.post(
    '/:id/undo',
    asyncHandler(async (req, res) => {
      const { id } = parseParams(idParamSchema, req);
      const activity = await Activity.findOne({ _id: id, workspaceId: req.workspaceId });
      if (!activity) throw httpError(404, 'Activity not found');
      if (activity.type !== 'sent') throw httpError(422, 'Only a sent message can be undone');
      if (activity.undoneAt) throw httpError(409, 'This activity was already undone');

      const settings = await loadSettings(req.workspaceId);
      const windowMs = Number(settings.undoSeconds ?? 30) * 1000;
      const age = Date.now() - new Date(activity.at).getTime();
      if (age > windowMs) {
        throw httpError(422, `The undo window (${settings.undoSeconds} seconds) has passed`);
      }

      const meta = activity.meta ?? {};
      const message = meta.messageId
        ? await Message.findOne({ _id: meta.messageId, workspaceId: req.workspaceId })
        : null;
      if (!message) throw httpError(404, 'The message of this activity no longer exists');
      if (message.status !== 'sent') throw httpError(409, 'This message can no longer be undone');

      const restored = await Message.findOneAndUpdate(
        { _id: message._id, workspaceId: req.workspaceId, status: 'sent' },
        { $set: { status: 'draft', sentAt: null } },
        { new: true },
      );
      if (!restored) throw httpError(409, 'This message can no longer be undone');

      if (Array.isArray(meta.createdTaskIds) && meta.createdTaskIds.length) {
        await Task.deleteMany({ workspaceId: req.workspaceId, _id: { $in: meta.createdTaskIds } });
      }

      const lead = await Lead.findOne({ _id: activity.leadId, workspaceId: req.workspaceId });
      if (lead) {
        lead.stage = meta.stage ?? lead.stage;
        lead.firstContactedAt = meta.firstContactedAt ?? null;
        lead.lastContactedAt = meta.lastContactedAt ?? null;
        lead.nextActionAt = meta.nextActionAt ?? undefined;
        await lead.save();
      }

      const now = new Date();
      activity.undoneAt = now;
      await activity.save();
      await Activity.create({
        workspaceId: req.workspaceId,
        leadId: activity.leadId,
        type: 'undo',
        summary: 'Message send undone',
        at: now,
        meta: { activityId: activity._id },
      });

      res.json({ success: true, data: { message: restored, lead, undoneAt: now } });
    }),
  );

  return router;
}
