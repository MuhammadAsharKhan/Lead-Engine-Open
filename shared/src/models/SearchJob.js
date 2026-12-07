import mongoose from 'mongoose';
import { SEARCH_JOB_STATUSES } from '../constants.js';

const searchJobSchema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    industry: { type: String, trim: true },
    city: { type: String, trim: true },
    country: { type: String, trim: true, uppercase: true },
    source: { type: String, trim: true },
    status: { type: String, enum: SEARCH_JOB_STATUSES, default: 'queued' },
    counts: {
      found: { type: Number, default: 0 },
      new: { type: Number, default: 0 },
      merged: { type: Number, default: 0 },
      enriched: { type: Number, default: 0 },
      withEmail: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
    },
    errors: { type: [String], default: [] },
    startedAt: { type: Date },
    // Refreshed by the running process; a silent one is declared dead by `reapStaleJobs`.
    heartbeatAt: { type: Date },
    finishedAt: { type: Date },
  },
  // `errors` is part of the documented model even though Mongoose reserves the name.
  { timestamps: true, suppressReservedKeysWarning: true },
);

searchJobSchema.index({ workspaceId: 1, status: 1, createdAt: -1 });

export const SearchJob = mongoose.models.SearchJob ?? mongoose.model('SearchJob', searchJobSchema);
