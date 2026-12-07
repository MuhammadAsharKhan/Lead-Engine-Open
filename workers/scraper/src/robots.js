import robotsParser from 'robots-parser';

export const DEFAULT_TIMEOUT_MS = 15000;

/**
 * One robots.txt per host, cached for the run. A missing file (404/410) allows
 * everything; any other failure blocks the host, because guessing would be rude.
 */
export function createRobotsCache({ fetchImpl = fetch, userAgent, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const entries = new Map();

  async function load(origin) {
    try {
      const response = await fetchImpl(`${origin}/robots.txt`, {
        headers: { 'user-agent': userAgent },
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status === 404 || response.status === 410) return { allowAll: true };
      if (!response.ok) return { disallowAll: true, reason: `robots.txt answered ${response.status}` };
      const body = await response.text();
      return { parser: robotsParser(`${origin}/robots.txt`, body) };
    } catch (error) {
      return { disallowAll: true, reason: `robots.txt could not be read: ${error.message}` };
    }
  }

  return {
    /** `{ allowed, reason }`; the reason is worth logging when a site is skipped. */
    async check(url) {
      const origin = new URL(url).origin;
      if (!entries.has(origin)) entries.set(origin, load(origin));
      const rules = await entries.get(origin);
      if (rules.allowAll) return { allowed: true };
      if (rules.disallowAll) return { allowed: false, reason: rules.reason };
      const verdict = rules.parser.isAllowed(url, userAgent);
      return verdict === false
        ? { allowed: false, reason: 'robots.txt disallows this path' }
        : { allowed: true };
    },

    async isAllowed(url) {
      return (await this.check(url)).allowed;
    },
  };
}
