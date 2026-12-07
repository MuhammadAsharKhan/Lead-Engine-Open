import { describe, expect, it } from 'vitest';
import { createRobotsCache } from '../src/robots.js';

function fakeFetch(bodyByUrl) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    const body = bodyByUrl[url];
    if (body instanceof Error) throw body;
    if (body === undefined) return { status: 404, ok: false, text: async () => '' };
    if (typeof body === 'number') return { status: body, ok: body >= 200 && body < 300, text: async () => '' };
    return { status: 200, ok: true, text: async () => body };
  };
  return { fetchImpl, calls };
}

const UA = 'LeadEngineBot/1.0 (+mailto:test@example.com)';

describe('createRobotsCache', () => {
  it('allows paths that robots.txt does not disallow', async () => {
    const { fetchImpl } = fakeFetch({ 'https://a.test/robots.txt': 'User-agent: *\nDisallow: /private' });
    const robots = createRobotsCache({ fetchImpl, userAgent: UA });

    expect(await robots.check('https://a.test/about')).toEqual({ allowed: true });
    const blocked = await robots.check('https://a.test/private/page');
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('robots.txt disallows this path');
  });

  it('treats a missing robots.txt as permission to crawl', async () => {
    const { fetchImpl } = fakeFetch({});
    const robots = createRobotsCache({ fetchImpl, userAgent: UA });
    expect(await robots.isAllowed('https://b.test/')).toBe(true);
  });

  it('blocks the host when robots.txt fails for another reason', async () => {
    const { fetchImpl } = fakeFetch({ 'https://c.test/robots.txt': 500 });
    const robots = createRobotsCache({ fetchImpl, userAgent: UA });
    const result = await robots.check('https://c.test/');
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('500');
  });

  it('blocks the host when robots.txt cannot be read at all', async () => {
    const { fetchImpl } = fakeFetch({ 'https://d.test/robots.txt': new Error('ECONNRESET') });
    const robots = createRobotsCache({ fetchImpl, userAgent: UA });
    const result = await robots.check('https://d.test/page');
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('ECONNRESET');
  });

  it('reads robots.txt once per host and sends the user agent', async () => {
    const { fetchImpl, calls } = fakeFetch({ 'https://e.test/robots.txt': 'User-agent: *\nAllow: /' });
    const robots = createRobotsCache({ fetchImpl, userAgent: UA });

    await robots.isAllowed('https://e.test/one');
    await robots.isAllowed('https://e.test/two');
    expect(calls.filter((call) => call.url.endsWith('/robots.txt'))).toHaveLength(1);
    expect(calls[0].options.headers['user-agent']).toBe(UA);
  });
});
