import express from 'express';
import multer from 'multer';
import { parse as parseCsv } from 'csv-parse/sync';
import { stringify as stringifyCsv } from 'csv-stringify/sync';
import {
  Activity,
  Lead,
  Message,
  Task,
  exportQuerySchema,
  idParamSchema,
  importRowSchema,
  importSchema,
  isUsableEmail,
  isWhatsAppCapable,
  leadCreateSchema,
  leadListQuerySchema,
  leadPatchSchema,
  leadSkipSchema,
  leadSnoozeSchema,
  leadStageSchema,
  loadSettings,
  mergeSchema,
  normalizePhone,
  regenerateSchema,
  startOfDayInTz,
  toBusinessDomain,
} from '@lead-engine/shared';
import { generateDraft } from '@lead-engine/scoring';
import { asyncHandler, httpError, parseBody, parseParams, parseQuery } from '../http.js';
import {
  applySocialFallback,
  createLead,
  findDuplicate,
  findOptOut,
  normalizeLeadInput,
  socialPlatformFor,
} from '../services/leadService.js';
import { cancelOpenTasks, rescheduleOpenTask } from '../services/followupService.js';
import { moveStage } from '../services/stageService.js';
import { writeOptOutsForLead } from '../services/optOutService.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildLeadFilter(query, workspaceId) {
  const filter = { workspaceId, optedOut: { $ne: true }, stage: query.stage ?? { $ne: 'do_not_contact' } };
  if (query.country) filter.country = query.country.toUpperCase();
  if (query.industry) filter.industry = new RegExp(`^${escapeRegex(query.industry)}$`, 'i');
  if (query.tier) filter.tier = query.tier;
  if (query.source) filter['source.type'] = query.source;
  if (query.q) {
    const pattern = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ name: pattern }, { city: pattern }, { domain: pattern }, { industry: pattern }];
  }
  return filter;
}

function applyContactFilters(leads, query) {
  let result = leads;
  if (query.hasEmail !== undefined) {
    result = result.filter((lead) => lead.emails.some(isUsableEmail) === query.hasEmail);
  }
  if (query.hasWhatsapp !== undefined) {
    result = result.filter((lead) => isWhatsAppCapable(lead) === query.hasWhatsapp);
  }
  return result;
}

async function loadVisibleLead(id, workspaceId) {
  const lead = await Lead.findOne({ _id: id, workspaceId });
  if (!lead || lead.optedOut || lead.stage === 'do_not_contact') {
    throw httpError(404, 'Lead not found');
  }
  return lead;
}

/** Derives the time zone of a country from the settings, if it is configured. */
function tzForCountry(settings, country) {
  const entry = (settings.countryConfig ?? []).find((config) => config.country === country);
  return entry?.tz;
}

