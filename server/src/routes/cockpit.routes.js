import express from 'express';
import { Activity, CHANNELS, Lead, capOverrideSchema, loadSettings, queueQuerySchema } from '@lead-engine/shared';
import { asyncHandler, httpError, parseBody, parseQuery } from '../http.js';
import { countQueue, listQueue } from '../services/queueService.js';

export function createCockpitRouter() {
  const router = express.Router();

  router.get(
    '/queue',
    asyncHandler(async (req, res) => {
      const query = parseQuery(queueQuerySchema, req);
      const settings = await loadSettings(req.workspaceId);
      const page = await listQueue({
        mode: query.mode,
        channel: query.channel,
        limit: query.limit,
        cursor: query.cursor,
        settings,
        workspaceId: req.workspaceId,
      });
      res.json({ success: true, data: { ...page, mode: query.mode, channel: query.channel } });
    }),
  );

  router.get(
    '/counters',
    asyncHandler(async (req, res) => {
      const settings = await loadSettings(req.workspaceId);
      const now = new Date();
      const counters = { new: {}, followup: {} };
      for (const mode of ['new', 'followup']) {
        for (const channel of CHANNELS) {
          counters[mode][channel] = await countQueue({
            mode,
            channel,
            now,
            settings,
            workspaceId: req.workspaceId,
          });
        }
      }
      res.json({ success: true, data: { counters, generatedAt: now } });
    }),
  );

  /** The only way past a full cap: an explicit override that is written to the timeline. */
  router.post(
    '/override',
    asyncHandler(async (req, res) => {
      const { leadId, channel, note } = parseBody(capOverrideSchema, req);
      const lead = await Lead.findOne({ _id: leadId, workspaceId: req.workspaceId });
      if (!lead || lead.optedOut) throw httpError(404, 'Lead not found');

      const activity = await Activity.create({
        workspaceId: req.workspaceId,
        leadId: lead._id,
        type: 'cap_override',
        channel,
        summary: `Daily ${channel} cap overridden by hand`,
        at: new Date(),
        meta: note ? { note } : {},
      });
      res.status(201).json({ success: true, data: { activity } });
    }),
  );

  return router;
}
