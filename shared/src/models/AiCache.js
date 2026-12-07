import mongoose from 'mongoose';

/**
 * One accepted AI opener per excerpt and prompt version (DOC-2 section 5.5).
 * A cache hit costs no AI call, so re-running personalize on unchanged leads is free.
 */
const aiCacheSchema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    key: { type: String, required: true },
    promptVersion: { type: String, required: true },
    opener: { type: String, required: true },
    evidence: { type: String, required: true },
  },
  { timestamps: true },
);

// The same excerpt may be cached once per workspace; a shared cache would leak one tenant's
// website text into another tenant's draft.
aiCacheSchema.index({ workspaceId: 1, key: 1 }, { unique: true });

export const AiCache = mongoose.models.AiCache ?? mongoose.model('AiCache', aiCacheSchema);
