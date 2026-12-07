/** Labels and tones shared by every screen. */

export const CHANNELS = ['whatsapp', 'email', 'linkedin'];

export const CHANNEL_LABELS = {
  whatsapp: 'WhatsApp',
  email: 'Email',
  linkedin: 'LinkedIn',
};

export const STAGES = [
  'new',
  'contacted',
  'replied',
  'demo_booked',
  'demo_done',
  'trial',
  'won',
  'lost',
  'nurture',
  'do_not_contact',
];

export const STAGE_LABELS = {
  new: 'New',
  contacted: 'Contacted',
  replied: 'Replied',
  demo_booked: 'Demo booked',
  demo_done: 'Demo done',
  trial: 'Trial',
  won: 'Won',
  lost: 'Lost',
  nurture: 'Nurture',
  do_not_contact: 'Do not contact',
};

export const TIERS = ['A', 'B', 'C'];

export const SOURCES = ['apify', 'directory', 'signal', 'csv', 'manual'];

export const WEEKDAYS = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
];

export function tierTone(tier) {
  if (tier === 'A') return 'success';
  if (tier === 'B') return 'warning';
  if (tier === 'C') return 'neutral';
  return 'neutral';
}

export function stageTone(stage) {
  if (['replied', 'demo_booked', 'demo_done', 'trial', 'won'].includes(stage)) return 'success';
  if (['lost', 'do_not_contact'].includes(stage)) return 'danger';
  if (stage === 'contacted') return 'primary';
  return 'neutral';
}

export function channelLabel(channel) {
  return CHANNEL_LABELS[channel] ?? channel ?? '—';
}

export function stageLabel(stage) {
  return STAGE_LABELS[stage] ?? stage ?? '—';
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatDay(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

export function formatNumber(value) {
  return Number.isFinite(value) ? String(value) : '0';
}

/** Joins the parts that exist, so a lead never renders "undefined, —". */
export function joinParts(parts) {
  return parts.filter(Boolean).join(', ') || '—';
}

/** Turns a text input like "3, 7, 14" into numbers, ignoring blanks. */
export function parseNumberList(text) {
  return String(text ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map(Number);
}

/** Turns a CSV response into a file download. */
export function downloadBlob(blob, filename) {
  if (typeof URL.createObjectURL !== 'function') return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
