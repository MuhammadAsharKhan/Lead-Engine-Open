import { z } from 'zod';
import {
  CHANNELS,
  EMAIL_TYPES,
  EMAIL_VERIFIED,
  MESSAGE_GENERATORS,
  MESSAGE_KINDS,
  MESSAGE_STATUSES,
  OPT_OUT_TYPES,
  PHONE_TYPES,
  REPLY_TYPES,
  SIZE_HINTS,
  SOURCE_TYPES,
  STAGES,
  TASK_KINDS,
  TASK_STATUSES,
} from './constants.js';

export const objectIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');

const countrySchema = z.string().trim().length(2, 'Country must be an ISO-2 code');

const clockSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');

const sendWindowSchema = z.object({ start: clockSchema, end: clockSchema });

const phoneSchema = z.object({
  e164: z.string().trim().min(4).max(32),
  type: z.enum(PHONE_TYPES).optional(),
  source: z.string().max(200).optional(),
});

const emailSchema = z.object({
  address: z.string().trim().email().max(320),
  type: z.enum(EMAIL_TYPES).optional(),
  mxOk: z.boolean().nullable().optional(),
  verified: z.enum(EMAIL_VERIFIED).optional(),
  bouncedAt: z.coerce.date().nullable().optional(),
  sourceUrl: z.string().max(500).optional(),
});

const socialSchema = z.object({
  linkedin: z.string().max(500).optional(),
  facebook: z.string().max(500).optional(),
  instagram: z.string().max(500).optional(),
});

const sourceSchema = z.object({
  type: z.enum(SOURCE_TYPES).optional(),
  url: z.string().max(1000).optional(),
  fetchedAt: z.coerce.date().optional(),
  jobId: objectIdSchema.optional(),
});

const signalsSchema = z.object({
  branches: z.coerce.number().int().min(0).max(10000).optional(),
  hasCareersPage: z.boolean().optional(),
  hiringHr: z.boolean().optional(),
  shiftIndustry: z.boolean().optional(),
  sizeHint: z.enum(SIZE_HINTS).optional(),
  languages: z.array(z.string().max(20)).optional(),
  excerpt: z.string().max(5000).optional(),
});

/* --- auth --- */

export const workspacePatchSchema = z.object({
  name: z.string().trim().min(1, 'Workspace name is required').max(120),
});

/* --- leads --- */

export const leadCreateSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  industry: z.string().trim().max(120).optional(),
  country: countrySchema.optional(),
  city: z.string().trim().max(120).optional(),
  address: z.string().trim().max(300).optional(),
  tz: z.string().trim().max(60).optional(),
  website: z.string().trim().max(500).optional(),
  domain: z.string().trim().max(200).optional(),
  phones: z.array(phoneSchema).max(20).optional(),
  emails: z.array(emailSchema).max(20).optional(),
  social: socialSchema.optional(),
  source: sourceSchema.optional(),
  signals: signalsSchema.optional(),
  stage: z.enum(STAGES).optional(),
  nextActionAt: z.coerce.date().nullable().optional(),
  tags: z.array(z.string().trim().max(40)).max(30).optional(),
  notes: z.string().max(5000).optional(),
  owner: z.string().trim().max(120).optional(),
  lostReason: z.string().trim().max(300).optional(),
});

export const leadPatchSchema = leadCreateSchema.partial();

export const leadStageSchema = z.object({
  stage: z.enum(STAGES),
  lostReason: z.string().trim().max(300).optional(),
});

export const leadSkipSchema = z.object({
  days: z.coerce.number().int().min(1).max(90).optional(),
});

export const leadSnoozeSchema = z.object({
  days: z.coerce.number().int().min(1).max(90).optional(),
});

export const regenerateSchema = z.object({
  channel: z.enum(CHANNELS),
  kind: z.enum(MESSAGE_KINDS),
  step: z.coerce.number().int().min(0).max(10),
});

export const bouncedSchema = z.object({
  leadId: objectIdSchema,
  address: z.string().trim().email().max(320),
});

export const mergeSchema = z.object({
  leadId: objectIdSchema,
  mergeLeadId: objectIdSchema,
});

export const importSchema = z.object({
  csv: z.string().min(1, 'A CSV body is required').max(5_000_000),
  dryRun: z.boolean().optional(),
});

export const importRowSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  email: z.string().trim().max(320).optional(),
  phone: z.string().trim().max(40).optional(),
  website: z.string().trim().max(500).optional(),
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(120).optional(),
  country: countrySchema.optional(),
  industry: z.string().trim().max(120).optional(),
});

const boolQuery = z.enum(['true', 'false']).transform((value) => value === 'true');

export const leadListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  country: z.string().trim().max(2).optional(),
  industry: z.string().trim().max(120).optional(),
  tier: z.enum(['A', 'B', 'C']).optional(),
  stage: z.enum(STAGES).optional(),
  hasEmail: boolQuery.optional(),
  hasWhatsapp: boolQuery.optional(),
  source: z.enum(SOURCE_TYPES).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const exportQuerySchema = leadListQuerySchema.omit({ limit: true, offset: true });

/* --- messages --- */

