/** Link builders for the cockpit (DOCUMENTATION-4 section 5). Nothing is ever sent from here. */

export const LINK_LENGTH_LIMIT = 1800;

/** `wa.me` takes digits only and the text as one encoded parameter. */
export function whatsAppLink(e164, text = '') {
  const digits = String(e164 ?? '').replace(/\D/g, '');
  if (!digits) return null;
  return text ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : `https://wa.me/${digits}`;
}

/** Mail clients expect CRLF, so every line break becomes %0D%0A. */
export function encodeBody(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((line) => encodeURIComponent(line))
    .join('%0D%0A');
}

export function mailtoLink({ to, subject = '', text = '' }) {
  const params = [];
  if (subject) params.push(`subject=${encodeURIComponent(subject)}`);
  if (text) params.push(`body=${encodeBody(text)}`);
  const query = params.length ? `?${params.join('&')}` : '';
  return `mailto:${String(to ?? '').trim()}${query}`;
}

export function gmailLink({ to, subject = '', text = '' }) {
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
    String(to ?? '').trim(),
  )}&su=${encodeURIComponent(subject)}&body=${encodeBody(text)}`;
}

/**
 * Both email links, or `copyOnly` when either would be longer than about 1,800 characters.
 */
export function emailLinks({ to, subject = '', text = '' }) {
  const mailto = mailtoLink({ to, subject, text });
  const gmail = gmailLink({ to, subject, text });
  const copyOnly = mailto.length > LINK_LENGTH_LIMIT || gmail.length > LINK_LENGTH_LIMIT;
  return { mailto: copyOnly ? null : mailto, gmail: copyOnly ? null : gmail, copyOnly };
}

/** A people search for the company plus a role, because the scraper has no profiles. */
export function linkedInSearchUrl(company, role = 'HR manager') {
  const keywords = [company, role].filter(Boolean).join(' ').trim();
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(keywords)}`;
}
