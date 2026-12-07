import { checkEmailDomain } from './mx.js';
import { getProvider } from './providers/index.js';

/**
 * `{ mxOk, verified }` for one address. A provider can only narrow `verified`
 * after the domain already accepts mail; a provider error never fails a run.
 */
export async function verifyEmail(address, options = {}) {
  const domain = String(address ?? '').split('@')[1]?.toLowerCase();
  const base = await checkEmailDomain(domain, options);
  if (!base.mxOk) return base;

  const providerName = options.provider ?? process.env.EMAIL_VERIFY_PROVIDER ?? 'none';
  const provider = options.providerAdapter ?? getProvider(providerName);
  if (!provider) return base;

  try {
    const answer = await provider.verify(address);
    const verified = ['valid', 'invalid', 'risky'].includes(answer?.verified) ? answer.verified : 'unknown';
    return { mxOk: true, verified };
  } catch {
    return base;
  }
}