export const messageCreateSchema = z.object({
  leadId: objectIdSchema,
  channel: z.enum(CHANNELS),
  kind: z.enum(MESSAGE_KINDS),
  step: z.coerce.number().int().min(0).max(10),
  templateId: objectIdSchema.nullable().optional(),
  variant: z.string().trim().max(20).optional(),
  subject: z.string().trim().max(300).optional(),
  subjectAlternatives: z.array(z.string().trim().max(300)).max(10).optional(),
  body: z.string().min(1, 'Body is required').max(10000),
  language: z.string().trim().max(10).optional(),
  evidence: z.string().max(1000).optional(),
  generatedBy: z.enum(MESSAGE_GENERATORS).optional(),
  promptVersion: z.string().trim().max(60).optional(),
  needsHumanReview: z.boolean().optional(),
});

export const messagePatchSchema = z.object({
  subject: z.string().trim().max(300).optional(),
  subjectAlternatives: z.array(z.string().trim().max(300)).max(10).optional(),
  body: z.string().min(1).max(10000).optional(),
  needsHumanReview: z.boolean().optional(),
});

export const editCopySchema = z.object({
  body: z.string().min(1, 'Body is required').max(10000),
  subject: z.string().trim().max(300).optional(),
  subjectAlternatives: z.array(z.string().trim().max(300)).max(10).optional(),
});

export const sentSchema = z.object({});

export const replySchema = z.object({
  replyType: z.enum(REPLY_TYPES),
  note: z.string().max(2000).optional(),
});

export const messageListQuerySchema = z.object({
  leadId: objectIdSchema.optional(),
  channel: z.enum(CHANNELS).optional(),
  kind: z.enum(MESSAGE_KINDS).optional(),
  step: z.coerce.number().int().min(0).max(10).optional(),
  status: z.enum(MESSAGE_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

/* --- tasks --- */

export const taskPatchSchema = z.object({
  status: z.enum(TASK_STATUSES).optional(),
  dueAt: z.coerce.date().optional(),
});

export const taskListQuerySchema = z.object({
  leadId: objectIdSchema.optional(),
  kind: z.enum(TASK_KINDS).optional(),
  status: z.enum(TASK_STATUSES).optional(),
  dueBefore: z.coerce.date().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

/* --- templates --- */

export const templateCreateSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(200),
  channel: z.enum(CHANNELS),
  kind: z.enum(MESSAGE_KINDS),
  step: z.coerce.number().int().min(0).max(10).default(0),
  region: z.string().trim().max(60).optional(),
  industry: z.string().trim().max(120).optional(),
  language: z.string().trim().max(10).optional(),
  body: z.string().min(1, 'Body is required').max(10000),
  subject: z.string().trim().max(300).optional(),
  variant: z.string().trim().max(20).optional(),
  version: z.coerce.number().int().min(1).optional(),
  active: z.boolean().optional(),
});

export const templatePatchSchema = templateCreateSchema.partial();

/* --- settings --- */

const digestSchema = z.object({
  enabled: z.boolean().optional(),
  time: clockSchema.optional(),
});

const countryConfigSchema = z.object({
  country: countrySchema,
  tz: z.string().trim().min(1).max(60),
  workingDays: z.array(z.coerce.number().int().min(0).max(6)).min(1).max(7),
  sendWindow: sendWindowSchema.optional(),
});

const rampPlanSchema = z.record(
  z.object({
    startDate: z.coerce.date(),
    steps: z
      .array(z.object({ days: z.coerce.number().int().min(0), cap: z.coerce.number().int().min(0) }))
      .min(1),
  }),
);

export const settingsPatchSchema = z.object({
  sender: z
    .object({
      name: z.string().trim().max(120),
      company: z.string().trim().max(120),
      email: z.string().trim().max(320),
      postalAddress: z.string().trim().max(300),
      optOutLine: z.string().trim().max(300),
      bookingUrl: z.string().trim().max(500),
      websiteUrl: z.string().trim().max(500),
    })
    .partial()
    .optional(),
  dailyCaps: z
    .object({
      whatsapp: z.coerce.number().int().min(0).max(1000),
      email: z.coerce.number().int().min(0).max(1000),
      linkedin: z.coerce.number().int().min(0).max(1000),
    })
    .partial()
    .optional(),
  rampPlan: rampPlanSchema.optional(),
  defaultTz: z.string().trim().min(1).max(60).optional(),
  sendWindow: sendWindowSchema.optional(),
  countryConfig: z.array(countryConfigSchema).max(250).optional(),
  priorityCountries: z.array(countrySchema).max(250).optional(),
  followUpDays: z.array(z.coerce.number().int().min(1).max(365)).min(1).max(10).optional(),
  linkedinNoteLimit: z.coerce.number().int().min(50).max(3000).optional(),
  undoSeconds: z.coerce.number().int().min(0).max(600).optional(),
  minDaysBetweenContacts: z.coerce.number().int().min(0).max(90).optional(),
  aiDailyCallCap: z.coerce.number().int().min(0).max(100000).optional(),
  digest: digestSchema.optional(),
});

/* --- opt-outs --- */

export const optOutSchema = z.object({
  type: z.enum(OPT_OUT_TYPES),
  value: z.string().trim().min(1, 'Value is required').max(320),
  reason: z.string().trim().max(300).optional(),
});

export const optOutListQuerySchema = z.object({
  type: z.enum(OPT_OUT_TYPES).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(200),
});

/* --- cockpit --- */

export const capOverrideSchema = z.object({
  leadId: objectIdSchema,
  channel: z.enum(CHANNELS),
  note: z.string().trim().max(300).optional(),
});

export const queueQuerySchema = z.object({
  mode: z.enum(['new', 'followup']).default('new'),
  channel: z.enum(CHANNELS).default('email'),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.coerce.number().int().min(0).default(0),
});

/* --- params --- */

export const idParamSchema = z.object({ id: objectIdSchema });
