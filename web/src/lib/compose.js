/** The exact text a human copies or opens, per channel (DOCUMENTATION-4 section 5). */

/** The short opt-out used on WhatsApp follow-ups, never on first messages. */
export const WHATSAPP_FOLLOWUP_OPTOUT = 'Reply STOP to opt out.';

function clean(value) {
  return String(value ?? '').trim();
}

/**
 * Compose the text the operator sends. The stored draft body never contains this block.
 *
 * @param {{ channel: string, body: string, subject?: string, kind?: string, sender?: object }} input
 * @returns {{ text: string, subject: string }}
 */
export function composeMessage({ channel, body, subject = '', kind = 'first', sender = {} }) {
  const text = String(body ?? '').trim();
  const name = clean(sender.name);
  const company = clean(sender.company);

  if (channel === 'linkedin') {
    return { text, subject: '' };
  }

  if (channel === 'whatsapp') {
    const lines = [text];
    if (name) lines.push(name);
    if (kind === 'followup' && clean(sender.optOutLine)) lines.push(WHATSAPP_FOLLOWUP_OPTOUT);
    return { text: lines.join('\n'), subject: '' };
  }

  const signatureBlock = [name, company, clean(sender.postalAddress), clean(sender.optOutLine)].filter(Boolean);
  const composed = signatureBlock.length ? `${text}\n\n${signatureBlock.join('\n')}` : text;
  return { text: composed, subject: clean(subject) };
}
