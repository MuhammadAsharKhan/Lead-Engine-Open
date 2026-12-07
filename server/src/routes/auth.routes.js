import express from 'express';
import { Workspace } from '@lead-engine/shared';
import { asyncHandler } from '../http.js';

/**
 * Identity of the signed-in Firebase user. Sign-in and sign-out happen in the Firebase client
 * SDK, so the API has no login, logout or session endpoint of its own.
 */
export function createAuthRouter() {
  const router = express.Router();

  router.get(
    '/me',
    asyncHandler(async (req, res) => {
      const workspace = await Workspace.findById(req.workspaceId).select('name').lean();

      res.set('Cache-Control', 'no-store');
      res.json({
        success: true,
        data: {
          authenticated: true,
          user: {
            id: req.user.id,
            email: req.user.email,
            name: req.user.name,
            picture: req.user.picture,
          },
          workspace: {
            id: req.user.workspaceId,
            name: workspace?.name ?? null,
          },
          role: req.user.role,
        },
      });
    }),
  );

  return router;
}
