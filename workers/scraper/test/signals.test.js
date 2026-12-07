import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractPage } from '../src/enrich/extract.js';
import { countBranches, countEmployees, detectSignals, sizeHintFor } from '../src/enrich/signals.js';

function fixturePage(name, url) {
  const page = extractPage(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'), { url, country: 'AE' });
  return page;
}

describe('countBranches', () => {
  it('takes the largest stated count and ignores prose without a number', () => {
    expect(countBranches('We have 12 branches and 5 offices.')).toBe(12);
    expect(countBranches('Branches across the Gulf')).toBe(0);
    expect(countBranches('1,200 branches')).toBe(0);
  });
});

describe('countEmployees', () => {
  it('reads team sizes', () => {
    expect(countEmployees('We employ 200 employees and 15% work nights.')).toBe(200);
    expect(countEmployees('A small team')).toBe(0);
  });
});

describe('sizeHintFor', () => {
  it('uses team size first, then branches', () => {
    expect(sizeHintFor({ employees: 350, branches: 1 })).toBe('large');
    expect(sizeHintFor({ employees: 60 })).toBe('medium');
    expect(sizeHintFor({ employees: 8 })).toBe('small');
    expect(sizeHintFor({ branches: 8 })).toBe('large');
    expect(sizeHintFor({ branches: 3 })).toBe('medium');
    expect(sizeHintFor({ branches: 1 })).toBe('small');
    expect(sizeHintFor({})).toBe('unknown');
  });
});

describe('detectSignals', () => {
  it('spots shifts, hiring, careers and branch count on the good page', () => {
    const page = fixturePage('good.html', 'https://al-noor.example');
    const signals = detectSignals({ pages: [{ url: 'https://al-noor.example/careers/' }], text: page.text });
    expect(signals).toMatchObject({
      branches: 12,
      hasCareersPage: true,
      hiringHr: true,
      shiftIndustry: true,
      sizeHint: 'large',
    });
  });

  it('sees many branches', () => {
    const page = fixturePage('many-branches.html', 'https://gulf-star.example');
    const signals = detectSignals({ pages: [{ url: 'https://gulf-star.example/locations/' }], text: page.text });
    expect(signals.branches).toBe(24);
    expect(signals.sizeHint).toBe('large');
    expect(signals.hasCareersPage).toBe(false);
  });

  it('reads a large team from a careers page', () => {
    const page = fixturePage('careers-hiring.html', 'https://emirates.example');
    const signals = detectSignals({ pages: [{ url: 'https://emirates.example/careers/' }], text: page.text });
    expect(signals).toMatchObject({
      hasCareersPage: true,
      hiringHr: true,
      shiftIndustry: true,
      sizeHint: 'large',
    });
  });

  it('keeps quiet on a page with no signals', () => {
    const page = fixturePage('no-contact.html', 'https://quiet.example');
    const signals = detectSignals({ pages: [{ url: 'https://quiet.example' }], text: page.text });
    expect(signals).toMatchObject({
      branches: 0,
      hasCareersPage: false,
      hiringHr: false,
      shiftIndustry: false,
      sizeHint: 'unknown',
    });
  });
});
