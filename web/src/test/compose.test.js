import { describe, expect, it } from 'vitest';
import { WHATSAPP_FOLLOWUP_OPTOUT, composeMessage } from '../lib/compose.js';

const sender = {
  name: 'Sara Ahmed',
  company: 'Lead Engine',
  email: 'sara@example.com',
  postalAddress: '1 Test Street, Dubai',
  optOutLine: 'Reply STOP to opt out.',
  bookingUrl: 'https://cal.com/sara/intro',
  websiteUrl: 'https://lead-engine.test',
};

const BODY = 'We keep attendance and leave in one place. Would a short call help?';

describe('composeMessage', () => {
  it('puts the full signature block after a blank line in email', () => {
    const { text, subject } = composeMessage({ channel: 'email', body: BODY, subject: ' Quick note ', sender });
    expect(text).toBe(`${BODY}\n\nSara Ahmed\nLead Engine\n1 Test Street, Dubai\nReply STOP to opt out.`);
    expect(subject).toBe('Quick note');
  });

  it('skips the parts of the signature that are empty', () => {
    const { text } = composeMessage({
      channel: 'email',
      body: BODY,
      sender: { name: 'Sara', company: '', postalAddress: '', optOutLine: '' },
    });
    expect(text).toBe(`${BODY}\n\nSara`);
  });

  it('adds only the sender name to WhatsApp first messages', () => {
    const { text } = composeMessage({ channel: 'whatsapp', body: BODY, sender });
    expect(text).toBe(`${BODY}\nSara Ahmed`);
    expect(text).not.toContain('STOP');
  });

  it('adds the short opt-out to WhatsApp follow-ups when one is configured', () => {
    const { text } = composeMessage({ channel: 'whatsapp', body: BODY, kind: 'followup', sender });
    expect(text).toBe(`${BODY}\nSara Ahmed\n${WHATSAPP_FOLLOWUP_OPTOUT}`);

    const without = composeMessage({
      channel: 'whatsapp',
      body: BODY,
      kind: 'followup',
      sender: { ...sender, optOutLine: '' },
    });
    expect(without.text).not.toContain('STOP');
  });

  it('keeps LinkedIn to the body only', () => {
    const { text, subject } = composeMessage({ channel: 'linkedin', body: BODY, subject: 'ignored', sender });
    expect(text).toBe(BODY);
    expect(subject).toBe('');
  });
});
