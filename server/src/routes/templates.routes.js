import express from 'express';
import { z } from 'zod';
import {
  CHANNELS,
  MESSAGE_KINDS,
  MessageTemplate,
  idParamSchema,
  templateCreateSchema,
  templatePatchSchema,
} from '@lead-engine/shared';
import { asyncHandler, httpError, parseBody, parseParams, parseQuery } from '../http.js';

/** Same rule as every other list route: an operator object in the query answers 400. */
const templateListQuerySchema = z.object({
  channel: z.enum(CHANNELS).optional(),
  kind: z.enum(MESSAGE_KINDS).optional(),
  active: z.enum(['true', 'false']).optional(),
});

export function createTemplatesRouter() {
  const router = express.Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const query = parseQuery(templateListQuerySchema, req);
      const filter = { workspaceId: req.workspaceId };
      if (query.channel) filter.channel = query.channel;
      if (query.kind) filter.kind = query.kind;
      if (query.active) filter.active = query.active === 'true';
      const templates = await MessageTemplate.find(filter).sort({ channel: 1, kind: 1, step: 1, variant: 1 });
      res.json({ success: true, data: { templates } });
    }),
  );

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const input = parseBody(templateCreateSchema, req);
      const template = await MessageTemplate.create({ ...input, workspaceId: req.workspaceId });
      res.status(201).json({ success: true, data: { template } });
    }),
  );

  router.patch(
    '/:id',
    asyncHandler(async (req, res) => {
      const { id } = parseParams(idParamSchema, req);
      const input = parseBody(templatePatchSchema, req);
      const template = await MessageTemplate.findOneAndUpdate(
        { _id: id, workspaceId: req.workspaceId },
        { $set: input },
        { new: true, runValidators: true },
      );
      if (!template) throw httpError(404, 'Template not found');
      res.json({ success: true, data: { template } });
    }),
  );

  return router;
}
