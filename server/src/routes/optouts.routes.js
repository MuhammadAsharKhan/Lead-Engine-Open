import express from 'express';
import { Lead, OptOut, optOutListQuerySchema, optOutSchema } from '@lead-engine/shared';
import { asyncHandler, parseBody, parseQuery } from '../http.js';
import { cancelOpenTasks } from '../services/followupService.js';

/** Leads of one workspace matching an opt-out value are hidden everywhere from now on. */
async function hideMatchingLeads(type, value, workspaceId) {
  const conditions = [];
  if (type === 'email') conditions.push({ 'emails.address': value });
  if (type === 'phone') conditions.push({ 'phones.e164': value });
  if (type === 'domain') conditions.push({ domain: value });
  const leads = await Lead.find({ workspaceId, $or: conditions }).select('_id');
  if (!leads.length) return 0;
  await Lead.updateMany(
    { workspaceId, _id: { $in: leads.map((lead) => lead._id) } },
    { $set: { optedOut: true } },
  );
  for (const lead of leads) await cancelOpenTasks(lead._id, workspaceId);
  return leads.length;
}

export function createOptOutsRouter() {
  const router = express.Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const query = parseQuery(optOutListQuerySchema, req);
      const filter = { workspaceId: req.workspaceId };
      if (query.type) filter.type = query.type;
      const optouts = await OptOut.find(filter).sort({ at: -1 }).limit(query.limit);
      res.json({ success: true, data: { optouts } });
    }),
  );

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const input = parseBody(optOutSchema, req);
      const value = input.value.trim().toLowerCase();
      const optout = await OptOut.findOneAndUpdate(
        { workspaceId: req.workspaceId, type: input.type, value },
        {
          $setOnInsert: {
            workspaceId: req.workspaceId,
            type: input.type,
            value,
            reason: input.reason,
            at: new Date(),
          },
        },
        { upsert: true, new: true },
      );
      const hiddenLeads = await hideMatchingLeads(input.type, value, req.workspaceId);
      res.status(201).json({ success: true, data: { optout, hiddenLeads } });
    }),
  );

  return router;
}
