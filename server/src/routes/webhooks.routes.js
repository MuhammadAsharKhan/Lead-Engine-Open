import express from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { config } from '../config.js';
import { asyncHandler } from '../http.js';
import { handleCalcomBooking, verifyCalcomSignature } from '../services/calcomService.js';

const attendeeSchema = z.object({
  email: z.string().trim().email(),
  name: z.string().trim().max(200).optional(),
});

export const calcomBookingSchema = z.object({
  triggerEvent: z.string().optional(),
  payload: z
    .object({
      uid: z.string().optional(),
      title: z.string().optional(),
      startTime: z.string().trim().min(1),
      attendees: z.array(attendeeSchema).min(1),
    })
    .optional(),
  startTime: z.string().trim().min(1).optional(),
  attendees: z.array(attendeeSchema).min(1).optional(),
  uid: z.string().optional(),
});

/** Public by design: Cal.com cannot log in, so the HMAC signature is the only gate. */
export function createWebhooksRouter() {
  const router = express.Router();

  router.post(
    '/calcom',
    asyncHandler(async (req, res) => {
      const env = config();
      if (!env.calcomWebhookSecret) {
        res.status(503).json({ success: false, message: 'Cal.com webhook is not configured' });
        return;
      }

      // The workspace is part of the URL each tenant registers with Cal.com. It is only a
      // lookup key: the signature still has to match, and the booking is matched inside it.
      const workspaceId = String(req.query.workspace ?? '').trim();
      if (!mongoose.isValidObjectId(workspaceId)) {
        res.status(400).json({
          success: false,
          message: 'Add the workspace id to the webhook URL: /api/webhooks/calcom?workspace=<id>',
        });
        return;
      }

      const signature = req.get('x-cal-signature-256') ?? req.get('x-cal-signature');
      const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
      if (!verifyCalcomSignature({ rawBody, secret: env.calcomWebhookSecret, signature })) {
        res.status(401).json({ success: false, message: 'Invalid webhook signature' });
        return;
      }

      const parsed = calcomBookingSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          message: 'Invalid booking payload',
          problems: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
        });
        return;
      }

      const result = await handleCalcomBooking(parsed.data, { workspaceId });
      res.json({ success: true, data: result });
    }),
  );

  return router;
}
