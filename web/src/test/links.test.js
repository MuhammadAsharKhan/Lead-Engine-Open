import { describe, expect, it } from 'vitest';
import { emailLinks, gmailLink, linkedInSearchUrl, mailtoLink, whatsAppLink } from '../lib/links.js';

describe('whatsAppLink', () => {
  it('keeps digits only and encodes the text', () => {
    const link = whatsAppLink('+971 50 123 4567', 'Hi 👋\nSecond line');
    expect(link.startsWith('https://wa.me/971501234567?text=')).toBe(true);
    expect(link).toContain('%F0%9F%91%8B');
    expect(link).toContain('%0A');
    expect(link).not.toContain('+');
    expect(link).not.toContain(' ');
  });

  it('returns null without a number', () => {
    expect(whatsAppLink('')).toBeNull();
    expect(whatsAppLink(undefined, 'text')).toBeNull();
  });
});

describe('mailtoLink', () => {
  it('writes line breaks as %0D%0A and encodes subject and body', () => {
    const link = mailtoLink({ to: 'me@example.com', subject: 'Hello & welcome', text: 'Line one\nLine two' });
    expect(link.startsWith('mailto:me@example.com?')).toBe(true);
    expect(link).toContain('subject=Hello%20%26%20welcome');
    expect(link).toContain('body=Line%20one%0D%0ALine%20two');
  });

  it('handles emoji', () => {
    const link = mailtoLink({ to: 'me@example.com', text: '👋 there' });
    expect(link).toContain('%F0%9F%91%8B');
  });
});

describe('gmailLink', () => {
  it('points at the Gmail compose view with encoded fields', () => {
    const link = gmailLink({ to: 'me@example.com', subject: 'Quick note', text: 'Hi\nthere' });
    expect(link.startsWith('https://mail.google.com/mail/?view=cm&fs=1')).toBe(true);
    expect(link).toContain('to=me%40example.com');
    expect(link).toContain('su=Quick%20note');
    expect(link).toContain('body=Hi%0D%0Athere');
  });
});

describe('emailLinks', () => {
  it('offers both links for a normal message', () => {
    const links = emailLinks({ to: 'me@example.com', subject: 'Hi', text: 'Short body' });
    expect(links.copyOnly).toBe(false);
    expect(links.mailto).toContain('mailto:me@example.com');
    expect(links.gmail).toContain('mail.google.com');
  });

  it('falls back to copy only when a link would be too long', () => {
    const links = emailLinks({ to: 'me@example.com', subject: 'Hi', text: 'x'.repeat(1900) });
    expect(links.copyOnly).toBe(true);
    expect(links.mailto).toBeNull();
    expect(links.gmail).toBeNull();
  });
});

describe('linkedInSearchUrl', () => {
  it('searches people by company and role', () => {
    const url = linkedInSearchUrl('Al Noor Construction', 'HR manager');
    expect(url.startsWith('https://www.linkedin.com/search/results/people/?keywords=')).toBe(true);
    expect(decodeURIComponent(url.split('keywords=')[1])).toBe('Al Noor Construction HR manager');
  });
});
