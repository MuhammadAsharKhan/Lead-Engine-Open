import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXCERPT_LIMIT, buildExcerpt } from '../src/enrich/excerpt.js';
import { extractPage } from '../src/enrich/extract.js';

function page(name, url) {
  return extractPage(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'), { url, country: 'AE' });
}

describe('buildExcerpt', () => {
  it('uses the home and about pages only', () => {
    const pages = [
      page('good.html', 'https://al-noor.example'),
      page('careers-hiring.html', 'https://al-noor.example/careers/'),
      page('no-contact.html', 'https://al-noor.example/about-us/'),
    ];
    const excerpt = buildExcerpt(pages);
    expect(excerpt).toContain('Al Noor Clinic');
    expect(excerpt).toContain('Quiet Studio');
    expect(excerpt).not.toContain('Emirates Prime');
    expect(excerpt).not.toContain('do not index');
  });

  it('never returns more than 1,500 characters and keeps whole words', () => {
    const longText = 'attendance and leave records '.repeat(200).trim();
    const excerpt = buildExcerpt([{ url: 'https://long.example/', text: longText }]);
    expect(excerpt.length).toBeLessThanOrEqual(EXCERPT_LIMIT);
    expect(longText.startsWith(excerpt)).toBe(true);
    expect(excerpt.endsWith(' ')).toBe(false);
  });

  it('returns an empty string when there is nothing to read', () => {
    expect(buildExcerpt([])).toBe('');
    expect(buildExcerpt([{ url: 'https://x.example/contact/', text: 'Contact us' }])).toBe('');
  });
});
