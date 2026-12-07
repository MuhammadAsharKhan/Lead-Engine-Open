import { Lead, requireWorkspaceId } from '@lead-engine/shared';

/** Fuzzy name-match threshold for `name + city` deduplication. */
export const FUZZY_THRESHOLD = 0.86;

function bigrams(value) {
  const text = ` ${String(value ?? '')
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^a-z0-9\u0600-\u06ff ]+/g, ' ')
    .replace(/\s+/g, ' ')} `;
  const grams = new Map();
  for (let index = 0; index < text.length - 1; index += 1) {
    const gram = text.slice(index, index + 2);
    grams.set(gram, (grams.get(gram) ?? 0) + 1);
  }
  return grams;
}

/** Sørensen–Dice similarity of two names, 0 to 1. */
export function nameSimilarity(left, right) {
  if (!left || !right) return 0;
  const a = bigrams(left);
  const b = bigrams(right);
  let shared = 0;
  let total = 0;
  for (const [gram, count] of a) {
    total += count;
    shared += Math.min(count, b.get(gram) ?? 0);
  }
  for (const count of b.values()) total += count;
  return total === 0 ? 0 : (2 * shared) / total;
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The existing lead this payload duplicates: same domain, then same phone,
 * then a close name in the same city (DOC-1 section 3 step 4).
 */
export async function findDuplicate(data, { threshold = FUZZY_THRESHOLD, excludeId = null, workspaceId } = {}) {
  const tenant = requireWorkspaceId(workspaceId ?? data.workspaceId);
  const notSelf = { workspaceId: tenant, ...(excludeId ? { _id: { $ne: excludeId } } : {}) };

  if (data.domain) {
    const byDomain = await Lead.findOne({ ...notSelf, domain: data.domain });
    if (byDomain) return byDomain;
  }

  const phones = (data.phones ?? []).map((phone) => phone?.e164).filter(Boolean);
  if (phones.length) {
    const byPhone = await Lead.findOne({ ...notSelf, 'phones.e164': { $in: phones } });
    if (byPhone) return byPhone;
  }

  if (data.name && data.city) {
    const candidates = await Lead.find({ ...notSelf, city: new RegExp(`^${escapeRegex(data.city)}$`, 'i') });
    for (const candidate of candidates) {
      if (data.country && candidate.country && data.country !== candidate.country) continue;
      // Two different websites are two different businesses, however similar the names.
      if (data.domain && candidate.domain && data.domain !== candidate.domain) continue;
      if (nameSimilarity(candidate.name, data.name) >= threshold) return candidate;
    }
  }

  return null;
}

/** A plain object for a mongoose subdocument or a plain object. */
function plain(value) {
  return typeof value?.toObject === 'function' ? value.toObject() : { ...value };
}

function mergePhones(existing, incoming) {
  const phones = (existing ?? []).map((phone) => plain(phone));
  for (const phone of incoming ?? []) {
    const hit = phones.find((entry) => entry.e164 === phone.e164);
    if (!hit) phones.push({ ...phone });
    else if (hit.type !== 'mobile' && phone.type === 'mobile') hit.type = 'mobile';
  }
  return phones;
}

function mergeEmails(existing, incoming) {
  const emails = (existing ?? []).map((email) => plain(email));
  for (const email of incoming ?? []) {
    const hit = emails.find((entry) => entry.address === email.address);
    if (!hit) emails.push({ ...email });
    else if (!hit.sourceUrl && email.sourceUrl) hit.sourceUrl = email.sourceUrl;
  }
  return emails;
}

function earlier(left, right) {
  if (!left) return right;
  if (!right) return left;
  return right < left ? right : left;
}

/** The `$set` document that folds `incoming` into `existing`. */
export function mergeLeadData(existingDocument, incoming) {
  const existing = plain(existingDocument);
  const set = {
    phones: mergePhones(existing.phones, incoming.phones),
    emails: mergeEmails(existing.emails, incoming.emails),
    social: { ...(incoming.social ?? {}), ...(existing.social ?? {}) },
  };

  if (!existing.domain && incoming.domain) {
    set.domain = incoming.domain;
    set.website = incoming.website;
    if (existing.enrichStatus !== 'done') set.enrichStatus = 'pending';
  } else if (!existing.website && incoming.website) {
    set.website = incoming.website;
  }
  if (!existing.tz && incoming.tz) set.tz = incoming.tz;
  if (!existing.address && incoming.address) set.address = incoming.address;
  if (!existing.industry && incoming.industry) set.industry = incoming.industry;

  // The earliest source wins; a missing job id is filled in without changing the date.
  const existingAt = existing.source?.fetchedAt ?? existing.createdAt;
  const incomingAt = incoming.source?.fetchedAt ?? incoming.createdAt;
  if (!existing.source?.type) {
    set.source = incoming.source;
  } else if (incomingAt && existingAt && new Date(incomingAt) < new Date(existingAt)) {
    set.source = incoming.source;
    if (!set.enrichStatus && incoming.enrichStatus === 'done') set.enrichStatus = 'done';
  } else if (!existing.source.jobId && incoming.source?.jobId) {
    set['source.jobId'] = incoming.source.jobId;
  }

  return set;
}

/** Merges a duplicate into the lead that was saved first, inside one workspace. */
export async function mergeLead(existing, incoming, workspaceId) {
  const tenant = requireWorkspaceId(workspaceId ?? existing.workspaceId);
  const set = mergeLeadData(existing, incoming);
  return Lead.findOneAndUpdate({ _id: existing._id, workspaceId: tenant }, { $set: set }, { new: true });
}
