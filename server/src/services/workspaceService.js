import mongoose from 'mongoose';
import { User, Workspace, requireWorkspaceId } from '@lead-engine/shared';

export const DEFAULT_WORKSPACE_NAME = 'Default workspace';
export const DEFAULT_OWNER_FIREBASE_UID = 'owner';
export const DEFAULT_OWNER_EMAIL = 'owner@localhost';
export const DEFAULT_OWNER_NAME = 'Owner';

/**
 * Finds the workspace with this id or throws.
 *
 * @param {import('mongoose').Types.ObjectId | string} workspaceId
 */
export async function findWorkspace(workspaceId) {
  const tenant = requireWorkspaceId(workspaceId);
  const workspace = await Workspace.findById(tenant);
  if (!workspace) throw new Error(`No workspace with id ${tenant}.`);
  return workspace;
}

/**
 * Finds or creates the workspace and the owner user that the seed and the migration need.
 * Idempotent: a second run returns the same pair and never overwrites an edited name.
 *
 * @param {{ name?: string, ownerEmail?: string, ownerFirebaseUid?: string, ownerName?: string }} options
 * @returns {Promise<{ workspace: object, user: object }>}
 */
export async function ensureWorkspace({
  name = DEFAULT_WORKSPACE_NAME,
  ownerEmail = DEFAULT_OWNER_EMAIL,
  ownerFirebaseUid = DEFAULT_OWNER_FIREBASE_UID,
  ownerName = DEFAULT_OWNER_NAME,
} = {}) {
  const ownerId = new mongoose.Types.ObjectId();

  const workspace = await Workspace.findOneAndUpdate(
    { name },
    { $setOnInsert: { name, ownerId } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  let user = await User.findOne({ firebaseUid: ownerFirebaseUid });
  if (!user) {
    user = await User.create({
      _id: ownerId,
      firebaseUid: ownerFirebaseUid,
      email: String(ownerEmail).trim().toLowerCase(),
      name: ownerName,
      workspaceId: workspace._id,
      role: 'owner',
    });
  }

  // A workspace whose recorded owner no longer exists adopts the owner that exists now.
  if (String(workspace.ownerId ?? '') !== String(user._id)) {
    const recorded = await User.exists({ _id: workspace.ownerId });
    if (!recorded) {
      await Workspace.updateOne({ _id: workspace._id }, { $set: { ownerId: user._id } });
    }
  }

  return { workspace, user };
}
