import { describe, expect, it } from 'vitest';
import { checkEvidence, checkMessage } from '../src/guardrails.js';

const PRODUCT_LINE = 'attendance, leave, staff records and payslip documents';

const settings = {
  sender: {
    name: 'Sara',
    company: 'Lead Engine',
    email: 'sara@lead-engine.test',
    postalAddress: '1 Test Street, Dubai',
    optOutLine: 'Reply STOP to opt out.',
    bookingUrl: 'https://cal.com/sara/intro',
    websiteUrl: 'https://lead-engine.test',
  },
  linkedinNoteLimit: 200,
};

const lead = {
  name: 'Al Noor Construction',
  industry: 'construction',
  city: 'Dubai',
  country: 'AE',
  website: 'https://alnoor-construction.test',
  domain: 'alnoor-construction.test',
  emails: [{ address: 'info@alnoor-construction.test', verified: 'valid', mxOk: true }],
  phones: [{ e164: '+971501234567', type: 'mobile' }],
};

function message(body, overrides = {}) {
  return { body, language: 'en', needsHumanReview: false, ...overrides };
}

const goodEmail = message(
  `Hi Al Noor team,\n\nWe help construction teams in Dubai keep ${PRODUCT_LINE} in one place.\n\nWould a short call next week work?`,
);

describe('checkMessage', () => {
  it('accepts a clean draft', () => {
    expect(checkMessage({ message: goodEmail, lead, settings, channel: 'email' })).toEqual({
      ok: true,
      problems: [],
    });
  });

  it('rejects every forbidden claim and the flattery clichés', () => {
    const tax = message(
      `Hi, we handle ${PRODUCT_LINE} and tax filing for construction teams in Dubai. Would a call help?`,
    );
    expect(checkMessage({ message: tax, lead, settings, channel: 'email' }).problems.join(' ')).toContain(
      'tax filing',
    );

    const flattery = message(
      `I hope this finds you well. We help construction teams with ${PRODUCT_LINE}. Would a call help?`,
    );
    expect(checkMessage({ message: flattery, lead, settings, channel: 'email' }).ok).toBe(false);
  });

  it('allows the lead site and the sender links but nothing else', () => {
    const own = message(`${goodEmail.body}\n\nMore at ${lead.website}`);
    expect(checkMessage({ message: own, lead, settings, channel: 'email' }).ok).toBe(true);

    const booking = message(`${goodEmail.body}\n\nBook a time: ${settings.sender.bookingUrl}`);
    expect(checkMessage({ message: booking, lead, settings, channel: 'email' }).ok).toBe(true);

    const foreign = message(`${goodEmail.body}\n\nSee https://competitor.test/pricing`);
    const result = checkMessage({ message: foreign, lead, settings, channel: 'email' });
    expect(result.ok).toBe(false);
    expect(result.problems.join(' ')).toContain('competitor.test');
  });

  it('rejects a bare foreign domain written without a scheme', () => {
    const body = `${goodEmail.body}\n\nOur other site is competitor.test`;
    expect(checkMessage({ message: message(body), lead, settings, channel: 'email' }).ok).toBe(false);
  });

  it('rejects emails and phone numbers that belong to neither side', () => {
    const foreignEmail = message(`${goodEmail.body}\n\nReply to someone@elsewhere.test`);
    expect(checkMessage({ message: foreignEmail, lead, settings, channel: 'email' }).problems.join(' ')).toContain(
      'someone@elsewhere.test',
    );

    const ownEmail = message(`${goodEmail.body}\n\nReply to ${lead.emails[0].address}`);
    expect(checkMessage({ message: ownEmail, lead, settings, channel: 'email' }).ok).toBe(true);

    const foreignPhone = message(`${goodEmail.body}\n\nCall +971509998888`);
    expect(checkMessage({ message: foreignPhone, lead, settings, channel: 'email' }).problems.join(' ')).toContain(
      'phone number',
    );

    const ownPhone = message(`${goodEmail.body}\n\nCall ${lead.phones[0].e164}`);
    expect(checkMessage({ message: ownPhone, lead, settings, channel: 'email' }).ok).toBe(true);
  });

  it('enforces the length limit of each channel', () => {
    const long = message(`${goodEmail.body}\n\n${'word '.repeat(130)}`);
    expect(checkMessage({ message: long, lead, settings, channel: 'email' }).problems.join(' ')).toContain(
      '120 words',
    );

    const longWhatsApp = message(`${'a'.repeat(451)}?`);
    expect(
      checkMessage({ message: longWhatsApp, lead, settings, channel: 'whatsapp' }).problems.join(' '),
    ).toContain('450');

    const longLinkedIn = message(`${'a'.repeat(201)}?`);
    expect(
      checkMessage({ message: longLinkedIn, lead, settings, channel: 'linkedin' }).problems.join(' '),
    ).toContain('LinkedIn allows 200');

    const customLimit = checkMessage({
      message: longLinkedIn,
      lead,
      settings: { ...settings, linkedinNoteLimit: 250 },
      channel: 'linkedin',
    });
    expect(customLimit.problems.join(' ')).not.toContain('LinkedIn');
  });

  it('requires exactly one question', () => {
    const none = message(`We help construction teams with ${PRODUCT_LINE}.`);
    expect(checkMessage({ message: none, lead, settings, channel: 'email' }).problems.join(' ')).toContain(
      'no question',
    );

    const two = message(`${goodEmail.body} Or would a demo be better?`);
    expect(checkMessage({ message: two, lead, settings, channel: 'email' }).problems.join(' ')).toContain(
      'exactly one',
    );
  });

  it('requires the product description', () => {
    const vague = message('We help construction teams in Dubai work faster. Would a call help?');
    expect(checkMessage({ message: vague, lead, settings, channel: 'email' }).problems.join(' ')).toContain(
      'does not describe the product',
    );
  });

  it('requires Arabic drafts to be flagged for human review', () => {
    const arabic = message(`${goodEmail.body}`, { language: 'ar' });
    expect(checkMessage({ message: arabic, lead, settings, channel: 'email' }).problems.join(' ')).toContain(
      'human review',
    );
    const reviewed = message(`${goodEmail.body}`, { language: 'ar', needsHumanReview: true });
    expect(checkMessage({ message: reviewed, lead, settings, channel: 'email' }).ok).toBe(true);
  });

  it('reports an empty draft', () => {
    expect(checkMessage({ message: message('  '), lead, settings, channel: 'email' }).problems).toEqual([
      'The draft is empty.',
    ]);
  });
});

describe('checkEvidence', () => {
  const excerpt = 'Al Noor opened a new branch in Sharjah this month.';

  it('accepts a quote copied from the site text', () => {
    expect(
      checkEvidence({ message: { evidence: 'opened a new branch in Sharjah' }, lead: { signals: { excerpt } } })
        .ok,
    ).toBe(true);
  });

  it('rejects a quote that is not in the site text and a missing quote', () => {
    expect(
      checkEvidence({ message: { evidence: 'they are hiring 40 people' }, lead: { signals: { excerpt } } }).ok,
    ).toBe(false);
    expect(checkEvidence({ message: {}, lead: { signals: { excerpt } } }).ok).toBe(false);
  });
});
