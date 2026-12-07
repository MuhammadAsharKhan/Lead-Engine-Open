import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crawlSite, createHostLimiter } from '../src/enrich/crawl.js';
import { createRobotsCache } from '../src/robots.js';
import { startMockSites } from './mock-site.js';

let mock;

beforeAll(async () => {
  mock = await startMockSites({ port: 0 });
});

afterAll(async () => {
  await mock.close();
});

function crawlOptions() {
  const userAgent = 'LeadEngineBot/1.0 (+mailto:test@example.com)';
  return { userAgent, minDelayMs: 0, robots: createRobotsCache({ userAgent }) };
}

describe('createHostLimiter', () => {
  it('waits 2 seconds between requests to the same host only', async () => {
    let now = 1000;
    const waits = [];
    const limiter = createHostLimiter({
      minDelayMs: 2000,
      now: () => now,
      sleep: async (ms) => {
        waits.push(ms);
        now += ms;
      },
    });

    await limiter('https://a.test/one');
    await limiter('https://a.test/two');
    await limiter('https://b.test/one');

    expect(waits).toEqual([1000, 2000]);
  });
});

describe('crawlSite', () => {
  it('reads the home page and up to five matching pages', async () => {
    const base = `${mock.sites[0].url}/`;
    const result = await crawlSite(base, crawlOptions());

    expect(result.pages.map((page) => page.url)).toEqual([base, `${base}contact/`, `${base}careers/`]);
    expect(result.errors).toEqual([]);
  });

  it('skips a site whose robots.txt disallows everything', async () => {
    const site = mock.sites[12];
    const result = await crawlSite(`${site.url}/`, crawlOptions());

    expect(result.pages).toEqual([]);
    expect(result.skipped).toBe(true);
    expect(result.errors[0]).toContain('robots.txt');
  });

  it('skips only the disallowed page, not the whole site', async () => {
    const base = `${mock.sites[28].url}/`;
    const result = await crawlSite(base, crawlOptions());

    expect(result.pages.map((page) => page.url)).toContain(`${base}careers/`);
    expect(result.pages.map((page) => page.url)).not.toContain(`${base}contact/`);
    expect(result.errors.some((error) => error.includes('/contact/'))).toBe(true);
  });

  it('records a failing page and keeps the pages that worked', async () => {
    const base = `${mock.sites[1].url}/`;
    const fetchImpl = async (url, options) => {
      if (String(url).includes('/contact/')) throw new Error('ECONNREFUSED');
      return fetch(url, options);
    };
    const result = await crawlSite(base, { ...crawlOptions(), fetchImpl });

    expect(result.pages).toHaveLength(2);
    expect(result.errors.some((error) => error.includes('ECONNREFUSED'))).toBe(true);
  });
});
