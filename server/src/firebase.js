import { readFileSync } from 'node:fs';
import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { config } from './config.js';

/**
 * Admin credentials, in order of preference:
 * - `FIREBASE_SERVICE_ACCOUNT` holds the service account JSON itself (for a host's secret store).
 * - `FIREBASE_SERVICE_ACCOUNT_PATH` points at the downloaded JSON file.
 * - Application Default Credentials, which also covers the Firebase Auth emulator.
 */
function adminCredential(env) {
  if (env.firebaseServiceAccount) return cert(JSON.parse(env.firebaseServiceAccount));
  if (env.firebaseServiceAccountPath) {
    return cert(JSON.parse(readFileSync(env.firebaseServiceAccountPath, 'utf8')));
  }
  return applicationDefault();
}

/** The Admin Auth service. Verification needs only the project id. */
export function firebaseAuth() {
  const env = config();
  const app =
    getApps()[0] ??
    initializeApp({
      projectId: env.firebaseProjectId || undefined,
      credential: adminCredential(env),
    });
  return getAuth(app);
}

/** Verifies an ID token and returns its decoded claims. */
export async function verifyFirebaseIdToken(token) {
  return firebaseAuth().verifyIdToken(token);
}
