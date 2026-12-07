import mongoose from 'mongoose';
import {
  EMAIL_TYPES,
  EMAIL_VERIFIED,
  ENRICH_STATUSES,
  PHONE_TYPES,
  SIZE_HINTS,
  SOURCE_TYPES,
  STAGES,
} from '../constants.js';

const phoneSchema = new mongoose.Schema(
  {
    e164: { type: String, required: true },
    type: { type: String, enum: PHONE_TYPES, default: 'unknown' },
    source: { type: String },
  },
  { _id: false },
);

const emailSchema = new mongoose.Schema(
  {
    address: { type: String, required: true, lowercase: true, trim: true },
    type: { type: String, enum: EMAIL_TYPES, default: 'unknown' },
    mxOk: { type: Boolean, default: null },
    verified: { type: String, enum: EMAIL_VERIFIED, default: 'unknown' },
    bouncedAt: { type: Date, default: null },
    sourceUrl: { type: String },
  },
  { _id: false },
);

const leadSchema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    name: { type: String, required: true, trim: true },
    industry: { type: String, trim: true },
    country: { type: String, trim: true, uppercase: true },
    city: { type: String, trim: true },
    address: { type: String, trim: true },
    tz: { type: String, trim: true },
    website: { type: String, trim: true },
    // Set only for real business websites. Never null, never a blocked host.
    domain: { type: String, trim: true, lowercase: true },
    phones: { type: [phoneSchema], default: [] },
    emails: { type: [emailSchema], default: [] },
    social: {
      linkedin: { type: String, trim: true },
      facebook: { type: String, trim: true },
      instagram: { type: String, trim: true },
    },
    source: {
      type: { type: String, enum: SOURCE_TYPES, default: 'manual' },
      url: { type: String },
      fetchedAt: { type: Date },
      jobId: { type: mongoose.Schema.Types.ObjectId, ref: 'SearchJob' },
    },
    signals: {
      branches: { type: Number, default: 0 },
      hasCareersPage: { type: Boolean, default: false },
      hiringHr: { type: Boolean, default: false },
      shiftIndustry: { type: Boolean, default: false },
      sizeHint: { type: String, enum: SIZE_HINTS, default: 'unknown' },
      languages: { type: [String], default: [] },
      excerpt: { type: String },
    },
    enrichStatus: { type: String, enum: ENRICH_STATUSES, default: 'pending' },
    enrichRetries: { type: Number, default: 0 },
    enrichError: { type: String },
    score: { type: Number, default: 0 },
    tier: { type: String, enum: ['A', 'B', 'C'] },
    scoreReasons: { type: [String], default: [] },
    scoredAt: { type: Date },
    scoringVersion: { type: String },
    stage: { type: String, enum: STAGES, default: 'new', index: true },
    nextActionAt: { type: Date },
    firstContactedAt: { type: Date },
    lastContactedAt: { type: Date },
    tags: { type: [String], default: [] },
    notes: { type: String },
    owner: { type: String },
    lostReason: { type: String },
    optedOut: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// Unique only when a domain is present, and unique inside one workspace, so social-only
// leads never collide and two tenants may track the same business.
leadSchema.index(
  { workspaceId: 1, domain: 1 },
  { unique: true, partialFilterExpression: { domain: { $type: 'string' } } },
);
leadSchema.index({ workspaceId: 1, 'phones.e164': 1 });
leadSchema.index({ workspaceId: 1, tier: 1 });
leadSchema.index({ workspaceId: 1, nextActionAt: 1 });
leadSchema.index({ workspaceId: 1, country: 1 });
leadSchema.index({ workspaceId: 1, name: 1, city: 1 });
leadSchema.index({ workspaceId: 1, name: 'text' });

export const Lead = mongoose.models.Lead ?? mongoose.model('Lead', leadSchema);
