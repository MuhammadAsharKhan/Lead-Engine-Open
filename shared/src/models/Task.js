import mongoose from 'mongoose';
import { TASK_KINDS, TASK_STATUSES } from '../constants.js';

const taskSchema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', required: true, index: true },
    kind: { type: String, enum: TASK_KINDS, required: true },
    step: { type: Number, default: 0, min: 0 },
    dueAt: { type: Date, required: true },
    status: { type: String, enum: TASK_STATUSES, default: 'open' },
    ruleId: { type: String },
    sourceMessageId: { type: mongoose.Schema.Types.ObjectId, ref: 'Message' },
  },
  { timestamps: true },
);

taskSchema.index({ workspaceId: 1, status: 1, dueAt: 1 });
taskSchema.index({ workspaceId: 1, leadId: 1, kind: 1, step: 1 });

export const Task = mongoose.models.Task ?? mongoose.model('Task', taskSchema);
