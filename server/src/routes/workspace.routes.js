import express from 'express';
import { Workspace, workspacePatchSchema } from '@lead-engine/shared';
import { asyncHandler, httpError, parseBody } from '../http.js';

/** The workspace comes from the verified token, never from the request body. */
export function createWorkspaceRouter() {
  const router = express.Router();

  router.patch(
    '/',
    asyncHandler(async (req, res) => {
      const { name } = parseBody(workspacePatchSchema, req);
      const workspace = await Workspace.findByIdAndUpdate(req.workspaceId, { name }, { new: true });
      if (!workspace) throw httpError(404, 'Workspace not found');

      res.json({
        success: true,
        data: { workspace: { id: String(workspace._id), name: workspace.name } },
      });
    }),
  );

  return router;
}
