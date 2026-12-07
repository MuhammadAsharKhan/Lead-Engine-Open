import { classifyEmail } from '../normalize/index.js';
import { verifyEmail } from '../verify/adapter.js';
import { crawlSite } from './crawl.js';
import { buildExcerpt } from './excerpt.js';
import { detectSignals } from './signals.js';
import { extractPage } from './extract.js';

const EMAIL_ORDER = { generic: 0, personal: 1, unknown: 2 };

export function mergeEmails(existing, incoming) {
  const emails = new Map(existing.map((email) => [email.address, email]));
  for (const email of incoming) {
    const hit = emails.get(email.address);
    if (!hit) emails.set(email.address, email);
    else if (!hit.sourceUrl && email.sourceUrl) hit.sourceUrl = email.sourceUrl;
  }
  return [...emails.values()];
}

export function mergePhones(existing, incoming) {
  const phones = existing.map((phone) => ({ ...phone }));
  for (const phone of incoming) {
    const hit = phones.find((entry) => entry.e164 === phone.e164);
    if (!hit) phones.push({ ...phone });
    else if (hit.type !== 'mobile' && phone.type === 'mobile') hit.type = 'mobile';
  }
  return phones;
}

/**
 * Crawl a business website and return what the extractors found.
 * `failed` means the site could not be read; `skipped` means we chose not to
 * (robots.txt), which is not an error for the lead.
 */
export async function enrichSite(url, options = {}) {
  const crawl = await crawlSite(url, options);
  if (!crawl.pages.length) {
    return {
      skipped: Boolean(crawl.skipped),
      failed: !crawl.skipped,
      errors: crawl.errors,
      emails: [],
      phones: [],
      social: {},
      signals: detectSignals({}),
      excerpt: '',
    };
  }

  const pages = crawl.pages.map((page) => extractPage(page.html, { url: page.url, country: options.country }));
  let emails = [];
  let phones = [];
  const social = {};
  const languages = [];
  for (const page of pages) {
    emails = mergeEmails(emails, page.emails.map((email) => ({ ...email, type: classifyEmail(email.address) })));
    phones = mergePhones(phones, page.phones);
    for (const field of ['facebook', 'instagram', 'linkedin']) {
      if (!social[field] && page.social[field]) social[field] = page.social[field];
    }
    if (page.language) languages.push(page.language);
  }

  // One MX check per domain, not per address.
  const domains = [...new Set(emails.map((email) => email.address.split('@')[1]))];
  const checks = new Map();
  await Promise.all(
    domains.map(async (domain) => {
      checks.set(domain, await verifyEmail(`check@${domain}`, options));
    }),
  );
  emails = emails
    .map((email) => ({ ...email, ...checks.get(email.address.split('@')[1]) }))
    .sort((left, right) => EMAIL_ORDER[left.type] - EMAIL_ORDER[right.type]);

  const text = pages.map((page) => page.text).join('\n\n');
  const signals = detectSignals({ pages: crawl.pages, text, languages });
  const excerpt = buildExcerpt(pages);

  return {
    skipped: false,
    failed: false,
    errors: crawl.errors,
    emails,
    phones,
    social,
    signals,
    excerpt,
    pagesFetched: crawl.pages.length,
  };
}
