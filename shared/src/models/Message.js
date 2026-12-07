import mongoose from 'mongoose';
import { CHANNELS, MESSAGE_GENERATORS, MESSAGE_KINDS, MESSAGE_STATUSES, REPLY_TYPES } from '../constants.js';

const messageSchema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', required: true, index: true },
    channel: { type: String, enum: CHANNELS, required: true },
    kind: { type: String, enum: MESSAGE_KINDS, required: true },
    step: { type: Number, default: 0, min: 0 },
    templateId: { type: mongoose.Schema.Types.ObjectId, ref: 'MessageTemplate' },
    variant: { type: String, trim: true },
    subject: { type: String },
    subjectAlternatives: { type: [String], default: [] },
    // Never includes the signature block; Tool 4 composes that from Setting.sender.
    body: { type: String, required: true },
    language: { type: String, default: 'en' },
    evidence: { type: String },
    generatedBy: { type: String, enum: MESSAGE_GENERATORS, default: 'template' },
    promptVersion: { type: String },
    copyOf: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
    status: { type: String, enum: MESSAGE_STATUSES, default: 'draft' },
    sentAt: { type: Date, default: null },
    replyType: { type: String, enum: REPLY_TYPES, default: null },
    replyNote: { type: String, default: null },
    repliedAt: { type: Date, default: null },
    needsHumanReview: { type: Boolean, default: false },
  },
  { timestamps: true },
);

messageSchema.index({ workspaceId: 1, leadId: 1, channel: 1, kind: 1, step: 1 });
// One active draft per workspace, lead, channel, kind and step.
messageSchema.index(
  { workspaceId: 1, leadId: 1, channel: 1, kind: 1, step: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: 'draft' } },
);
messageSchema.index({ workspaceId: 1, sentAt: 1 });
messageSchema.index({ workspaceId: 1, status: 1, channel: 1, sentAt: 1 });

export const Message = mongoose.models.Message ?? mongoose.model('Message', messageSchema);
