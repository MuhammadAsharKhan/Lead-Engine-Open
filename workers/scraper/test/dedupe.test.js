import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Lead } from '@lead-engine/shared';
import { findDuplicate, mergeLead, mergeLeadData, nameSimilarity } from '../src/dedupe/index.js';
import { dedupeDatabase } from '../src/jobs/index.js';
import { clearDb, startMongo, stopMongo, testWorkspaceId } from './mongo.js';

beforeAll(startMongo);
afterEach(clearDb);
afterAll(stopMongo);

describe('nameSimilarity', () => {
  it('is 1 for the same name and low for different businesses', () => {
    expect(nameSimilarity('Al Noor Clinic', 'Al Noor Clinic')).toBe(1);
    expect(nameSimilarity('Al Noor Clinic', 'Desert Rose Logistics')).toBeLessThan(0.4);
    expect(nameSimilarity('Al Noor Clinic', 'Al Noor Clinics')).toBeGreaterThan(0.9);
    expect(nameSimilarity('', 'Al Noor')).toBe(0);
  });
});

describe('findDuplicate', () => {
  const workspaceId = testWorkspaceId();

  it('matches on domain first and never returns the lead itself', async () => {
    const existing = await Lead.create({
      workspaceId: testWorkspaceId(),
      name: 'Al Noor Clinic',
      city: 'Dubai',
      country: 'AE',
      domain: 'al-noor.example',
      website: 'https://al-noor.example',
    });

    const hit = await findDuplicate(
      { name: 'Something Else', city: 'Dubai', domain: 'al-noor.example' },
      { workspaceId },
    );
    expect(String(hit._id)).toBe(String(existing._id));

    const self = await findDuplicate({ domain: 'al-noor.example' }, { excludeId: existing._id, workspaceId });
    expect(self).toBeNull();
  });

  it('matches on a shared phone', async () => {
    const existing = await Lead.create({
      workspaceId: testWorkspaceId(),
      name: 'Falcon Optics',
      city: 'Sharjah',
      phones: [{ e164: '+971509998888', type: 'mobile' }],
    });
    const hit = await findDuplicate(
      { name: 'Falcon Optical', city: 'Sharjah', phones: [{ e164: '+971509998888' }] },
      { workspaceId },
    );
    expect(String(hit._id)).toBe(String(existing._id));
  });

  it('matches a close name in the same city, but not across cities', async () => {
    const existing =     await Lead.create({ workspaceId: testWorkspaceId(), name: 'Gulf Star Logistics', city: 'Dubai', country: 'AE' });

    const sameCity = await findDuplicate(
      { name: 'Gulf Star Logistics Co', city: 'Dubai', country: 'AE' },
      { workspaceId },
    );
    expect(String(sameCity._id)).toBe(String(existing._id));

    const otherCity = await findDuplicate(
      { name: 'Gulf Star Logistics Co', city: 'Riyadh', country: 'SA' },
      { workspaceId },
    );
    expect(otherCity).toBeNull();
  });

  it('keeps a different name in the same city apart', async () => {
    await Lead.create({ workspaceId: testWorkspaceId(), name: 'Al Noor Clinic', city: 'Dubai', country: 'AE' });
    expect(
      await findDuplicate({ name: 'Desert Rose Clinic', city: 'Dubai', country: 'AE' }, { workspaceId }),
    ).toBeNull();
  });

  it('never merges two different websites on a similar name', async () => {
    await Lead.create({
      workspaceId: testWorkspaceId(),
      name: 'Al Noor Clinic',
      city: 'Dubai',
      country: 'AE',
      domain: 'al-noor.example',
    });
    const hit = await findDuplicate(
      {
        name: 'Al Noor Clinics',
        city: 'Dubai',
        country: 'AE',
        domain: 'al-noor-clinics.example',
      },
      { workspaceId },
    );
    expect(hit).toBeNull();
  });
});

describe('mergeLead', () => {
  it('unions contacts, keeps the earliest source and upgrades a phone to mobile', async () => {
    const existing = await Lead.create({
      workspaceId: testWorkspaceId(),
      name: 'Al Noor Clinic',
      city: 'Dubai',
      country: 'AE',
      phones: [{ e164: '+971501112222', type: 'unknown', source: 'csv' }],
      emails: [{ address: 'info@al-noor.example', type: 'generic', verified: 'unknown' }],
      source: { type: 'csv', fetchedAt: new Date('2026-01-01T00:00:00Z'), jobId: null },
      enrichStatus: 'skipped',
    });

    const incoming = {
      name: 'Al Noor Clinic',
      city: 'Dubai',
      domain: 'al-noor.example',
      website: 'https://al-noor.example',
      phones: [
        { e164: '+971501112222', type: 'mobile' },
        { e164: '+97145550100', type: 'landline' },
      ],
      emails: [{ address: 'sara.ahmed@al-noor.example', type: 'personal', verified: 'unknown' }],
      social: { instagram: 'https://instagram.com/alnoor' },
      source: { type: 'apify', fetchedAt: new Date('2026-02-01T00:00:00Z') },
      enrichStatus: 'pending',
    };

    const merged = await mergeLead(existing, incoming, testWorkspaceId());
    expect(merged.phones).toHaveLength(2);
    expect(merged.phones.find((phone) => phone.e164 === '+971501112222').type).toBe('mobile');
    expect(merged.emails.map((email) => email.address)).toEqual([
      'info@al-noor.example',
      'sara.ahmed@al-noor.example',
    ]);
    expect(merged.social.instagram).toBe('https://instagram.com/alnoor');
    expect(merged.domain).toBe('al-noor.example');
    expect(merged.source.type).toBe('csv');
    expect(merged.enrichStatus).toBe('pending');
  });

  it('keeps arrays stable when called with the same data twice', () => {
    const existing = { phones: [{ e164: '+971501112222', type: 'mobile' }], emails: [] };
    const set = mergeLeadData(existing, { phones: [{ e164: '+971501112222', type: 'mobile' }] });
    expect(set.phones).toHaveLength(1);
  });
});

describe('dedupeDatabase', () => {
  it('merges leads that share a phone and keeps one record', async () => {
    await Lead.create({
      workspaceId: testWorkspaceId(),
      name: 'Pioneer Restaurants',
      city: 'Dubai',
      phones: [{ e164: '+971507778888', type: 'mobile' }],
      emails: [{ address: 'info@pioneer.example', type: 'generic' }],
    });
    await Lead.create({
      workspaceId: testWorkspaceId(),
      name: 'Pioneer Restaurant',
      city: 'Dubai',
      phones: [
        { e164: '+971507778888', type: 'mobile' },
        { e164: '+97145550111', type: 'landline' },
      ],
    });

    const result = await dedupeDatabase({ workspaceId: testWorkspaceId() });
    expect(result).toMatchObject({ scanned: 2, kept: 1, merged: 1 });
    expect(await Lead.countDocuments()).toBe(1);
    const kept = await Lead.findOne({});
    expect(kept.phones).toHaveLength(2);
  });
});
