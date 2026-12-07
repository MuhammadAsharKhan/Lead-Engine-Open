/**
 * Controlled vocabularies and shared constants (DOCUMENTATION-3 section 3).
 * Field names here are the only ones used by the API, the models and the tools.
 */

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

/** Forward-only rank for automatic moves. Terminal stages have no rank. */
export const STAGE_RANK = {
  new: 0,
  contacted: 1,
  replied: 2,
  demo_booked: 3,
  demo_done: 4,
  trial: 5,
  won: 6,
};

/** Terminal stages can be entered from anywhere. */
export const TERMINAL_STAGES = ['lost', 'nurture', 'do_not_contact'];

export const USER_ROLES = ['owner', 'admin', 'member'];

export const CHANNELS = ['whatsapp', 'email', 'linkedin'];

export const MESSAGE_KINDS = ['first', 'followup'];

export const MESSAGE_STATUSES = ['draft', 'sent', 'superseded'];

export const MESSAGE_GENERATORS = ['ai', 'template', 'human'];

export const REPLY_TYPES = ['positive', 'question', 'not_now', 'not_interested', 'wrong_person'];

export const TASK_KINDS = ['followup', 'demo', 'custom'];

export const TASK_STATUSES = ['open', 'done', 'snoozed', 'cancelled'];

/** A task in one of these statuses still has to happen. */
export const OPEN_TASK_STATUSES = ['open', 'snoozed'];

export const ACTIVITY_TYPES = [
  'sent',
  'reply',
  'call',
  'demo',
  'note',
  'stage_change',
  'task_done',
  'cap_override',
  'undo',
  'bounce',
];

export const EMAIL_TYPES = ['generic', 'personal', 'unknown'];

export const EMAIL_VERIFIED = ['unknown', 'valid', 'invalid', 'risky'];

export const PHONE_TYPES = ['mobile', 'landline', 'unknown'];

export const SOURCE_TYPES = ['apify', 'directory', 'signal', 'csv', 'manual'];

export const ENRICH_STATUSES = ['pending', 'done', 'failed', 'skipped'];

export const SIZE_HINTS = ['small', 'medium', 'large', 'unknown'];

export const SEARCH_JOB_STATUSES = ['queued', 'running', 'done', 'blocked', 'failed'];

export const OPT_OUT_TYPES = ['email', 'phone', 'domain'];

/**
 * Hosts that are never a business `domain`. They go to `social` and leave `domain` empty,
 * so two unrelated businesses never merge because they share such a link.
 */
export const BLOCKED_DOMAINS = [
  'facebook.com',
  'fb.com',
  'instagram.com',
  'linktr.ee',
  'wa.me',
  'api.whatsapp.com',
  'google.com',
  'maps.app.goo.gl',
  'goo.gl',
  'linkedin.com',
  'twitter.com',
  'x.com',
  'tiktok.com',
  'youtube.com',
  'yelp.com',
  'tripadvisor.com',
  // Site builders that host many unrelated businesses.
  'wixsite.com',
  'wix.com',
  'business.site',
  'sites.google.com',
  'wordpress.com',
  'blogspot.com',
  'weebly.com',
  'godaddysites.com',
  'square.site',
  'strikingly.com',
  'webnode.page',
  'jimdosite.com',
  'carrd.co',
  'notion.site',
];

/** Defaults for the Gulf, editable in Settings (DOCUMENTATION-3 section 3). */
export const GULF_COUNTRY_DEFAULTS = [
  { country: 'AE', tz: 'Asia/Dubai', workingDays: [1, 2, 3, 4, 5] },
  { country: 'SA', tz: 'Asia/Riyadh', workingDays: [0, 1, 2, 3, 4] },
  { country: 'QA', tz: 'Asia/Qatar', workingDays: [0, 1, 2, 3, 4] },
  { country: 'KW', tz: 'Asia/Kuwait', workingDays: [0, 1, 2, 3, 4] },
  { country: 'OM', tz: 'Asia/Muscat', workingDays: [0, 1, 2, 3, 4] },
  { country: 'BH', tz: 'Asia/Bahrain', workingDays: [0, 1, 2, 3, 4] },
];

/**
 * Claims the product must never make. The full guardrail runner lands in prompt 3;
 * the list lives here so Tool 2 and Tool 4 share one source.
 */
export const FORBIDDEN_CLAIMS = [
  'compliance',
  'compliant',
  'tax filing',
  'tax return',
  'file your taxes',
  'payroll filing',
  'qr check-in',
  'qr code check-in',
  'guarantee',
  'guaranteed',
  '100% accurate',
  'fully automated',
];

/** Business defaults. Seeded values are in `server/src/scripts/seed.js`. */
export const DEFAULTS = {
  sendWindow: { start: '09:30', end: '17:30' },
  followUpDays: [3, 7, 14],
  undoSeconds: 30,
  minDaysBetweenContacts: 3,
  linkedinNoteLimit: 200,
  dailyCaps: { whatsapp: 0, email: 40, linkedin: 20 },
  aiDailyCallCap: 200,
};

/** Working days are 0 (Sunday) to 6 (Saturday), the order `Date#getDay` uses. */
export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
