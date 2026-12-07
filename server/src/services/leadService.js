import { Lead, OptOut, requireWorkspaceId, toBusinessDomain } from '@lead-engine/shared';
import { httpError } from '../http.js';

/**
 * Canonicalizes a lead payload: emails are lowercased, a website only becomes `domain`
 * when it is a real business site, and `domain` is never stored as null or an empty string.
 */
export function normalizeLeadInput(input) {
  const data = { ...input };
  delete data.domain;

  const website = data.website?.trim();
  if (website) {
    data.website = website;
    const domain = toBusinessDomain(website);
    if (domain) data.domain = domain;
    else delete data.domain;
  }

  if (Array.isArray(data.emails)) {
    data.emails = data.emails.map((email) => ({
      ...email,
      address: email.address.trim().toLowerCase(),
    }));
  }

  return data;
}

/** `facebook` or `instagram` when the URL is one of those, otherwise null. */
export function socialPlatformFor(website) {
  if (/facebook\.com/i.test(website ?? '')) return 'facebook';
  if (/instagram\.com/i.test(website ?? '')) return 'instagram';
  return null;
}

/** Adds the `facebook`/`instagram` field when a blocked host was given as the website. */
export function applySocialFallback(data) {
  const website = data.website?.trim();
  if (!website || data.domain) return data;
  const platform = socialPlatformFor(website);
  if (platform) data.social = { ...(data.social ?? {}), [platform]: website };
  return data;
}

/** The opt-out row of this workspace matching any email, phone or domain, or null. */
export async function findOptOut(workspaceId, data) {
  const tenant = requireWorkspaceId(workspaceId);
  const checks = [];
  for (const email of data.emails ?? []) {
    if (email?.address) checks.push({ type: 'email', value: email.address.toLowerCase() });
  }
  for (const phone of data.phones ?? []) {
    if (phone?.e164) checks.push({ type: 'phone', value: phone.e164.toLowerCase() });
  }
  if (data.domain) checks.push({ type: 'domain', value: data.domain.toLowerCase() });
  if (!checks.length) return null;
  return OptOut.findOne({ workspaceId: tenant, $or: checks });
}

/** Throws 409 when an email, phone or domain of the payload is on the opt-out list. */
export async function assertNotOptedOut(workspaceId, data) {
  const hit = await findOptOut(workspaceId, data);
  if (hit) throw httpError(409, `Lead is opted out (${hit.type}: ${hit.value})`);
}

/** Finds an existing lead of this workspace by domain, then by phone. */
export async function findDuplicate(workspaceId, data) {
  const tenant = requireWorkspaceId(workspaceId);
  if (data.domain) {
    const byDomain = await Lead.findOne({ workspaceId: tenant, domain: data.domain });
    if (byDomain) return byDomain;
  }
  const phones = (data.phones ?? []).map((phone) => phone?.e164).filter(Boolean);
  if (phones.length) {
    const byPhone = await Lead.findOne({ workspaceId: tenant, 'phones.e164': { $in: phones } });
    if (byPhone) return byPhone;
  }
  return null;
}

/** Creates a lead of this workspace after the opt-out and duplicate rules. */
export async function createLead(workspaceId, input) {
  const tenant = requireWorkspaceId(workspaceId);
  const data = applySocialFallback(normalizeLeadInput(input));
  await assertNotOptedOut(tenant, data);

  const duplicate = await findDuplicate(tenant, data);
  if (duplicate) throw httpError(409, `Duplicate lead: ${duplicate.name}`);

  return Lead.create({ ...data, workspaceId: tenant });
}
