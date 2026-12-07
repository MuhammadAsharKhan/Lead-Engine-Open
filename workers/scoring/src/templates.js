/** The product line and question the templates are written around (DOC-2 section 5.2). */
export const DEFAULT_PRODUCT_LINE = 'attendance, leave, staff records and payslip documents';
export const DEFAULT_QUESTION = 'Would a short call next week work?';

/** The longest company name a greeting may carry before it is cut at a word boundary. */
const MAX_GREETING_NAME = 44;

const HONORIFIC = /^(?:dr|mr|mrs|ms|eng|engr|prof|sr|jr)\.$/i;

/** Legal endings a Maps listing carries and a greeting must not ("... Real Estate L.L.C.SP"). */
const LEGAL_SUFFIX =
  /[\s,·-]+(?:l\.?\s?l\.?\s?c\.?(?:\s*\.?\s*sp)?|llc|llp|l\.l\.p|ltd\.?|limited|w\.l\.l\.?|s\.p\.c\.?|p\.s\.c\.?|p\.j\.s\.c\.?|f\.z\.e\.?|f\.z\.?-?\s?llc|fzc?|co\.?|est\.?|inc\.?|sole proprietorship|establishment|branch|trading)$/i;

/** The readable head of a listing: Maps names glue keywords on with " | ", " / " or " - ". */
function listingHead(raw) {
  return String(raw ?? '')
    .split(/\s*\|\s*/)[0]
    .split(/\s+\/\s+/)[0]
    .split(/\s+[-–—]\s+/)[0]
    .trim();
}

/** Maps listings often repeat the name in Arabic; a Latin greeting drops those words. */
function withoutOtherScripts(name) {
  if (!/[\u0600-\u06FF]/.test(name)) return name;
  const kept = name.split(/\s+/).filter((word) => !/[\u0600-\u06FF]/.test(word));
  return kept.join(' ').replace(/[\s,·-]+$/, '').trim();
}

/**
 * "GAR.IRONING" and "Dr.Al Jundi" carry a dot where a space belongs. A chain of
 * single letters ("L.L.C.SP") is left alone for the legal-suffix stripper.
 */
function fixDottedToken(token) {
  if (HONORIFIC.test(token) || !token.includes('.')) return token;
  const parts = token.split('.').filter(Boolean);
  if (parts.length < 2 || parts.every((part) => part.length <= 1)) return token;
  return parts.join(' ');
}

function stripLegalSuffix(name) {
  let output = name;
  for (let guard = 0; guard < 6; guard += 1) {
    const next = output.replace(LEGAL_SUFFIX, '').replace(/[\s,·-]+$/, '').trim();
    if (next === output) break;
    output = next;
  }
  return output;
}

