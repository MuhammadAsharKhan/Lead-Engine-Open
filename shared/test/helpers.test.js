import { describe, expect, it } from 'vitest';
import {
  effectiveCap,
  isUsableEmail,
  isWhatsAppCapable,
  normalizePhone,
  toBusinessDomain,
  usableEmail,
  zonedDayRange,
  zonedParts,
} from '../src/helpers.js';
import { STAGE_RANK, TERMINAL_STAGES } from '../src/constants.js';

const lead = (overrides = {}) => ({
  name: 'Acme',
  emails: [],
  phones: [],
  ...overrides,
});

describe('isWhatsAppCapable', () => {
  it('is true only for a mobile number', () => {
    expect(isWhatsAppCapable(lead({ phones: [{ e164: '+971501234567', type: 'mobile' }] }))).toBe(true);
    expect(isWhatsAppCapable(lead({ phones: [{ e164: '+97143123456', type: 'landline' }] }))).toBe(false);
    expect(isWhatsAppCapable(lead({ phones: [{ e164: '+97143123456', type: 'unknown' }] }))).toBe(false);
    expect(isWhatsAppCapable(lead())).toBe(false);
  });
});

describe('usableEmail', () => {
  it('accepts valid and unknown addresses and rejects bad ones', () => {
    expect(isUsableEmail({ address: 'a@b.com', verified: 'valid', mxOk: null })).toBe(true);
    expect(isUsableEmail({ address: 'a@b.com', verified: 'unknown', mxOk: true })).toBe(true);
    expect(isUsableEmail({ address: 'a@b.com', verified: 'invalid', mxOk: true })).toBe(false);
    expect(isUsableEmail({ address: 'a@b.com', verified: 'risky', mxOk: true })).toBe(false);
    expect(isUsableEmail({ address: 'a@b.com', verified: 'unknown', mxOk: false })).toBe(false);
    expect(isUsableEmail({ verified: 'unknown', mxOk: true })).toBe(false);
  });

  it('returns the first usable address of a lead', () => {
    const found = usableEmail(
      lead({
        emails: [
          { address: 'bad@x.com', verified: 'invalid', mxOk: true },
          { address: 'good@x.com', verified: 'unknown', mxOk: null },
        ],
      }),
    );
    expect(found.address).toBe('good@x.com');
  });
});

describe('toBusinessDomain', () => {
  it('strips the protocol, www and any path', () => {
    expect(toBusinessDomain('https://www.Acme-Construction.com/about?x=1')).toBe('acme-construction.com');
    expect(toBusinessDomain('acme.ae')).toBe('acme.ae');
  });

  it('returns null for blocked hosts, other schemes and non-domains', () => {
    expect(toBusinessDomain('https://www.facebook.com/acme')).toBeNull();
    expect(toBusinessDomain('https://maps.app.goo.gl/abc123')).toBeNull();
    expect(toBusinessDomain('instagram.com/acme')).toBeNull();
    expect(toBusinessDomain('https://wa.me/971501234567')).toBeNull();
    expect(toBusinessDomain('https://acme.wixsite.com/home')).toBeNull();
    expect(toBusinessDomain('mailto:info@acme.com')).toBeNull();
    expect(toBusinessDomain('localhost')).toBeNull();
    expect(toBusinessDomain('')).toBeNull();
    expect(toBusinessDomain(null)).toBeNull();
  });
});

describe('normalizePhone', () => {
  it('returns E.164 and a phone type', () => {
    expect(normalizePhone('0501234567', 'AE')).toEqual({ e164: '+971501234567', type: 'mobile' });
    expect(normalizePhone('+971 50 123 4567', 'AE')).toEqual({ e164: '+971501234567', type: 'mobile' });
    expect(normalizePhone('+966501234567', 'SA')).toEqual({ e164: '+966501234567', type: 'mobile' });
    expect(normalizePhone('+97143123456', 'AE')).toEqual({ e164: '+97143123456', type: 'landline' });
  });

  it('returns null for an invalid number', () => {
    expect(normalizePhone('12345', 'AE')).toBeNull();
    expect(normalizePhone('', 'AE')).toBeNull();
  });
});

describe('effectiveCap', () => {
  const rampSettings = {
    dailyCaps: { email: 40 },
    defaultTz: 'Asia/Dubai',
    rampPlan: {
      email: {
        startDate: new Date('2026-11-01T00:00:00Z'),
        steps: [
          { days: 0, cap: 10 },
          { days: 7, cap: 20 },
          { days: 14, cap: 40 },
        ],
      },
    },
  };

  it('takes the current ramp step when it is lower than the cap', () => {
    expect(effectiveCap('email', rampSettings, new Date('2026-11-03T10:00:00Z'))).toBe(10);
    expect(effectiveCap('email', rampSettings, new Date('2026-11-09T10:00:00Z'))).toBe(20);
    expect(effectiveCap('email', rampSettings, new Date('2026-11-15T12:00:00Z'))).toBe(40);
  });

  it('changes the step at local midnight in defaultTz, not UTC', () => {
    // 2026-11-07 23:59 in Dubai is still day 6.
    expect(effectiveCap('email', rampSettings, new Date('2026-11-07T19:59:00Z'))).toBe(10);
    // 2026-11-08 00:01 in Dubai is day 7.
    expect(effectiveCap('email', rampSettings, new Date('2026-11-07T20:01:00Z'))).toBe(20);
  });

  it('is zero when the daily cap is zero, even with a ramp plan', () => {
    const disabled = { ...rampSettings, dailyCaps: { email: 0 } };
    expect(effectiveCap('email', disabled, new Date('2026-11-03T10:00:00Z'))).toBe(0);
  });

  it('falls back to the cap when there is no ramp plan', () => {
    expect(effectiveCap('email', { dailyCaps: { email: 7 } })).toBe(7);
    expect(effectiveCap('whatsapp', { dailyCaps: { whatsapp: 0 } })).toBe(0);
  });
});

describe('time zone helpers', () => {
  it('reads the local calendar parts', () => {
    const parts = zonedParts(new Date('2026-11-15T06:30:00Z'), 'Asia/Dubai');
    expect(parts.hour).toBe(10);
    expect(parts.minute).toBe(30);
    expect(parts.day).toBe(15);
    expect(parts.weekday).toBe(0); // Sunday
  });

  it('returns the local day range', () => {
    const { start, end } = zonedDayRange(new Date('2026-11-08T05:00:00Z'), 'Asia/Dubai');
    expect(start.toISOString()).toBe('2026-11-07T20:00:00.000Z');
    expect(end.toISOString()).toBe('2026-11-08T20:00:00.000Z');
  });
});

describe('stage vocabulary', () => {
  it('ranks the forward stages and lists the terminal ones', () => {
    expect(STAGE_RANK.new).toBeLessThan(STAGE_RANK.contacted);
    expect(STAGE_RANK.contacted).toBeLessThan(STAGE_RANK.replied);
    expect(STAGE_RANK.won).toBe(6);
    expect(STAGE_RANK.lost).toBeUndefined();
    expect(TERMINAL_STAGES).toEqual(['lost', 'nurture', 'do_not_contact']);
  });
});
