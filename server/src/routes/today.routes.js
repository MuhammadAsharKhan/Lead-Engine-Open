import express from 'express';
import { asyncHandler } from '../http.js';
import { todayData } from '../services/todayService.js';

export function createTodayRouter() {
  const router = express.Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      res.json({ success: true, data: await todayData({ workspaceId: req.workspaceId }) });
    }),
  );

  return router;
}
