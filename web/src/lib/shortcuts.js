/** Keyboard map for the cockpit (DOCUMENTATION-4 section 8). */

export const SHORTCUTS = [
  { key: 'O', action: 'open', label: 'Open the channel app' },
  { key: 'C', action: 'copy', label: 'Copy the message' },
  { key: 'S', action: 'sent', label: 'Mark sent and next' },
  { key: 'K', action: 'skip', label: 'Skip' },
  { key: 'Z', action: 'snooze', label: 'Snooze 3 days' },
  { key: 'R', action: 'reply', label: 'Replied' },
  { key: 'N', action: 'not-interested', label: 'Not interested' },
  { key: 'W', action: 'wrong-person', label: 'Wrong person' },
  { key: 'D', action: 'do-not-contact', label: 'Do not contact' },
  { key: 'B', action: 'bounced', label: 'Mark bounced (email)' },
  { key: 'U', action: 'undo', label: 'Undo the last send' },
  { key: 'G', action: 'regenerate', label: 'Regenerate the draft' },
  { key: '1 2 3', action: 'channel', label: 'Switch channel' },
  { key: '?', action: 'help', label: 'Show this list' },
];

const KEY_ACTIONS = {
  o: 'open',
  c: 'copy',
  s: 'sent',
  k: 'skip',
  z: 'snooze',
  r: 'reply',
  n: 'not-interested',
  w: 'wrong-person',
  d: 'do-not-contact',
  b: 'bounced',
  u: 'undo',
  g: 'regenerate',
  1: 'channel-whatsapp',
  2: 'channel-email',
  3: 'channel-linkedin',
  '?': 'help',
};

/** A shortcut never fires while the operator is typing in the message box. */
export function isTypingTarget(target) {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = String(target.tagName ?? '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select';
}

export function resolveShortcut(event) {
  if (!event || event.ctrlKey || event.metaKey || event.altKey) return null;
  if (isTypingTarget(event.target)) return null;
  return KEY_ACTIONS[String(event.key ?? '').toLowerCase()] ?? null;
}