export function createLeadsRouter() {
  const router = express.Router();

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const query = parseQuery(leadListQuerySchema, req);
      const leads = await Lead.find(buildLeadFilter(query, req.workspaceId)).sort({ createdAt: -1 }).limit(2000);
      const filtered = applyContactFilters(leads, query);
      const page = filtered.slice(query.offset, query.offset + query.limit);
      res.json({
        success: true,
        data: { leads: page, total: filtered.length, limit: query.limit, offset: query.offset },
      });
    }),
  );

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const input = parseBody(leadCreateSchema, req);
      const lead = await createLead(req.workspaceId, input);
      res.status(201).json({ success: true, data: { lead } });
    }),
  );

  router.get(
    '/export',
    asyncHandler(async (req, res) => {
      const query = parseQuery(exportQuerySchema, req);
      const leads = await Lead.find(buildLeadFilter(query, req.workspaceId)).sort({ createdAt: -1 }).limit(5000);
      const rows = applyContactFilters(leads, query).map((lead) => ({
        name: lead.name,
        industry: lead.industry ?? '',
        country: lead.country ?? '',
        city: lead.city ?? '',
        address: lead.address ?? '',
        website: lead.website ?? '',
        domain: lead.domain ?? '',
        mobile: lead.phones.find((phone) => phone.type === 'mobile')?.e164 ?? '',
        landline: lead.phones.find((phone) => phone.type === 'landline')?.e164 ?? '',
        email: lead.emails[0]?.address ?? '',
        email_verified: lead.emails[0]?.verified ?? '',
        stage: lead.stage,
        tier: lead.tier ?? '',
        score: lead.score ?? '',
        tags: lead.tags.join('|'),
        notes: lead.notes ?? '',
        created_at: lead.createdAt?.toISOString() ?? '',
      }));
      res.type('text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="leads.csv"');
      res.send(stringifyCsv(rows, { header: true }));
    }),
  );

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const { id } = parseParams(idParamSchema, req);
      const lead = await loadVisibleLead(id, req.workspaceId);
      const [messages, tasks, activities] = await Promise.all([
        Message.find({ workspaceId: req.workspaceId, leadId: lead._id }).sort({ createdAt: -1 }).limit(200),
        Task.find({ workspaceId: req.workspaceId, leadId: lead._id }).sort({ dueAt: 1 }).limit(200),
        Activity.find({ workspaceId: req.workspaceId, leadId: lead._id }).sort({ at: -1 }).limit(200),
      ]);
      res.json({ success: true, data: { lead, messages, tasks, activities } });
    }),
  );

  router.patch(
    '/:id',
    asyncHandler(async (req, res) => {
      const { id } = parseParams(idParamSchema, req);
      const input = parseBody(leadPatchSchema, req);
      const updates = { ...input };
      delete updates.domain;
      const unset = {};

      // `domain` is always derived from an explicit domain or the website, never stored raw or as null.
      if ('website' in input || 'domain' in input) {
        const domain = toBusinessDomain('domain' in input ? input.domain : input.website);
        if (domain) {
          updates.domain = domain;
        } else {
          unset.domain = '';
          // A blocked host belongs in `social`; only that field is touched, so other profiles survive.
          const platform = socialPlatformFor(input.website);
          if (platform) {
            const website = input.website.trim();
            if ('social' in input) updates.social = { ...input.social, [platform]: website };
            else updates[`social.${platform}`] = website;
          }
        }
      }
      if (Array.isArray(input.emails)) {
        updates.emails = input.emails.map((email) => ({
          ...email,
          address: email.address.trim().toLowerCase(),
        }));
      }
      if (input.country) updates.country = input.country.toUpperCase();

      const update = {};
      if (Object.keys(updates).length) update.$set = updates;
      if (Object.keys(unset).length) update.$unset = unset;

      const updated = await Lead.findOneAndUpdate(
        { _id: id, workspaceId: req.workspaceId, optedOut: { $ne: true }, stage: { $ne: 'do_not_contact' } },
        update,
        { new: true, runValidators: true },
      );
      if (!updated) throw httpError(404, 'Lead not found');
      res.json({ success: true, data: { lead: updated } });
    }),
  );

  /**
   * Wipes every lead plus the messages, activities and tasks that hang off them.
   * Saved opt-outs live in their own collection and survive, so an address that
   * asked not to be contacted stays blocked even after its lead record is gone.
   */
  router.delete(
    '/',
    asyncHandler(async (req, res) => {
      const scope = { workspaceId: req.workspaceId };
      const { deletedCount } = await Lead.deleteMany(scope);
      await Promise.all([
        Message.deleteMany(scope),
        Activity.deleteMany(scope),
        Task.deleteMany(scope),
      ]);
      res.json({ success: true, data: { deleted: deletedCount } });
    }),
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      const { id } = parseParams(idParamSchema, req);
      const { deletedCount } = await Lead.deleteOne({ _id: id, workspaceId: req.workspaceId });
      if (!deletedCount) throw httpError(404, 'Lead not found');
      await Promise.all([
        Message.deleteMany({ workspaceId: req.workspaceId, leadId: id }),
        Activity.deleteMany({ workspaceId: req.workspaceId, leadId: id }),
        Task.deleteMany({ workspaceId: req.workspaceId, leadId: id }),
      ]);
      res.json({ success: true, data: { deleted: true } });
    }),
  );

  router.post(
    '/:id/stage',
    asyncHandler(async (req, res) => {
      const { id } = parseParams(idParamSchema, req);
      const { stage, lostReason } = parseBody(leadStageSchema, req);
      const lead = await loadVisibleLead(id, req.workspaceId);

      await moveStage(lead, stage, { manual: true, reason: lostReason, workspaceId: req.workspaceId });
      if (lostReason) lead.lostReason = lostReason;

      if (stage === 'do_not_contact') {
        lead.optedOut = true;
        await cancelOpenTasks(lead._id, req.workspaceId);
        await writeOptOutsForLead(lead, lostReason || 'do_not_contact', req.workspaceId);
      }

      await lead.save();
      res.json({ success: true, data: { lead } });
    }),
  );

  router.post(
    '/:id/skip',
    asyncHandler(async (req, res) => {
      const { id } = parseParams(idParamSchema, req);
      const { days = 1 } = parseBody(leadSkipSchema, req);
      const settings = await loadSettings(req.workspaceId);
      const lead = await loadVisibleLead(id, req.workspaceId);

      // Noon of the target day, then truncated back to local midnight.
      const dayStart = startOfDayInTz(new Date(), settings.defaultTz);
      const target = dayStart.getTime() + days * DAY_MS + 12 * 60 * 60 * 1000;
      lead.nextActionAt = startOfDayInTz(new Date(target), settings.defaultTz);
      await lead.save();
      res.json({ success: true, data: { lead } });
    }),
  );

  router.post(
    '/:id/snooze',
    asyncHandler(async (req, res) => {
      const { id } = parseParams(idParamSchema, req);
      const { days = 3 } = parseBody(leadSnoozeSchema, req);
      const lead = await loadVisibleLead(id, req.workspaceId);

      const dueAt = new Date(Date.now() + days * DAY_MS);
      lead.nextActionAt = dueAt;
      await lead.save();
      const task = await rescheduleOpenTask(lead._id, dueAt, req.workspaceId);
      res.json({ success: true, data: { lead, task } });
    }),
  );

  router.post(
    '/:id/regenerate',
    asyncHandler(async (req, res) => {
      const { id } = parseParams(idParamSchema, req);
      const { channel, kind, step } = parseBody(regenerateSchema, req);
      const lead = await loadVisibleLead(id, req.workspaceId);
      const settings = await loadSettings(req.workspaceId);

      let message;
      try {
        message = await generateDraft(lead, {
          channel,
          kind,
          step,
          settings,
          workspaceId: req.workspaceId,
        });
      } catch (error) {
        // A missing template or a guardrail failure is a client-fixable problem, not a crash.
        throw httpError(422, error.message);
      }

      res.status(201).json({ success: true, data: { message } });
    }),
  );

  router.post(
    '/merge',
    asyncHandler(async (req, res) => {
      const { leadId, mergeLeadId } = parseBody(mergeSchema, req);
      if (leadId === mergeLeadId) throw httpError(400, 'Pick two different leads');

      const keep = await Lead.findOne({ _id: leadId, workspaceId: req.workspaceId });
      const drop = await Lead.findOne({ _id: mergeLeadId, workspaceId: req.workspaceId });
      if (!keep || !drop) throw httpError(404, 'Lead not found');

      const phones = [...keep.phones.map((phone) => phone.toObject())];
      for (const phone of drop.phones) {
        if (!phones.some((entry) => entry.e164 === phone.e164)) phones.push(phone.toObject());
      }
      const emails = [...keep.emails.map((email) => email.toObject())];
      for (const email of drop.emails) {
        if (!emails.some((entry) => entry.address === email.address)) emails.push(email.toObject());
      }

      keep.phones = phones;
      keep.emails = emails;
      keep.tags = [...new Set([...keep.tags, ...drop.tags])];
      keep.social = {
        linkedin: keep.social?.linkedin || drop.social?.linkedin,
        facebook: keep.social?.facebook || drop.social?.facebook,
        instagram: keep.social?.instagram || drop.social?.instagram,
      };
      if (!keep.notes && drop.notes) keep.notes = drop.notes;

      if (!keep.domain && drop.domain) {
        // Release the unique domain before claiming it.
        await Lead.updateOne({ _id: drop._id, workspaceId: req.workspaceId }, { $unset: { domain: '' } });
        keep.domain = drop.domain;
      }

      await keep.save();

      // A draft for the same key on both leads would break the one-active-draft index.
      const droppedDrafts = await Message.find({
        workspaceId: req.workspaceId,
        leadId: drop._id,
        status: 'draft',
      });
      for (const draft of droppedDrafts) {
        const clash = await Message.findOne({
          workspaceId: req.workspaceId,
          leadId: keep._id,
          channel: draft.channel,
          kind: draft.kind,
          step: draft.step,
          status: 'draft',
        });
        if (clash) draft.status = 'superseded';
        draft.leadId = keep._id;
        await draft.save();
      }

      await Message.updateMany(
        { workspaceId: req.workspaceId, leadId: drop._id },
        { $set: { leadId: keep._id } },
      );
      await Task.updateMany(
        { workspaceId: req.workspaceId, leadId: drop._id },
        { $set: { leadId: keep._id } },
      );
      await Activity.updateMany(
        { workspaceId: req.workspaceId, leadId: drop._id },
        { $set: { leadId: keep._id } },
      );
      await Lead.deleteOne({ _id: drop._id, workspaceId: req.workspaceId });

      await Activity.create({
        workspaceId: req.workspaceId,
        leadId: keep._id,
        type: 'note',
        summary: `Merged lead ${drop.name}`,
        meta: { mergedLeadId: String(drop._id), mergedName: drop.name },
      });

      res.json({ success: true, data: { lead: keep } });
    }),
  );

  router.post(
    '/import',
    upload.single('file'),
    asyncHandler(async (req, res) => {
      const queryDryRun = String(req.query?.dryRun ?? '').toLowerCase() === 'true';
      let csvText;
      let dryRun;

      if (req.file) {
        csvText = req.file.buffer.toString('utf8');
        // A multipart form sends the flag as a string.
        const flag = req.body?.dryRun;
        dryRun = flag === true || flag === 'true' || queryDryRun;
      } else {
        const input = parseBody(importSchema, req);
        csvText = input.csv;
        dryRun = input.dryRun ?? queryDryRun;
      }

      let rows;
      try {
        rows = parseCsv(csvText, {
          columns: true,
          skip_empty_lines: true,
          trim: true,
          bom: true,
          relax_column_count: true,
        });
      } catch (error) {
        throw httpError(400, `Could not read the CSV: ${error.message}`);
      }
      if (rows.length > 5000) throw httpError(400, 'Import at most 5000 rows at a time');

      const settings = await loadSettings(req.workspaceId);
      const report = { dryRun, total: rows.length, imported: 0, skipped: [], errors: [] };
      const seenDomains = new Set();
      const seenPhones = new Set();

      for (const [index, row] of rows.entries()) {
        const rowNumber = index + 2;
        const parsed = importRowSchema.safeParse(row);
        if (!parsed.success) {
          const message = parsed.error.issues
            .map((issue) => `${issue.path.join('.') || 'row'}: ${issue.message}`)
            .join('; ');
          report.errors.push({ row: rowNumber, message });
          continue;
        }

        const input = parsed.data;
        const country = input.country?.toUpperCase();
        // Same normalization as POST /leads, so the two entry points cannot disagree.
        const data = applySocialFallback(
          normalizeLeadInput({
            name: input.name,
            industry: input.industry,
            country,
            city: input.city,
            address: input.address,
            website: input.website,
            tz: country ? tzForCountry(settings, country) : undefined,
            source: { type: 'csv', fetchedAt: new Date() },
          }),
        );

        if (input.phone) {
          const normalized = normalizePhone(input.phone, country);
          if (!normalized) {
            report.errors.push({ row: rowNumber, message: `Invalid phone number: ${input.phone}` });
            continue;
          }
          data.phones = [normalized];
        }

        if (input.email) {
          if (!EMAIL_PATTERN.test(input.email)) {
            report.errors.push({ row: rowNumber, message: `Invalid email address: ${input.email}` });
            continue;
          }
          data.emails = [
            {
              address: input.email.toLowerCase(),
              type: 'unknown',
              mxOk: null,
              verified: 'unknown',
              sourceUrl: input.website,
            },
          ];
        }

        const optOut = await findOptOut(req.workspaceId, data);
        if (optOut) {
          report.skipped.push({ row: rowNumber, reason: `opted out (${optOut.type}: ${optOut.value})` });
          continue;
        }

        const domainKey = data.domain ?? null;
        const phoneKey = data.phones?.[0]?.e164 ?? null;
        if ((domainKey && seenDomains.has(domainKey)) || (phoneKey && seenPhones.has(phoneKey))) {
          report.skipped.push({ row: rowNumber, reason: 'duplicate row in this file' });
          continue;
        }

        const duplicate = await findDuplicate(req.workspaceId, data);
        if (duplicate) {
          report.skipped.push({ row: rowNumber, reason: `duplicate of "${duplicate.name}"` });
          continue;
        }

        if (!dryRun) await Lead.create({ ...data, workspaceId: req.workspaceId });
        if (domainKey) seenDomains.add(domainKey);
        if (phoneKey) seenPhones.add(phoneKey);
        report.imported += 1;
      }

      res.json({ success: true, data: report });
    }),
  );

  return router;
}
