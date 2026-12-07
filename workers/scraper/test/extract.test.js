import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractPage } from '../src/enrich/extract.js';

function fixture(name) {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
}

describe('extractPage', () => {
  it('reads mailto, visible email, phones, social links and language', () => {
    const page = extractPage(fixture('good.html'), { url: 'https://al-noor.example', country: 'AE' });

    expect(page.language).toBe('en');
    expect(page.emails.map((email) => email.address)).toEqual(['info@alnoor-clinic.example']);
    expect(page.emails[0].sourceUrl).toBe('https://al-noor.example');
    expect(page.phones.map((phone) => phone.e164)).toEqual(['+971501234567', '+97145550100']);
    expect(page.phones.find((phone) => phone.e164 === '+971501234567').type).toBe('mobile');
    expect(page.social).toEqual({
      facebook: 'https://www.facebook.com/alnoorclinic',
      instagram: 'https://www.instagram.com/alnoorclinic',
    });
    expect(page.links.some((link) => link.url.endsWith('/careers/'))).toBe(true);
    expect(page.text).not.toContain('do not index');
  });

  it('decodes [at] and (dot) obfuscations', () => {
    const page = extractPage(fixture('obfuscated.html'), { url: 'https://oasis.example', country: 'AE' });
    expect(page.emails.map((email) => email.address).sort()).toEqual([
      'hr@oasis-clinic.example',
      'sales@oasis-clinic.example',
    ]);
  });

  it('has no email on the social-only page but keeps the profiles', () => {
    const page = extractPage(fixture('social-only.html'), { url: 'https://falcon.example', country: 'AE' });
    expect(page.emails).toEqual([]);
    expect(page.social.instagram).toBe('https://www.instagram.com/falconbarber');
    expect(page.social.facebook).toBe('https://www.facebook.com/falconbarber');
  });

  it('reads the language of an Arabic page', () => {
    const page = extractPage(fixture('arabic.html'), { url: 'https://arabic.example', country: 'AE' });
    expect(page.language).toBe('ar');
    expect(page.emails[0].address).toBe('info@arabic-clinic.example');
    expect(page.phones[0]).toMatchObject({ e164: '+971507778899', type: 'mobile' });
  });

  it('finds nothing to contact on the no-contact page', () => {
    const page = extractPage(fixture('no-contact.html'), { url: 'https://quiet.example', country: 'AE' });
    expect(page.emails).toEqual([]);
    expect(page.phones).toEqual([]);
  });
});
