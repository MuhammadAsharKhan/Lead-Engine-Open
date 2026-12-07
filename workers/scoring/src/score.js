import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isWhatsAppCapable, usableEmail } from '@lead-engine/shared';

/** Weights and tier boundaries (DOC-2 section 4), read once from the config file. */
export const scoringConfig = JSON.parse(
  readFileSync(new URL('../config/scoring.json', import.meta.url), 'utf8'),
);

const EXCLUDED_STAGES = new Set(['won', 'lost', 'do_not_contact']);
const HIGH_VALUE_SIZES = new Set(['medium', 'large']);

/** True when the lead must not be scored at all (DOC-2 section 4). */
export function isExcluded(lead) {
  return Boolean(lead?.optedOut) || EXCLUDED_STAGES.has(lead?.stage);
}

/** Tier for a score. A is 70 and above, B is 40 to 69, C is below 40. */
export function tierFor(score, config = scoringConfig) {
  if (score >= config.tiers.A) return 'A';
  if (score >= config.tiers.B) return 'B';
  return 'C';
}

/**
 * The scoring inputs, reduced to the fields a reason is derived from. `priorityCountries`
 * comes from the settings document and is merged into the config by the caller.
 */
function scoringInputs(lead, config) {
  return {
    industry: lead.industry ?? '',
    country: lead.country ?? '',
    website: lead.website ?? '',
    domain: lead.domain ?? '',
    emails: (lead.emails ?? []).map((email) => ({
      address: email?.address ?? '',
      verified: email?.verified ?? 'unknown',
      mxOk: email?.mxOk ?? null,
    })),
    phones: (lead.phones ?? []).map((phone) => ({ e164: phone?.e164 ?? '', type: phone?.type ?? '' })),
    signals: {
      branches: lead.signals?.branches ?? 0,
      hasCareersPage: Boolean(lead.signals?.hasCareersPage),
      hiringHr: Boolean(lead.signals?.hiringHr),
      shiftIndustry: Boolean(lead.signals?.shiftIndustry),
      sizeHint: lead.signals?.sizeHint ?? 'unknown',
    },
    stage: lead.stage ?? 'new',
    priorityCountries: config.priorityCountries ?? [],
    // A weight or tier change must rescore even when the lead itself is untouched.
    weights: config.weights ?? {},
    tiers: config.tiers ?? {},
  };
}

/** Short hash of the inputs, so an unchanged lead is never scored twice. */
export function scoringFingerprint(lead, config = scoringConfig) {
  const hash = createHash('sha1').update(JSON.stringify(scoringInputs(lead, config))).digest('hex');
  return hash.slice(0, 16);
}

/** Stored in `Lead.scoringVersion`: config version plus the input fingerprint. */
export function scoringVersionFor(lead, config = scoringConfig) {
  return `${config.version}#${scoringFingerprint(lead, config)}`;
}

/**
 * Score one lead. Excluded leads are returned with `excluded: true` and must not be saved.
 *
 * @param {object} lead
 * @param {object} config `config/scoring.json` plus `priorityCountries`
 * @returns {{ score: number, tier: string, scoreReasons: string[], excluded: boolean }}
 */
export function scoreLead(lead, config = scoringConfig) {
  if (isExcluded(lead)) {
    return {
      score: 0,
      tier: 'C',
      scoreReasons: ['Excluded: opted out or already closed, so this lead is not scored.'],
      excluded: true,
    };
  }

  const weights = config.weights ?? {};
  const reasons = [];
  let total = 0;

  const add = (weight, text) => {
    if (!weight) return;
    total += weight;
    reasons.push(`${text} (${weight > 0 ? '+' : ''}${weight})`);
  };

  if (lead.signals?.shiftIndustry) add(weights.shiftIndustry, 'Shift or field-staff industry');
  if ((lead.signals?.branches ?? 0) >= (config.branchesMinimum ?? 2)) {
    add(weights.branches, `Has ${lead.signals.branches} branches`);
  }
  if (lead.signals?.hasCareersPage) add(weights.careersPage, 'Careers page present');
  if (lead.signals?.hiringHr) add(weights.hiringHr, 'Hiring HR, admin or timekeeper roles');
  if (HIGH_VALUE_SIZES.has(lead.signals?.sizeHint)) {
    add(weights.sizeHint, `${lead.signals.sizeHint} business size`);
  }

  const email = usableEmail(lead);
  if (email?.verified === 'valid') add(weights.usableEmailValid, 'Verified email address');
  else if (email?.verified === 'unknown' && email?.mxOk === true) {
    add(weights.usableEmailUnknown, 'Email domain accepts mail');
  }

  if (isWhatsAppCapable(lead)) add(weights.whatsappCapable, 'WhatsApp-capable mobile number');
  if ((config.priorityCountries ?? []).includes(lead.country)) {
    add(weights.priorityCountry, `${lead.country} is a priority country`);
  }
  if (!lead.website && !lead.domain && !email) {
    add(weights.noWebsiteNoEmail, 'No website and no usable email');
  }

  const score = Math.max(0, Math.min(100, total));
  return {
    score,
    tier: tierFor(score, config),
    scoreReasons: reasons.length ? reasons : ['No scoring signal matched this lead'],
    excluded: false,
  };
}
