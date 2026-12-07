import mongoose from 'mongoose';
import { User, Workspace } from '@lead-engine/shared';
import { config } from '../config.js';
import { verifyFirebaseIdToken } from '../firebase.js';
import {
  discardProvisionedWorkspace,
  setupWorkspaceDefaults,
} from '../services/workspaceSetupService.js';
import { httpError } from '../http.js';

/** `Authorization: Bearer <Firebase ID token>`, nothing else. */
function bearerToken(req) {
  const header = String(req.get('authorization') ?? '').trim();
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : null;
}

/**
 * Creates the Workspace and owner User of a first-time Firebase account.
 * The unique `firebaseUid` index decides a race between two first requests: the loser
 * removes the workspace it created and reads the winner's user.
 */
async function provisionAccount({ uid, email, name }) {
  const userId = new mongoose.Types.ObjectId();
  const displayName = String(name ?? '').trim();
  const workspace = await Workspace.create({
    // A placeholder until onboarding asks for the real company name.
    name: `${displayName || email.split('@')[0] || 'New user'}'s workspace`,
    ownerId: userId,
  });

  try {
    // A new workspace starts with its settings and 13 templates, so the app is usable at once.
    await setupWorkspaceDefaults(workspace._id);
    return await User.create({
      _id: userId,
      firebaseUid: uid,
      email,
      name: displayName,
      workspaceId: workspace._id,
      role: 'owner',
    });
  } catch (error) {
    // A failed setup or a lost provisioning race must not leave a half-built tenant behind.
    await discardProvisionedWorkspace(workspace._id).catch(() => {});
    if (error?.code === 11000) return User.findOne({ firebaseUid: uid }).orFail();
    throw error;
  }
}

/**
 * Authenticates a request with a Firebase ID token and attaches the tenant.
 *
 * The token is verified with the Firebase Admin SDK. The workspace comes from the `User`
 * record that matches the token's uid, never from the request, so a caller cannot choose a
 * tenant. A first-time account gets a User and a Workspace automatically.
 *
 * @param {(token: string) => Promise<{ uid: string, email?: string, name?: string }>} verifyIdToken
 */
export function createVerifyFirebaseToken(verifyIdToken = verifyFirebaseIdToken) {
  return async function verifyFirebaseToken(req, _res, next) {
    const token = bearerToken(req);
    if (!token) return next(httpError(401, 'A Firebase ID token is required'));

    let decoded;
    try {
      decoded = await verifyIdToken(token);
    } catch {
      return next(httpError(401, 'Invalid or expired Firebase token'));
    }

    const uid = String(decoded?.uid ?? '').trim();
    const email = String(decoded?.email ?? '').trim().toLowerCase();
    if (!uid) return next(httpError(401, 'The Firebase token has no user id'));
    if (!email) return next(httpError(403, 'This account has no email address'));

    try {
      let user = await User.findOne({ firebaseUid: uid });
      if (!user) {
        const allowed = config().authAllowedDomains;
        const domain = email.slice(email.lastIndexOf('@') + 1);
        if (allowed.length && !allowed.includes(domain)) {
          return next(
            httpError(403, 'This account is not allowed. Ask an admin to allow your email domain.'),
          );
        }
        user = await provisionAccount({ uid, email, name: decoded.name });
      }

      req.workspaceId = user.workspaceId;
      req.user = {
        id: String(user._id),
        email: user.email,
        name: user.name,
        picture: decoded.picture ?? null,
        workspaceId: String(user.workspaceId),
        role: user.role,
      };
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

export const verifyFirebaseToken = createVerifyFirebaseToken();
