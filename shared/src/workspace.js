import mongoose from 'mongoose';

/**
 * Normalizes the workspace a piece of work belongs to.
 *
 * Server code passes `req.workspaceId`. There is deliberately no environment fallback here:
 * a server process with a stray `WORKSPACE_ID` must fail loudly instead of quietly reading
 * and writing a workspace nobody chose.
 *
 * @param {import('mongoose').Types.ObjectId | string | null | undefined} explicit
 * @returns {import('mongoose').Types.ObjectId}
 */
export function requireWorkspaceId(explicit) {
  const text = String(explicit ?? '').trim();
  if (!text) {
    throw new Error('A workspace id is required.');
  }
  if (!mongoose.isValidObjectId(text)) {
    throw new Error(`"${text}" is not a valid workspace id.`);
  }
  return new mongoose.Types.ObjectId(text);
}

/**
 * Worker entry points only: resolves `--workspace` or the `WORKSPACE_ID` environment value.
 * Server code must never call this; it passes the request's workspace explicitly.
 *
 * @param {import('mongoose').Types.ObjectId | string | null | undefined} explicit
 * @returns {import('mongoose').Types.ObjectId}
 */
export function requireWorkerWorkspaceId(explicit) {
  return requireWorkspaceId(explicit ?? process.env.WORKSPACE_ID);
}
