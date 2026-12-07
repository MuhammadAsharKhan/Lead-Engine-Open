import express from 'express';
import { loadSettings, settingsPatchSchema } from '@lead-engine/shared';
import { asyncHandler, parseBody } from '../http.js';

const NESTED_KEYS = new Set(['sender', 'dailyCaps', 'digest']);

export function createSettingsRouter() {
  const router = express.Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const settings = await loadSettings(req.workspaceId);
      res.json({ success: true, data: { settings } });
    }),
  );

  router.patch(
    '/',
    asyncHandler(async (req, res) => {
      const patch = parseBody(settingsPatchSchema, req);
      const settings = await loadSettings(req.workspaceId);

      for (const [key, value] of Object.entries(patch)) {
        if (NESTED_KEYS.has(key)) {
          settings[key] = { ...(settings[key]?.toObject?.() ?? settings[key] ?? {}), ...value };
        } else {
          settings[key] = value;
        }
      }

      await settings.save();
      res.json({ success: true, data: { settings } });
    }),
  );

  return router;
}
