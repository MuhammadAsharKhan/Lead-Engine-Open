import mongoose from 'mongoose';
import { USER_ROLES } from '../constants.js';

/**
 * One person in one workspace. `firebaseUid` is the identity Firebase verifies; the
 * workspace comes from this record, never from a value the browser chooses.
 */
const userSchema = new mongoose.Schema(
  {
    firebaseUid: { type: String, required: true, trim: true, unique: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, trim: true, default: '' },
    workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    role: { type: String, enum: USER_ROLES, default: 'member' },
  },
  { timestamps: true },
);

// The same person may belong to two workspaces, so email is unique inside one tenant only.
userSchema.index({ workspaceId: 1, email: 1 }, { unique: true });

export const User = mongoose.models.User ?? mongoose.model('User', userSchema);
