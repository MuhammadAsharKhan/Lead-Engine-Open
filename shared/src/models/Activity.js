import mongoose from 'mongoose';
import { ACTIVITY_TYPES, CHANNELS } from '../constants.js';

const activitySchema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', required: true, index: true },
    type: { type: String, enum: ACTIVITY_TYPES, required: true },
    channel: { type: String, enum: [...CHANNELS, null], default: null },
    summary: { type: String },
    at: { type: Date, default: Date.now },
    // Undo snapshot for `sent` activities.
    meta: { type: mongoose.Schema.Types.Mixed, default: {} },
    undoneAt: { type: Date, default: null },
  },
  { timestamps: true },
);

activitySchema.index({ workspaceId: 1, leadId: 1, at: -1 });

export const Activity = mongoose.models.Activity ?? mongoose.model('Activity', activitySchema);
