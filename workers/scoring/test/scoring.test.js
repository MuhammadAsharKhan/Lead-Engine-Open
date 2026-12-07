import { describe, expect, it } from 'vitest';
import {
  isExcluded,
  scoreLead,
  scoringConfig,
  scoringVersionFor,
  tierFor,
} from '../src/score.js';

const base = {
  name: 'Al Noor Construction',
  industry: 'construction',
  country: 'AE',
  city: 'Dubai',
  website: 'https://alnoor.test',
  domain: 'alnoor.test',
  emails: [{ address: 'hr@alnoor.test', verified: 'valid', mxOk: true }],
  phones: [{ e164: '+971501234567', type: 'mobile' }],
  signals: { branches: 0, hasCareersPage: false, hiringHr: false, shiftIndustry: false, sizeHint: 'small' },
  stage: 'new',
  optedOut: false,
};

const config = { ...scoringConfig, priorityCountries: ['AE', 'SA'] };

function lead(overrides = {}) {
  return { ...base, ...overrides };
}

describe('scoreLead rules', () => {
  it('adds each weight with a readable reason', () => {
    const scored = scoreLead(
      lead({
        signals: { branches: 3, hasCareersPage: true, hiringHr: true, shiftIndustry: true, sizeHint: 'large' },
      }),
      config,
    );

    expect(scored.score).toBe(100);
    expect(scored.tier).toBe('A');
    expect(scored.scoreReasons).toEqual([
      'Shift or field-staff industry (+25)',
      'Has 3 branches (+15)',
      'Careers page present (+10)',
      'Hiring HR, admin or timekeeper roles (+20)',
      'large business size (+10)',
      'Verified email address (+10)',
      'WhatsApp-capable mobile number (+10)',
      'AE is a priority country (+5)',
    ]);
  });

  it('counts two branches but not one', () => {
    const one = scoreLead(lead({ signals: { ...base.signals, branches: 1 } }), config);
    const two = scoreLead(lead({ signals: { ...base.signals, branches: 2 } }), config);
    expect(one.scoreReasons.join(' ')).not.toContain('branches');
    expect(two.scoreReasons.join(' ')).toContain('Has 2 branches (+15)');
  });

  it('gives five points for an unknown address whose domain accepts mail', () => {
    const unknown = lead({ emails: [{ address: 'info@alnoor.test', verified: 'unknown', mxOk: true }] });
    expect(scoreLead(unknown, config).scoreReasons.join(' ')).toContain('Email domain accepts mail (+5)');

    const noMx = lead({ emails: [{ address: 'info@alnoor.test', verified: 'unknown', mxOk: false }] });
    expect(scoreLead(noMx, config).scoreReasons.join(' ')).not.toContain('accepts mail');
  });

  it('gives no email points for an invalid address', () => {
    const invalid = lead({ emails: [{ address: 'info@alnoor.test', verified: 'invalid', mxOk: true }] });
    expect(scoreLead(invalid, config).scoreReasons.join(' ')).not.toContain('email');
  });

  it('only rewards a mobile number for WhatsApp', () => {
    const landline = lead({ phones: [{ e164: '+97143123456', type: 'landline' }] });
    expect(scoreLead(landline, config).scoreReasons.join(' ')).not.toContain('WhatsApp');
  });

  it('rewards a priority country and ignores others', () => {
    expect(scoreLead(lead(), config).scoreReasons.join(' ')).toContain('priority country');
    const bahrain = lead({ country: 'BH' });
    expect(scoreLead(bahrain, config).scoreReasons.join(' ')).not.toContain('priority country');
  });

  it('penalises a lead with no website and no usable email', () => {
    const bare = lead({ website: undefined, domain: undefined, emails: [] });
    const scored = scoreLead(bare, config);
    expect(scored.scoreReasons.join(' ')).toContain('No website and no usable email (-30)');
    expect(scored.score).toBe(0);
  });

  it('never scores below 0 or above 100', () => {
    const bare = lead({ website: undefined, domain: undefined, emails: [], phones: [] });
    expect(scoreLead(bare, config).score).toBe(0);

    const strong = lead({
      signals: { branches: 9, hasCareersPage: true, hiringHr: true, shiftIndustry: true, sizeHint: 'large' },
    });
    expect(scoreLead(strong, config).score).toBe(100);
  });
});

describe('tiers', () => {
  it('uses 70 and 40 as the boundaries', () => {
    expect(tierFor(100)).toBe('A');
    expect(tierFor(70)).toBe('A');
    expect(tierFor(69)).toBe('B');
    expect(tierFor(40)).toBe('B');
    expect(tierFor(39)).toBe('C');
    expect(tierFor(0)).toBe('C');
  });

  it('reports the tier that matches the score', () => {
    const b = scoreLead(lead({ signals: { ...base.signals, shiftIndustry: true } }), config);
    expect(b.score).toBe(50);
    expect(b.tier).toBe('B');
  });
});

describe('exclusions', () => {
  it('skips opted-out and closed leads', () => {
    for (const stage of ['won', 'lost', 'do_not_contact']) {
      expect(isExcluded(lead({ stage }))).toBe(true);
      expect(scoreLead(lead({ stage }), config)).toMatchObject({ excluded: true, score: 0, tier: 'C' });
    }
    expect(isExcluded(lead({ optedOut: true }))).toBe(true);
  });

  it('scores an ordinary lead', () => {
    expect(isExcluded(lead())).toBe(false);
    expect(scoreLead(lead(), config).excluded).toBe(false);
  });
});

describe('idempotence', () => {
  it('gives an unchanged lead the same scoring version', () => {
    expect(scoringVersionFor(lead(), config)).toBe(scoringVersionFor(lead(), config));
  });

  it('changes the version when an input changes', () => {
    const before = scoringVersionFor(lead(), config);
    expect(scoringVersionFor(lead({ city: 'Sharjah' }), config)).toBe(before);
    expect(scoringVersionFor(lead({ signals: { ...base.signals, hiringHr: true } }), config)).not.toBe(before);
  });

  it('changes the version when the config version or a weight changes', () => {
    const before = scoringVersionFor(lead(), config);
    expect(scoringVersionFor(lead(), { ...config, version: 2 })).not.toBe(before);
    expect(
      scoringVersionFor(lead(), { ...config, weights: { ...config.weights, hiringHr: 30 } }),
    ).not.toBe(before);
  });
});

describe('weights are configurable', () => {
  it('changes the ranking when a weight changes', () => {
    const shift = lead({ name: 'Shift', signals: { ...base.signals, shiftIndustry: true } });
    const hiring = lead({ name: 'Hiring', signals: { ...base.signals, hiringHr: true } });

    const baseline = [shift, hiring].map((item) => ({ name: item.name, ...scoreLead(item, config) }));
    expect(baseline.sort((a, b) => b.score - a.score)[0].name).toBe('Shift');

    const reweighted = {
      ...config,
      weights: { ...config.weights, shiftIndustry: 5, hiringHr: 40 },
    };
    const changed = [shift, hiring].map((item) => ({ name: item.name, ...scoreLead(item, reweighted) }));
    expect(changed.sort((a, b) => b.score - a.score)[0].name).toBe('Hiring');
  });
});
