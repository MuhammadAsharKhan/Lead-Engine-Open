import mongoose from 'mongoose';
import { CHANNELS, MESSAGE_KINDS } from '../constants.js';

const messageTemplateSchema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    name: { type: String, required: true, trim: true },
    channel: { type: String, enum: CHANNELS, required: true },
    kind: { type: String, enum: MESSAGE_KINDS, required: true },
    step: { type: Number, default: 0, min: 0 },
    region: { type: String, trim: true },
    industry: { type: String, trim: true },
    language: { type: String, default: 'en' },
    body: { type: String, required: true },
    subject: { type: String },
    variant: { type: String, trim: true },
    version: { type: Number, default: 1 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

messageTemplateSchema.index({ workspaceId: 1, channel: 1, kind: 1, step: 1, active: 1 });

export const MessageTemplate =
  mongoose.models.MessageTemplate ?? mongoose.model('MessageTemplate', messageTemplateSchema);
