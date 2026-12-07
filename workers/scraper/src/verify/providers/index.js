/**
 * Optional email-verification adapters. None ship with the repo: with
 * `EMAIL_VERIFY_PROVIDER=none` every address stays `unknown`, which Tools 2 and 4
 * treat as usable. Add a module here that exports `verify(address)` returning
 * `{ verified: "valid" | "invalid" | "risky" }` to plug one in.
 */
export const PROVIDERS = {};

/** The adapter for a configured name, or null when none is configured or known. */
export function getProvider(name) {
  if (!name || name === 'none') return null;
  return PROVIDERS[name] ?? null;
}
