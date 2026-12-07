import { normalizePhone, toBusinessDomain } from '@lead-engine/shared';

/** Mailboxes that belong to a company rather than a person (DOC-1 section 3). */
export const GENERIC_LOCAL_PARTS = new Set([
  'info',
  'hr',
  'admin',
  'contact',
  'contactus',
  'sales',
  'support',
  'careers',
  'jobs',
  'hello',
  'office',
  'reception',
  'enquiries',
  'enquiry',
  'accounts',
  'billing',
  'marketing',
  'operations',
  'ops',
  'recruitment',
  'recruiting',
  'people',
  'payroll',
  'team',
]);

/** `first.last@`, `first_last@` and `first-last@` read as a person. */
const PERSONAL_LOCAL_PART = /^[a-z]{2,}(?:[._-][a-z]{2,}){1,3}\d{0,2}$/;

/** Hosts whose URL is a social profile, mapped to the `social` field it fills. */
const SOCIAL_HOSTS = [
  ['facebook.com', 'facebook'],
  ['fb.com', 'facebook'],
  ['instagram.com', 'instagram'],
  ['linkedin.com', 'linkedin'],
];

/** Names are trimmed, NFC-normalized and collapsed to single spaces. */
export function cleanName(value) {
  return String(value ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

/** `generic` for a company mailbox, `personal` for a name, `unknown` otherwise. */
export function classifyEmail(address) {
  const local = String(address ?? '').split('@')[0]?.toLowerCase() ?? '';
  if (!local) return 'unknown';
  if (GENERIC_LOCAL_PARTS.has(local)) return 'generic';
  const head = local.split(/[._-]/)[0];
  if (GENERIC_LOCAL_PARTS.has(head) && /^[a-z]+[._-][a-z0-9._-]*$/.test(local)) return 'generic';
  if (PERSONAL_LOCAL_PART.test(local)) return 'personal';
  return 'unknown';
}

/** A clean absolute URL, or null when the value is not an http(s) website. */
export function normalizeWebsite(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https?:\/\//i.test(raw)) return null;
  const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw.replace(/^\/+/, '')}`;
  let url;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (!url.hostname.includes('.')) return null;
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

/** `social` entry for a blocked host, or null when the host is not a social profile. */
export function socialFromUrl(value) {
  let host;
  try {
    host = new URL(String(value)).hostname.toLowerCase();
  } catch {
    return null;
  }
  for (const [blocked, field] of SOCIAL_HOSTS) {
    if (host === blocked || host.endsWith(`.${blocked}`)) {
      const url = String(value);
      return field === 'linkedin' && !/linkedin\.com\/(company|in|school)\//i.test(url) ? null : { [field]: url };
    }
  }
  return null;
}

/** Time zone for a country from the settings, if configured. */
export function tzForCountry(settings, country) {
  const entry = (settings?.countryConfig ?? []).find((config) => config.country === country);
  return entry?.tz;
}

function asList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) return [value];
  return [];
}

/**
 * A raw source row turned into the `Lead` shape of DOCUMENTATION-3 section 3.
 * Returns null when there is no usable name.
 */
export function normalizeBusiness(raw, { job = {}, settings, sourceType = 'csv' } = {}) {
  const name = cleanName(raw?.name);
  if (!name) return null;

  // `||`, not `??`: a CSV column that exists but is empty (`country,`) still falls back to the job.
  const country = String(raw.country || job.country || '')
    .trim()
    .toUpperCase() || undefined;
  const city = cleanName(raw.city || job.city) || undefined;
  const website = normalizeWebsite(raw.website);
  const domain = website ? toBusinessDomain(website) : null;

  const social = {};
  const rawSocial = raw.social ?? {};
  for (const field of ['linkedin', 'facebook', 'instagram']) {
    if (rawSocial[field]) social[field] = rawSocial[field];
  }
  if (website && !domain) {
    const fallback = socialFromUrl(website);
    for (const [field, value] of Object.entries(fallback ?? {})) {
      if (!social[field]) social[field] = value;
    }
  }

  const phones = [];
  for (const value of asList(raw.phones ?? raw.phone)) {
    const phone = normalizePhone(value, country);
    if (!phone) continue;
    if (phones.some((entry) => entry.e164 === phone.e164)) continue;
    phones.push({ ...phone, source: sourceType });
  }

  const emails = [];
  for (const value of asList(raw.emails ?? raw.email)) {
    const address = String(value).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(address)) continue;
    if (emails.some((entry) => entry.address === address)) continue;
    emails.push({
      address,
      type: classifyEmail(address),
      mxOk: null,
      verified: 'unknown',
      sourceUrl: raw.sourceUrl,
    });
  }

  const data = {
    name,
    industry: cleanName(raw.industry || job.industry) || undefined,
    country,
    city,
    address: cleanName(raw.address) || undefined,
    tz: tzForCountry(settings, country),
    website: website ?? undefined,
    phones,
    emails,
    social,
    source: {
      type: sourceType,
      url: raw.sourceUrl ?? website ?? undefined,
      fetchedAt: new Date(),
      jobId: job._id ?? undefined,
    },
    signals: {
      branches: 0,
      hasCareersPage: false,
      hiringHr: false,
      shiftIndustry: false,
      sizeHint: 'unknown',
      languages: [],
    },
    enrichStatus: domain ? 'pending' : 'skipped',
    enrichRetries: 0,
  };
  // `domain` is never null and never a blocked host.
  if (domain) data.domain = domain;
  return data;
}
