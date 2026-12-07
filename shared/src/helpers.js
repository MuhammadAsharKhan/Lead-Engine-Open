// Full metadata: the default set has no line type for Gulf numbers, and we need it.
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { BLOCKED_DOMAINS, DEFAULTS, STAGE_RANK, WEEKDAY_NAMES } from './constants.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** True when the lead has at least one phone a human could reach on WhatsApp. */
export function isWhatsAppCapable(lead) {
  const phones = lead?.phones ?? [];
  return phones.some((phone) => phone?.type === 'mobile' && Boolean(phone?.e164));
}

/** A single address is usable when it is not known bad. */
export function isUsableEmail(email) {
  if (!email?.address) return false;
  const verified = email.verified ?? 'unknown';
  if (verified !== 'valid' && verified !== 'unknown') return false;
  return email.mxOk !== false;
}

/** First usable email of the lead, or null. */
export function usableEmail(lead) {
  const emails = lead?.emails ?? [];
  return emails.find(isUsableEmail) ?? null;
}

/** Working days and send window of a lead's country, falling back to the settings. */
export function leadSendWindow(lead, settings) {
  const cfg = (settings?.countryConfig ?? []).find((entry) => entry.country === lead?.country);
  const tz = cfg?.tz || lead?.tz || settings?.defaultTz || 'UTC';
  const window = cfg?.sendWindow?.start ? cfg.sendWindow : settings?.sendWindow || DEFAULTS.sendWindow;
  const workingDays = cfg?.workingDays?.length ? cfg.workingDays : [0, 1, 2, 3, 4];
  return { tz, window, workingDays };
}

/** Calendar parts of an instant in a time zone. */
export function zonedParts(date, tz = 'UTC') {
  const at = date instanceof Date ? date : new Date(date);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour12: false,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = {};
  for (const part of formatter.formatToParts(at)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  let hour = Number(parts.hour);
  if (hour === 24) hour = 0;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour,
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: WEEKDAY_NAMES.indexOf(parts.weekday),
  };
}

/** `YYYY-MM-DD` for the instant, in the given time zone. */
export function dayKey(date, tz = 'UTC') {
  const parts = zonedParts(date, tz);
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

/** How many calendar days separate two day keys (later minus earlier). */
export function daysBetweenKeys(earlierKey, laterKey) {
  return Math.round((Date.parse(`${laterKey}T00:00:00Z`) - Date.parse(`${earlierKey}T00:00:00Z`)) / DAY_MS);
}

/** Wall-clock reading of the instant, expressed as if it were UTC. */
function wallClockMs(date, tz) {
  const parts = zonedParts(date, tz);
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

/** UTC instant of local midnight for the instant's day in `tz`. */
export function startOfDayInTz(date, tz = 'UTC') {
  const at = date instanceof Date ? date : new Date(date);
  const parts = zonedParts(at, tz);
  const targetWall = Date.UTC(parts.year, parts.month - 1, parts.day, 0, 0, 0);
  const offset = wallClockMs(at, tz) - at.getTime();
  let guess = targetWall - offset;
  // One correction pass keeps DST boundaries honest.
  guess += targetWall - wallClockMs(new Date(guess), tz);
  return new Date(guess);
}

/** `{ start, end }` of the instant's local day in `tz`; `end` is exclusive. */
export function zonedDayRange(date, tz = 'UTC') {
  const start = startOfDayInTz(date, tz);
  // 36 hours is past midnight in every time zone, so this lands on the next local day.
  const end = startOfDayInTz(new Date(start.getTime() + 36 * 60 * 60 * 1000), tz);
  return { start, end };
}

/**
 * The cap in force for a channel: the lower of the daily cap and the current ramp step.
 * `today` is a Date (or anything `new Date()` accepts).
 */
export function effectiveCap(channel, settings, today = new Date()) {
  const cap = Number(settings?.dailyCaps?.[channel] ?? 0);
  const plan = settings?.rampPlan?.[channel];
  if (!plan?.startDate || !Array.isArray(plan.steps) || plan.steps.length === 0) return cap;

  const tz = settings?.defaultTz || 'UTC';
  const elapsed = daysBetweenKeys(dayKey(plan.startDate, tz), dayKey(today, tz));
  const steps = [...plan.steps].sort((a, b) => a.days - b.days);
  let stepCap = steps[0].cap;
  for (const step of steps) {
    if (elapsed >= step.days) stepCap = step.cap;
  }
  return Math.min(cap, stepCap);
}

/** Canonical business domain, or null for a blocked host, an unparsable value or a non-web URL. */
export function toBusinessDomain(url) {
  if (typeof url !== 'string') return null;
  const raw = url.trim();
  if (!raw) return null;
  let candidate = raw;
  if (!/^https?:\/\//i.test(candidate)) {
    // Any other scheme (mailto:, tel:, javascript:) is not a website.
    if (/^[a-z][a-z0-9+.-]*:/i.test(candidate)) return null;
    candidate = `https://${candidate}`;
  }
  let host;
  try {
    host = new URL(candidate).hostname.toLowerCase();
  } catch {
    return null;
  }
  host = host.replace(/\.$/, '');
  if (host.startsWith('www.')) host = host.slice(4);
  if (!host.includes('.')) return null;
  if (isBlockedDomain(host)) return null;
  return host;
}

/** True when the host is, or is a subdomain of, a blocked host. */
export function isBlockedDomain(host) {
  if (!host) return false;
  const clean = String(host).toLowerCase().replace(/^www\./, '');
  return BLOCKED_DOMAINS.some((blocked) => clean === blocked || clean.endsWith(`.${blocked}`));
}

/**
 * E.164 number plus a phone type. Returns null when the number is not valid.
 * `FIXED_LINE_OR_MOBILE` is stored as `mobile` (DOCUMENTATION-3 helpers).
 */
export function normalizePhone(raw, country) {
  if (raw === null || raw === undefined) return null;
  const value = String(raw).trim();
  if (!value) return null;
  const parsed = parsePhoneNumberFromString(value, country || undefined);
  if (!parsed || !parsed.isValid()) return null;
  const kind = parsed.getType();
  let type = 'unknown';
  if (kind === 'MOBILE' || kind === 'FIXED_LINE_OR_MOBILE') type = 'mobile';
  else if (kind === 'FIXED_LINE') type = 'landline';
  return { e164: parsed.number, type };
}

/** Position of a stage in the forward-only rank, or -1 for terminal stages. */
export function stageRank(stage) {
  return STAGE_RANK[stage] ?? -1;
}
