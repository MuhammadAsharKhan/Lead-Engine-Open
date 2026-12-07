import { FORBIDDEN_CLAIMS } from './constants.js';

export { FORBIDDEN_CLAIMS };

/**
 * Flattery clichés and fake familiarity or referrals (DOC-2 section 5.4).
 * Kept apart from FORBIDDEN_CLAIMS because these are about tone, not product claims.
 */
export const FORBIDDEN_PHRASES = [
  'i hope this finds you well',
  'hope this finds you well',
  'hope you are well',
  'i was referred',
  'we were referred',
  'you were recommended',
  'as a fellow',
];

/** The product description must name the product, not "software" in general. */
export const PRODUCT_TERMS = ['attendance', 'leave', 'record', 'payslip'];

/** WhatsApp and email are counted differently; LinkedIn comes from the settings. */
const CHARACTER_LIMITS = { whatsapp: 450 };
const EMAIL_WORD_LIMIT = 120;
const DEFAULT_LINKEDIN_LIMIT = 200;

/** A run of digits short enough to be a house number or a price is not a phone number. */
const MIN_PHONE_DIGITS = 9;

const EMAIL_RE = /[^\s<>()"'@]+@[^\s<>()"']+\.[a-z]{2,}/gi;
const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"')]+/gi;
const BARE_DOMAIN_RE = /\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}\b/gi;
const PHONE_RE = /\+?\d[\d\s().-]{5,}\d/g;

function bodyAndSubject(message) {
  if (typeof message === 'string') return { body: message, subject: '' };
  return { body: message?.body ?? '', subject: message?.subject ?? '' };
}

function lower(value) {
  return String(value ?? '').toLowerCase();
}

/**
 * Host of a URL or bare domain, without `www.`. Kept local so the browser bundle does not pull
 * in the phone-number metadata that the rest of `helpers.js` needs.
 */
function hostOf(value) {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  let host;
  try {
    host = new URL(candidate).hostname.toLowerCase();
  } catch {
    return null;
  }
  host = host.replace(/\.$/, '');
  return host.startsWith('www.') ? host.slice(4) : host;
}

/**
 * A bare-domain match is only treated as a link when its last label is a plausible TLD.
 * Company names read as domains otherwise: "L.L.C.SP" in a greeting, "GAR.IRONING",
 * "Dr.Al Jundi", which rejected three real leads (DOC-2 section 5.4).
 */
const COMMON_TLDS = new Set([
  'com', 'net', 'org', 'io', 'co', 'biz', 'info', 'online', 'site', 'shop', 'store', 'xyz',
  'app', 'dev', 'ai', 'tech', 'cloud', 'agency', 'group', 'global', 'solutions', 'services',
  'company', 'design', 'media', 'digital', 'pro', 'center', 'centre', 'academy', 'care',
  'ae', 'sa', 'qa', 'kw', 'om', 'bh', 'uk', 'us', 'de', 'fr', 'es', 'it', 'nl', 'be', 'ch',
  'se', 'no', 'dk', 'fi', 'ie', 'pt', 'pl', 'cz', 'gr', 'tr', 'ru', 'ua', 'in', 'pk', 'bd',
  'lk', 'np', 'ph', 'sg', 'my', 'id', 'th', 'vn', 'jp', 'kr', 'cn', 'hk', 'tw', 'au', 'nz',
  'ca', 'mx', 'br', 'ar', 'cl', 'za', 'eg', 'ma', 'ke', 'ng', 'test', 'local', 'example',
]);

const LEGAL_LABELS = new Set([
  'llc', 'llp', 'ltd', 'inc', 'co', 'sp', 'spc', 'psc', 'pjsc', 'wll', 'fze', 'fzc', 'fz',
  'est', 'br', 'branch', 'limited', 'establishment', 'trading',
]);

const HONORIFIC_LABELS = new Set(['dr', 'mr', 'mrs', 'ms', 'eng', 'engr', 'prof', 'sr', 'jr']);

/** A company name in a greeting looks like a domain; a real link has a real TLD. */
function looksLikeCompanyName(host) {
  const labels = String(host ?? '').split('.').filter(Boolean);
  if (labels.length < 2) return true;
  if (LEGAL_LABELS.has(labels[labels.length - 1])) return true;
  if (HONORIFIC_LABELS.has(labels[0])) return true;
  if (labels.every((label) => label.length <= 1)) return true;
  return !COMMON_TLDS.has(labels[labels.length - 1]);
}

/** Every host the body may mention: the lead's own site plus the sender's two links. */
function allowedHosts(lead, settings) {
  const hosts = new Set();
  for (const candidate of [
    lead?.website,
    lead?.domain,
    settings?.sender?.bookingUrl,
    settings?.sender?.websiteUrl,
  ]) {
    const host = hostOf(candidate);
    if (host) hosts.add(host);
    else if (typeof candidate === 'string' && candidate.trim()) hosts.add(lower(candidate.trim()));
  }
  return hosts;
}

function hostIsAllowed(host, allowed) {
  if (!host) return false;
  for (const entry of allowed) {
    if (host === entry || host.endsWith(`.${entry}`)) return true;
  }
  return false;
}

function digits(value) {
  return String(value ?? '').replace(/\D/g, '');
}

/** Phone numbers the draft may contain: the lead's own numbers. */
function allowedPhoneDigits(lead) {
  return (lead?.phones ?? []).map((phone) => digits(phone?.e164)).filter((value) => value.length >= MIN_PHONE_DIGITS);
}

