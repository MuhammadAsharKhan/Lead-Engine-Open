import mongoose from 'mongoose';

/**
 * AI calls made per local day, so `AI_DAILY_CALL_CAP` survives restarts and is shared by
 * every process. Cache hits do not increment it.
 */
const aiUsageSchema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    day: { type: String, required: true },
    count: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
);

// Each workspace has its own daily AI budget, so one tenant cannot spend another's cap.
aiUsageSchema.index({ workspaceId: 1, day: 1 }, { unique: true });

export const AiUsage = mongoose.models.AiUsage ?? mongoose.model('AiUsage', aiUsageSchema);
