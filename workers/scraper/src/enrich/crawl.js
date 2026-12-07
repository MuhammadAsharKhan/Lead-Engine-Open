import * as cheerio from 'cheerio';
import PQueue from 'p-queue';
import { LINK_KEYWORDS, extractLinks } from './extract.js';

export const REQUEST_DELAY_MS = 2000;
export const REQUEST_TIMEOUT_MS = 15000;
export const MAX_PAGES = 5;
// A small-business site is a few hundred KB; page builders with inline images reach 5–8 MB, and
// refusing those lost real addresses, so the cap only stops a genuinely unbounded document.
export const MAX_BODY_CHARS = 12_000_000;

/** One request every `minDelayMs` per host, shared by every crawl in a run. */
export function createHostLimiter({ minDelayMs = REQUEST_DELAY_MS, now = () => Date.now(), sleep = defaultSleep } = {}) {
  const lastAt = new Map();
  return async function waitTurn(url) {
    const host = new URL(url).host;
    const previous = lastAt.get(host) ?? 0;
    const wait = previous + minDelayMs - now();
    if (wait > 0) await sleep(wait);
    lastAt.set(host, Math.max(now(), previous + minDelayMs));
  };
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** One HTML page, with the bot's user agent and a hard timeout. */
export async function fetchPage(url, { fetchImpl = fetch, userAgent, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const response = await fetchImpl(url, {
    headers: { 'user-agent': userAgent, accept: 'text/html,application/xhtml+xml' },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const type = response.headers.get('content-type') ?? '';
  if (type && !/text\/html|application\/xhtml\+xml/i.test(type)) {
    throw new Error(`not HTML (${type})`);
  }
  const html = await response.text();
  if (html.length > MAX_BODY_CHARS) throw new Error('page is too large');
  return html;
}

function withoutHash(url) {
  const parsed = new URL(url);
  parsed.hash = '';
  return parsed.toString();
}

/**
 * The home page plus up to five pages whose URL or link text mentions contact,
 * about, careers, jobs, team or locations. Nothing is fetched that robots.txt disallows.
 */
export async function crawlSite(startUrl, options = {}) {
  const {
    fetchImpl = fetch,
    userAgent,
    robots,
    limiter = createHostLimiter({ minDelayMs: options.minDelayMs ?? REQUEST_DELAY_MS }),
    queue = new PQueue({ concurrency: options.concurrency ?? 3 }),
    maxPages = MAX_PAGES,
  } = options;

  const origin = new URL(startUrl).origin;
  const pages = [];
  const errors = [];

  async function allowed(url) {
    if (!robots) return { allowed: true };
    return robots.check(url);
  }

  async function visit(url) {
    try {
      await limiter(url);
      const html = await fetchPage(url, { fetchImpl, userAgent });
      return { url, html };
    } catch (error) {
      errors.push(`${url}: ${error.message}`);
      return null;
    }
  }

  const homeCheck = await allowed(startUrl);
  if (!homeCheck.allowed) {
    return { pages, errors: [`${startUrl}: ${homeCheck.reason ?? 'not allowed'}`], skipped: true };
  }

  const home = await visit(startUrl);
  if (!home) return { pages, errors };
  pages.push(home);

  const seen = new Set([withoutHash(startUrl)]);
  const candidates = [];
  for (const link of extractLinks(cheerio.load(home.html), startUrl)) {
    if (!LINK_KEYWORDS.test(`${link.url} ${link.text}`)) continue;
    if (new URL(link.url).origin !== origin) continue;
    const url = withoutHash(link.url);
    if (seen.has(url)) continue;
    seen.add(url);
    candidates.push(url);
  }

  const results = await Promise.all(
    candidates.slice(0, maxPages).map((url) =>
      queue.add(async () => {
        const check = await allowed(url);
        if (!check.allowed) {
          errors.push(`${url}: ${check.reason ?? 'not allowed'}`);
          return null;
        }
        return visit(url);
      }),
    ),
  );
  for (const page of results) if (page) pages.push(page);

  return { pages, errors };
}
