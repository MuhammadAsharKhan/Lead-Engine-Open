import mongoose from 'mongoose';
import { DEFAULTS, GULF_COUNTRY_DEFAULTS } from '../constants.js';
import { requireWorkspaceId } from '../workspace.js';

const sendWindowSchema = new mongoose.Schema(
  {
    start: { type: String, default: DEFAULTS.sendWindow.start },
    end: { type: String, default: DEFAULTS.sendWindow.end },
  },
  { _id: false },
);

const countryConfigSchema = new mongoose.Schema(
  {
    country: { type: String, required: true, uppercase: true, trim: true },
    tz: { type: String, required: true, trim: true },
    workingDays: { type: [Number], default: [0, 1, 2, 3, 4] },
    sendWindow: { type: sendWindowSchema, default: undefined },
  },
  { _id: false },
);

const settingSchema = new mongoose.Schema(
  {
    // One settings document per workspace, never a global singleton.
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      unique: true,
      index: true,
    },
    sender: {
      name: { type: String, default: '' },
      company: { type: String, default: '' },
      email: { type: String, default: '' },
      postalAddress: { type: String, default: '' },
      optOutLine: { type: String, default: '' },
      bookingUrl: { type: String, default: '' },
      websiteUrl: { type: String, default: '' },
    },
    dailyCaps: {
      whatsapp: { type: Number, default: DEFAULTS.dailyCaps.whatsapp },
      email: { type: Number, default: DEFAULTS.dailyCaps.email },
      linkedin: { type: Number, default: DEFAULTS.dailyCaps.linkedin },
    },
    rampPlan: { type: mongoose.Schema.Types.Mixed, default: {} },
    defaultTz: { type: String, default: 'Asia/Dubai' },
    sendWindow: { type: sendWindowSchema, default: () => ({ ...DEFAULTS.sendWindow }) },
    countryConfig: { type: [countryConfigSchema], default: () => GULF_COUNTRY_DEFAULTS.map((c) => ({ ...c })) },
    priorityCountries: { type: [String], default: ['AE', 'SA'] },
    followUpDays: { type: [Number], default: () => [...DEFAULTS.followUpDays] },
    linkedinNoteLimit: { type: Number, default: DEFAULTS.linkedinNoteLimit },
    undoSeconds: { type: Number, default: DEFAULTS.undoSeconds },
    minDaysBetweenContacts: { type: Number, default: DEFAULTS.minDaysBetweenContacts },
    aiDailyCallCap: { type: Number, default: DEFAULTS.aiDailyCallCap },
    digest: {
      enabled: { type: Boolean, default: false },
      time: { type: String, default: '08:00' },
    },
  },
  { timestamps: true },
);

export const Setting = mongoose.models.Setting ?? mongoose.model('Setting', settingSchema);

/**
 * The settings document of one workspace, created with defaults on first use.
 *
 * @param {import('mongoose').Types.ObjectId | string} workspaceId
 */
export async function loadSettings(workspaceId) {
  const tenant = requireWorkspaceId(workspaceId);
  const existing = await Setting.findOne({ workspaceId: tenant });
  if (existing) return existing;
  try {
    return await Setting.create({ workspaceId: tenant });
  } catch (error) {
    // Two first requests racing each other: the unique index decides, the loser reads the row.
    if (error?.code === 11000) {
      const created = await Setting.findOne({ workspaceId: tenant });
      if (created) return created;
    }
    throw error;
  }
}
