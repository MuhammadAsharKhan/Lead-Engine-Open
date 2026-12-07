import * as cheerio from 'cheerio';
import { normalizePhone } from '@lead-engine/shared';

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
const OBFUSCATED_AT = /\s*[\[(]\s*(?:at|@)\s*[\])]\s*/gi;
const OBFUSCATED_DOT = /\s*[\[(]\s*(?:dot|\.)\s*[\])]\s*/gi;
const PHONE_RE = /\+?\d[\d\s().-]{6,}\d/g;
const IGNORED_EMAIL_SUFFIX = /\.(png|jpe?g|gif|svg|webp|css|js)$/i;

/** Words in a link URL or its text that make a page worth fetching. */
export const LINK_KEYWORDS = /contact|about|careers?|jobs?|team|locations?/i;

export function visibleText($) {
  $('script,style,noscript,svg,iframe,template').remove();
  return $('body')
    .text()
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function deobfuscate(text) {
  return String(text).replace(OBFUSCATED_AT, '@').replace(OBFUSCATED_DOT, '.');
}

function isEmail(value) {
  return /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(value) && !IGNORED_EMAIL_SUFFIX.test(value);
}

/** `mailto:` links plus visible and `[at]`-style addresses, each with the page it came from. */
export function extractEmails($, pageUrl) {
  const found = new Map();

  $('a[href]').each((_, element) => {
    const href = $(element).attr('href') ?? '';
    if (!/^mailto:/i.test(href)) return;
    let address = href.slice(7).split('?')[0];
    try {
      address = decodeURIComponent(address);
    } catch {
      return;
    }
    address = address.trim().toLowerCase();
    if (isEmail(address)) found.set(address, pageUrl);
  });

  for (const match of deobfuscate(visibleText($)).matchAll(EMAIL_RE)) {
    const address = match[0].toLowerCase().replace(/[.,;:]+$/, '');
    if (isEmail(address) && !found.has(address)) found.set(address, pageUrl);
  }

  return [...found].map(([address, sourceUrl]) => ({ address, sourceUrl }));
}

/** Facebook, Instagram and LinkedIn links found on the page. */
export function extractSocial($) {
  const social = {};
  $('a[href]').each((_, element) => {
    const href = $(element).attr('href') ?? '';
    if (!/^https?:\/\//i.test(href)) return;
    if (!social.facebook && /(^|\.)facebook\.com\//i.test(href)) social.facebook = href;
    if (!social.instagram && /(^|\.)instagram\.com\//i.test(href)) social.instagram = href;
    if (!social.linkedin && /(^|\.)linkedin\.com\/(company|in|school)\//i.test(href)) social.linkedin = href;
  });
  return social;
}

/** Normalized phone numbers mentioned in the page text. */
export function extractPhones($, country) {
  const phones = [];
  for (const match of visibleText($).matchAll(PHONE_RE)) {
    const phone = normalizePhone(match[0], country);
    if (!phone) continue;
    if (phones.some((entry) => entry.e164 === phone.e164)) continue;
    phones.push(phone);
  }
  return phones;
}

/** Absolute same-page links, with the text the visitor sees. */
export function extractLinks($, pageUrl) {
  const links = [];
  $('a[href]').each((_, element) => {
    const href = $(element).attr('href') ?? '';
    if (!href || href.startsWith('#') || /^(mailto|tel|javascript):/i.test(href)) return;
    let url;
    try {
      url = new URL(href, pageUrl);
    } catch {
      return;
    }
    if (!/^https?:$/i.test(url.protocol)) return;
    url.hash = '';
    links.push({ url: url.toString(), text: $(element).text().trim().slice(0, 80) });
  });
  return links;
}

/** Everything one page offers. */
export function extractPage(html, { url, country } = {}) {
  const $ = cheerio.load(html);
  const lang = ($('html').attr('lang') ?? '').split(/[-_]/)[0].toLowerCase();
  return {
    url,
    title: $('title').first().text().trim(),
    language: /^[a-z]{2}$/.test(lang) ? lang : null,
    emails: extractEmails($, url),
    phones: extractPhones($, country),
    social: extractSocial($),
    links: extractLinks($, url),
    text: visibleText($),
  };
}
