import express from 'express';
import { asyncHandler } from '../http.js';
import { dumpDatabase } from '../services/backupService.js';

export function createAdminRouter() {
  const router = express.Router();

  router.post(
    '/backup',
    asyncHandler(async (req, res) => {
      // A tenant-level backup, so an admin export can never contain another workspace.
      const result = await dumpDatabase({ workspaceId: req.workspaceId });
      res.status(201).json({ success: true, data: result });
    }),
  );

  return router;
}
