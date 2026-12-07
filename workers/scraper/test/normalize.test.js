import { describe, expect, it } from 'vitest';
import {
  classifyEmail,
  cleanName,
  normalizeBusiness,
  normalizeWebsite,
  socialFromUrl,
} from '../src/normalize/index.js';

const settings = {
  countryConfig: [{ country: 'AE', tz: 'Asia/Dubai', workingDays: [1, 2, 3, 4, 5] }],
};

describe('cleanName', () => {
  it('trims, collapses spaces and normalizes to NFC', () => {
    expect(cleanName('  Cafe\u0301   Al   Noor ')).toBe('Café Al Noor');
    expect(cleanName(null)).toBe('');
  });
});

describe('classifyEmail', () => {
  it('separates company mailboxes from people', () => {
    expect(classifyEmail('info@al-noor.example')).toBe('generic');
    expect(classifyEmail('hr@al-noor.example')).toBe('generic');
    expect(classifyEmail('sales.dubai@al-noor.example')).toBe('generic');
    expect(classifyEmail('sara.ahmed@al-noor.example')).toBe('personal');
    expect(classifyEmail('sara_ahmed@al-noor.example')).toBe('personal');
    expect(classifyEmail('reception123@al-noor.example')).toBe('unknown');
  });
});

describe('normalizeWebsite', () => {
  it('adds a scheme and keeps real pages', () => {
    expect(normalizeWebsite('al-noor.example')).toBe('https://al-noor.example');
    expect(normalizeWebsite('  https://al-noor.example/about/ ')).toBe('https://al-noor.example/about');
  });

  it('rejects non-web schemes and unusable values', () => {
    expect(normalizeWebsite('mailto:info@al-noor.example')).toBeNull();
    expect(normalizeWebsite('javascript:alert(1)')).toBeNull();
    expect(normalizeWebsite('')).toBeNull();
  });
});

describe('socialFromUrl', () => {
  it('maps social hosts to their field', () => {
    expect(socialFromUrl('https://www.facebook.com/alnoor')).toEqual({
      facebook: 'https://www.facebook.com/alnoor',
    });
    expect(socialFromUrl('https://instagram.com/alnoor')).toEqual({
      instagram: 'https://instagram.com/alnoor',
    });
    expect(socialFromUrl('https://www.linkedin.com/company/alnoor')).toEqual({
      linkedin: 'https://www.linkedin.com/company/alnoor',
    });
    expect(socialFromUrl('https://al-noor.example')).toBeNull();
  });
});

describe('normalizeBusiness', () => {
  it('builds a full lead payload with a domain, time zone and typed phone', () => {
    const data = normalizeBusiness(
      {
        name: '  Al  Noor Clinic ',
        phone: '+971 50 123 4567',
        email: 'HR@Al-Noor.Example',
        website: 'al-noor.example',
        city: 'Dubai',
        country: 'ae',
        address: '12 Al Wasl Road',
      },
      { job: { industry: 'clinics' }, settings, sourceType: 'csv' },
    );

    expect(data.name).toBe('Al Noor Clinic');
    expect(data.country).toBe('AE');
    expect(data.industry).toBe('clinics');
    expect(data.tz).toBe('Asia/Dubai');
    expect(data.website).toBe('https://al-noor.example');
    expect(data.domain).toBe('al-noor.example');
    expect(data.phones).toEqual([{ e164: '+971501234567', type: 'mobile', source: 'csv' }]);
    expect(data.emails).toEqual([
      { address: 'hr@al-noor.example', type: 'generic', mxOk: null, verified: 'unknown', sourceUrl: undefined },
    ]);
    expect(data.enrichStatus).toBe('pending');
    expect(data.source.type).toBe('csv');
  });

  it('sends a Facebook website to social and leaves domain out entirely', () => {
    const data = normalizeBusiness(
      { name: 'Falcon Barber', website: 'https://www.facebook.com/falconbarber', city: 'Dubai', country: 'AE' },
      { job: {}, settings, sourceType: 'csv' },
    );

    expect(data.domain).toBeUndefined();
    expect('domain' in data).toBe(false);
    expect(data.social).toEqual({ facebook: 'https://www.facebook.com/falconbarber' });
    expect(data.enrichStatus).toBe('skipped');
  });

  it('types a landline and drops an invalid number', () => {
    const landline = normalizeBusiness(
      { name: 'Landline Co', phone: '+971 4 555 0100', city: 'Dubai', country: 'AE' },
      { job: {}, settings },
    );
    expect(landline.phones[0]).toMatchObject({ e164: '+97145550100', type: 'landline' });

    const invalid = normalizeBusiness(
      { name: 'No Phone Co', phone: '12345', city: 'Dubai', country: 'AE' },
      { job: {}, settings },
    );
    expect(invalid.phones).toEqual([]);
  });

  it('returns null without a name', () => {
    expect(normalizeBusiness({ phone: '+971 50 123 4567' }, { job: {}, settings })).toBeNull();
  });
});
