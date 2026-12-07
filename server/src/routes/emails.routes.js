import express from 'express';
import { Activity, Lead, bouncedSchema, isUsableEmail } from '@lead-engine/shared';
import { asyncHandler, httpError, parseBody } from '../http.js';

export function createEmailsRouter() {
  const router = express.Router();

  /** "Mark bounced": that address becomes invalid and the lead is tagged when none is left. */
  router.post(
    '/bounced',
    asyncHandler(async (req, res) => {
      const { leadId, address } = parseBody(bouncedSchema, req);
      const lead = await Lead.findOne({ _id: leadId, workspaceId: req.workspaceId });
      if (!lead) throw httpError(404, 'Lead not found');

      const target = address.trim().toLowerCase();
      const email = lead.emails.find((entry) => entry.address.toLowerCase() === target);
      if (!email) throw httpError(404, 'That address is not on this lead');

      const now = new Date();
      email.verified = 'invalid';
      email.bouncedAt = now;

      const stillUsable = lead.emails.some((entry) => entry !== email && isUsableEmail(entry));
      if (!stillUsable && !lead.tags.includes('bounced')) lead.tags.push('bounced');
      await lead.save();

      const activity = await Activity.create({
        workspaceId: req.workspaceId,
        leadId: lead._id,
        type: 'bounce',
        channel: 'email',
        summary: `Email bounced: ${target}`,
        at: now,
        meta: { address: target },
      });

      res.json({ success: true, data: { lead, activity, tagged: !stillUsable } });
    }),
  );

  return router;
}
