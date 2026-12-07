import mongoose from 'mongoose';

/**
 * A tenant of the SaaS. Every tenant-owned document stores the `_id` of one of these as
 * `workspaceId`, and every server query filters by it.
 */
const workspaceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

workspaceSchema.index({ name: 1 });

export const Workspace = mongoose.models.Workspace ?? mongoose.model('Workspace', workspaceSchema);