/** Shouted listing names read badly in a greeting; mixed-case names are left as the owner wrote them. */
function titleCaseIfShouting(name) {
  if (!/[A-Z]/.test(name) || /[a-z]/.test(name)) return name;
  return name.toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function truncateName(name) {
  if (name.length <= MAX_GREETING_NAME) return name;
  const cut = name.slice(0, MAX_GREETING_NAME).replace(/\s+\S*$/, '');
  return cut.replace(/[\s,.;:&/-]+$/, '');
}

/** A cut name can end mid-phrase ("... Services and Building"); drop the unfinished clause. */
function dropDanglingClause(name) {
  const match = name.match(/^(.*\S)\s+(?:and|&|of|for|the|in|at|to|with)\s.*$/i);
  if (!match) return name;
  const head = match[1].replace(/[\s,.;:&/-]+$/, '');
  return head.length >= 12 ? head : name;
}

/**
 * The company name a greeting can carry (DOC-2 section 5.2): the readable head of the
 * listing, legal endings and keyword tails removed, dotted abbreviations repaired.
 *
 * @param {string} raw
 * @returns {string}
 */
export function cleanCompanyName(raw) {
  const head = listingHead(raw);
  if (!head) return 'there';
  const repaired = withoutOtherScripts(head)
    .split(/\s+/)
    .map(fixDottedToken)
    .join(' ')
    .replace(/\s+/g, ' ');
  const name = truncateName(dropDanglingClause(stripLegalSuffix(titleCaseIfShouting(repaired)))).trim();
  return name || 'there';
}

/** Maps categories are Google's wording ("House cleaning service"), not a sentence subject. */
export function industryLabel(industry) {
  const text = String(industry ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return 'local';
  const lower = text.toLowerCase();
  const trimmed = lower
    .replace(/\s+(?:services?|company|shop|store)$/i, '')
    .replace(/\s+consultants?$/i, '')
    .trim();
  // Maps categories that read badly as a subject: "We help cleaners teams".
  const labels = { cleaners: 'cleaning', 'temp agency': 'staffing', dentist: 'dental' };
  return labels[trimmed] ?? trimmed ?? lower;
}

const EMIRATES = [
  [/^(?:dubai|dxb)$/, 'Dubai'],
  [/^(?:abu\s*dhabi|auh)$/, 'Abu Dhabi'],
  [/^(?:sharjah|shj)$/, 'Sharjah'],
  [/^(?:ajman|ajm)$/, 'Ajman'],
  [/^(?:ras\s*al[\s-]?khaimah|rak)$/, 'Ras Al Khaimah'],
  [/^(?:fujairah|fuj)$/, 'Fujairah'],
  [/^(?:umm\s*al[\s-]?quwain|uaq)$/, 'Umm Al Quwain'],
];

/**
 * The emirate a draft names, spelled the way a letter would spell it, so copy never reads
 * "in RAK" or "in your area" for a lead that sits in one of the seven emirates.
 *
 * @param {object} lead
 * @returns {string}
 */
export function emirateName(lead) {
  const city = String(lead?.city ?? '').replace(/\s+/g, ' ').trim();
  for (const [pattern, name] of EMIRATES) {
    if (pattern.test(city)) return name;
  }
  if (city) return city;
  const country = String(lead?.country ?? '').trim().toUpperCase();
  if (country === 'AE') return 'the UAE';
  if (country === 'SA') return 'Saudi Arabia';
  return 'your area';
}

/**
 * The per-vertical hook the first-message templates use: one honest sentence about how
 * attendance, leave and records are handled in that trade (DOC-2 section 5.2).
 */
const VERTICALS = [
  {
    key: 'laundry',
    test: /laundr|dry[\s-]?clean|laundromat|ironing|garment/i,
    hook: 'Laundry outlets run long shifts with a lot of cover, so attendance records are usually patched together.',
  },
  {
    key: 'dental',
    test: /dent|orthodont|medical|clinic/i,
    hook: 'Clinic rotas, leave and overtime are usually kept by the front desk.',
  },
  {
    key: 'food',
    test: /restaurant|cafe|cafeteria|gastropub|bakery|catering|food|buffet|pizza|steak|brunch|bar$/i,
    hook: 'Restaurant rotas change weekly, and attendance and leave often live in a notebook or a chat group.',
  },
  {
    key: 'cleaning',
    test: /clean|janitorial|housekeep|pest control|upholster|carpet|air duct|water tank|gutter|floor refinish/i,
    hook: 'Cleaning teams are usually split across several client sites, so attendance and leave end up in chat groups.',
  },
  {
    key: 'setup',
    test: /business|consult|corporate|formation|visa|account|audit|human resource|temp agency|advertising|development service|office space|leasing/i,
    hook: 'New companies need staff records from day one, often before any HR system exists.',
  },
  {
    key: 'facilities',
    test: /facilit|property|maintenance|hvac|contractor|construction|repair|energy|waste|garbage|septic|building|security|technical services/i,
    hook: 'Teams spread over several buildings usually track attendance and leave through a mix of spreadsheets and chat groups.',
  },
];

const FALLBACK_HOOK = 'Attendance and leave usually end up split between chat groups and spreadsheets.';

/**
 * Vertical family for a Maps category, with the hook sentence the templates render.
 *
 * @param {object} lead
 * @returns {{ key: string, hook: string }}
 */
export function verticalFor(lead) {
  const industry = String(lead?.industry ?? '');
  for (const vertical of VERTICALS) {
    if (vertical.test.test(industry)) return { key: vertical.key, hook: vertical.hook };
  }
  return { key: 'other', hook: FALLBACK_HOOK };
}

function matchesRegion(template, lead) {
  if (!template.region) return false;
  const region = String(template.region).toLowerCase();
  const city = String(lead?.city ?? '').toLowerCase();
  const country = String(lead?.country ?? '').toLowerCase();
  return city === region || country === region || emirateName(lead).toLowerCase() === region;
}

function matchesIndustry(template, lead) {
  if (!template.industry || !lead.industry) return false;
  const wanted = String(template.industry).toLowerCase();
  const actual = String(lead.industry).toLowerCase();
  return actual === wanted || actual.includes(wanted) || wanted.includes(actual);
}

/** Industry beats region; both beat a generic template. */
function specificity(template, lead) {
  return (matchesIndustry(template, lead) ? 4 : 0) + (matchesRegion(template, lead) ? 2 : 0);
}

/**
 * Most specific active template for the channel, kind and step, then a generic one.
 * Ties are broken by variant and name so the same lead always gets the same draft.
 *
 * @param {object[]} templates
 * @param {{ lead: object, channel: string, kind: string, step: number, language?: string }} query
 */
export function pickTemplate(templates, { lead, channel, kind, step, language = 'en' }) {
  const candidates = (templates ?? []).filter(
    (template) =>
      template.active !== false &&
      template.channel === channel &&
      template.kind === kind &&
      Number(template.step ?? 0) === Number(step) &&
      (!language || (template.language ?? 'en') === language),
  );

  const ranked = candidates
    .map((template) => ({ template, rank: specificity(template, lead) }))
    .sort(
      (a, b) =>
        b.rank - a.rank ||
        String(a.template.variant ?? '').localeCompare(String(b.template.variant ?? '')) ||
        String(a.template.name ?? '').localeCompare(String(b.template.name ?? '')),
    );

  return ranked[0]?.template ?? null;
}

function placeholders(lead, settings, opener) {
  return {
    name: cleanCompanyName(lead?.name),
    industry: industryLabel(lead?.industry),
    city: emirateName(lead),
    hook: verticalFor(lead).hook,
    opener: String(opener ?? '').trim(),
    productLine: DEFAULT_PRODUCT_LINE,
    question: DEFAULT_QUESTION,
    'sender.name': settings?.sender?.name || settings?.sender?.company || '',
  };
}

function fillLine(line, values) {
  let output = line;
  for (const [key, value] of Object.entries(values)) {
    output = output.split(`{{${key}}}`).join(value);
  }
  return output
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([.,!?])/g, '$1')
    .replace(/[ \t]+$/g, '');
}

/**
 * Render a template body. Placeholders inside a line are filled; a line that only held
 * `{{opener}}` is dropped when there is no opener, so the paragraph still reads naturally.
 *
 * @param {string} body
 * @param {{ lead?: object, settings?: object, opener?: string }} context
 */
export function renderBody(body, { lead, settings, opener = '' } = {}) {
  const values = placeholders(lead, settings, opener);
  const lines = String(body ?? '').split('\n');
  const rendered = [];
  for (const line of lines) {
    if (!values.opener && line.includes('{{opener}}')) continue;
    rendered.push(fillLine(line, values));
  }
  return rendered.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Render a one-line value such as a subject. */
export function renderLine(text, context = {}) {
  return fillLine(String(text ?? ''), placeholders(context.lead, context.settings, context.opener)).trim();
}
