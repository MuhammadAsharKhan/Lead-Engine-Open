import mongoose from 'mongoose';
import { OPT_OUT_TYPES } from '../constants.js';

const optOutSchema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    type: { type: String, enum: OPT_OUT_TYPES, required: true },
    value: { type: String, required: true, trim: true, lowercase: true },
    reason: { type: String, trim: true },
    at: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

optOutSchema.index({ workspaceId: 1, type: 1, value: 1 }, { unique: true });

export const OptOut = mongoose.models.OptOut ?? mongoose.model('OptOut', optOutSchema);
