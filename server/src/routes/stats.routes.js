import express from 'express';
import { z } from 'zod';
import { STATS_GROUPS } from '../services/statsService.js';
import { computeStats } from '../services/statsService.js';
import { asyncHandler, parseQuery } from '../http.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export const statsQuerySchema = z
  .object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    groupBy: z.enum(STATS_GROUPS).default('country'),
  })
  .refine((query) => !query.from || !query.to || query.from < query.to, {
    message: 'The start of the range must be before its end',
    path: ['to'],
  });

export function createStatsRouter() {
  const router = express.Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const query = parseQuery(statsQuerySchema, req);
      const to = query.to ?? new Date();
      const from = query.from ?? new Date(to.getTime() - 30 * DAY_MS);
      const stats = await computeStats({ from, to, groupBy: query.groupBy, workspaceId: req.workspaceId });
      res.json({ success: true, data: stats });
    }),
  );

  return router;
}
