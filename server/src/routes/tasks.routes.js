import express from 'express';
import { Task, idParamSchema, taskListQuerySchema, taskPatchSchema } from '@lead-engine/shared';
import { asyncHandler, httpError, parseBody, parseParams, parseQuery } from '../http.js';

export function createTasksRouter() {
  const router = express.Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const query = parseQuery(taskListQuerySchema, req);
      const filter = { workspaceId: req.workspaceId };
      if (query.leadId) filter.leadId = query.leadId;
      if (query.kind) filter.kind = query.kind;
      if (query.status) filter.status = query.status;
      if (query.dueBefore) filter.dueAt = { $lte: query.dueBefore };
      const tasks = await Task.find(filter).sort({ dueAt: 1 }).limit(query.limit);
      res.json({ success: true, data: { tasks } });
    }),
  );

  router.patch(
    '/:id',
    asyncHandler(async (req, res) => {
      const { id } = parseParams(idParamSchema, req);
      const input = parseBody(taskPatchSchema, req);
      const task = await Task.findOneAndUpdate(
        { _id: id, workspaceId: req.workspaceId },
        { $set: input },
        { new: true, runValidators: true },
      );
      if (!task) throw httpError(404, 'Task not found');
      res.json({ success: true, data: { task } });
    }),
  );

  return router;
}