/** Email addresses the draft may contain: the sender's and the lead's own. */
function allowedEmails(lead, settings) {
  const addresses = new Set();
  if (settings?.sender?.email) addresses.add(lower(settings.sender.email));
  for (const email of lead?.emails ?? []) {
    if (email?.address) addresses.add(lower(email.address));
  }
  return addresses;
}

function phoneIsAllowed(found, allowed) {
  if (found.length < MIN_PHONE_DIGITS) return true;
  return allowed.some((value) => value.endsWith(found) || found.endsWith(value));
}

function countQuestions(body) {
  // Arabic uses its own question mark, and an Arabic draft still has to ask exactly one.
  return (body.match(/[?\u061F]/g) ?? []).length;
}

function productTermCount(body) {
  const text = lower(body);
  return PRODUCT_TERMS.filter((term) => new RegExp(`\\b${term}`, 'i').test(text)).length;
}

/**
 * Guardrail runner (DOC-2 section 5.4). Runs on every draft in Tool 2 and again in Tool 4.
 * Plain-language problems only; the first one is what a user should read.
 *
 * @param {{ message?: object|string, lead?: object, settings?: object, channel?: string }} input
 * @returns {{ ok: boolean, problems: string[] }}
 */
export function checkMessage({ message, lead, settings, channel } = {}) {
  const { body, subject } = bodyAndSubject(message);
  const problems = [];
  const scanText = `${subject}\n${body}`;

  if (!body.trim()) {
    return { ok: false, problems: ['The draft is empty.'] };
  }

  const forbidden = [...FORBIDDEN_CLAIMS, ...FORBIDDEN_PHRASES].filter((claim) =>
    lower(scanText).includes(claim),
  );
  for (const claim of forbidden) {
    problems.push(`The draft makes a claim we must not make: "${claim}".`);
  }

  const emails = scanText.match(EMAIL_RE) ?? [];
  const addresses = allowedEmails(lead, settings);
  for (const email of new Set(emails.map(lower))) {
    if (!addresses.has(email)) problems.push(`The draft contains an email address that is not yours or the lead's: ${email}.`);
  }

  const allowed = allowedHosts(lead, settings);
  const linkHosts = new Set();
  for (const match of scanText.match(URL_RE) ?? []) {
    const host = hostOf(match);
    linkHosts.add(host ?? lower(match));
  }
  for (const match of scanText.replace(EMAIL_RE, ' ').match(BARE_DOMAIN_RE) ?? []) {
    const host = hostOf(match);
    linkHosts.add(host ?? lower(match));
  }
  for (const host of linkHosts) {
    if (hostIsAllowed(host, allowed)) continue;
    // Company names in a greeting are not links; only a real-looking domain is a problem.
    if (looksLikeCompanyName(host)) continue;
    problems.push(`The draft links to ${host}, which is not the lead's site or one of your links.`);
  }

  const phones = allowedPhoneDigits(lead);
  for (const match of scanText.match(PHONE_RE) ?? []) {
    const found = digits(match);
    if (!phoneIsAllowed(found, phones)) {
      problems.push(`The draft contains a phone number that is not yours or the lead's: ${match.trim()}.`);
    }
  }

  const limit =
    channel === 'linkedin' ? Number(settings?.linkedinNoteLimit ?? DEFAULT_LINKEDIN_LIMIT) : undefined;
  if (limit && body.length > limit) {
    problems.push(`The draft is ${body.length} characters; LinkedIn allows ${limit}.`);
  } else if (channel === 'whatsapp' && body.length > CHARACTER_LIMITS.whatsapp) {
    problems.push(`The draft is ${body.length} characters; WhatsApp allows ${CHARACTER_LIMITS.whatsapp}.`);
  } else if (channel === 'email') {
    const words = body.trim().split(/\s+/).filter(Boolean).length;
    if (words > EMAIL_WORD_LIMIT) {
      problems.push(`The draft is ${words} words; email allows ${EMAIL_WORD_LIMIT} words.`);
    }
  }

  const questions = countQuestions(body);
  if (questions === 0) problems.push('The draft has no question; it must ask exactly one.');
  if (questions > 1) problems.push(`The draft asks ${questions} questions; it must ask exactly one.`);

  const language = lower(message?.language ?? 'en') || 'en';

  // The product line is an English phrase, so the wording check runs on English drafts.
  // Arabic drafts are covered by the mandatory human review below.
  if (language !== 'ar' && productTermCount(body) < 2) {
    problems.push('The draft does not describe the product (attendance, leave, records, payslip documents).');
  }

  if (!['en', 'ar'].includes(language)) {
    problems.push(`The draft language "${language}" is not supported; use en or ar.`);
  } else if (language === 'ar' && !message?.needsHumanReview) {
    problems.push('Arabic drafts must be marked for human review.');
  }

  return { ok: problems.length === 0, problems };
}

/**
 * Evidence rule for AI openers (DOC-2 section 5.4). Not called by checkMessage;
 * AI mode is prompt 6 and will call this before it accepts an opener.
 *
 * @param {{ message?: object, lead?: object }} input
 * @returns {{ ok: boolean, problems: string[] }}
 */
export function checkEvidence({ message, lead } = {}) {
  const evidence = typeof message?.evidence === 'string' ? message.evidence.trim() : '';
  if (!evidence) {
    return { ok: false, problems: ['The AI opener has no evidence quote, so it cannot be used.'] };
  }
  const excerpt = typeof lead?.signals?.excerpt === 'string' ? lead.signals.excerpt : '';
  if (!excerpt.includes(evidence)) {
    return { ok: false, problems: ['The evidence quote does not appear in the website text, so it cannot be used.'] };
  }
  return { ok: true, problems: [] };
}
