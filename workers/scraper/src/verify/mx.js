import { resolve4, resolveMx } from 'node:dns/promises';

/**
 * MX first, then an A record. No mail route and no address gives
 * `mxOk: false, verified: "invalid"`; anything else stays `unknown` for Tool 4.
 */
export async function checkEmailDomain(domain, { resolveMxFn = resolveMx, resolve4Fn = resolve4 } = {}) {
  if (!domain) return { mxOk: false, verified: 'invalid' };
  try {
    const records = await resolveMxFn(domain);
    if (Array.isArray(records) && records.length > 0) return { mxOk: true, verified: 'unknown' };
  } catch {
    // No MX records is a normal answer, so fall through to the address record.
  }
  try {
    const addresses = await resolve4Fn(domain);
    if (Array.isArray(addresses) && addresses.length > 0) return { mxOk: true, verified: 'unknown' };
  } catch {
    // No address record either.
  }
  return { mxOk: false, verified: 'invalid' };
}
