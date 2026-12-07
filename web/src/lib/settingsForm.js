/**
 * Settings form shaping and validation.
 *
 * Numbers live in the form as strings so a field can be cleared while typing;
 * `toPayload` converts them and `validateSettings` stops a bad save.
 */

import { CHANNELS, parseNumberList } from './format.js';

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COUNTRY = /^[A-Za-z]{2}$/;

function isIntInRange(value, min, max) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max;
}

export function toForm(settings = {}) {
  return {
    sender: {
      name: settings.sender?.name ?? '',
      company: settings.sender?.company ?? '',
      email: settings.sender?.email ?? '',
      postalAddress: settings.sender?.postalAddress ?? '',
      optOutLine: settings.sender?.optOutLine ?? '',
      bookingUrl: settings.sender?.bookingUrl ?? '',
      websiteUrl: settings.sender?.websiteUrl ?? '',
    },
    caps: Object.fromEntries(
      CHANNELS.map((channel) => [channel, String(settings.dailyCaps?.[channel] ?? 0)]),
    ),
    ramp: Object.fromEntries(
      CHANNELS.map((channel) => {
        const plan = settings.rampPlan?.[channel];
        const steps = plan?.steps?.length ? plan.steps : [{ days: 0, cap: 0 }];
        return [
          channel,
          {
            enabled: Boolean(plan),
            startDate: plan?.startDate ? new Date(plan.startDate).toISOString().slice(0, 10) : '',
            steps: steps.map((step) => ({ days: String(step.days), cap: String(step.cap) })),
          },
        ];
      }),
    ),
    defaultTz: settings.defaultTz ?? '',
    sendWindow: {
      start: settings.sendWindow?.start ?? '09:30',
      end: settings.sendWindow?.end ?? '17:30',
    },
    countries: (settings.countryConfig ?? []).map((entry) => ({
      country: entry.country ?? '',
      tz: entry.tz ?? '',
      workingDays: [...(entry.workingDays ?? [])],
      start: entry.sendWindow?.start ?? '',
      end: entry.sendWindow?.end ?? '',
    })),
    priority: (settings.priorityCountries ?? []).join(', '),
    followUp: (settings.followUpDays ?? []).join(', '),
    limits: {
      linkedinNoteLimit: String(settings.linkedinNoteLimit ?? ''),
      undoSeconds: String(settings.undoSeconds ?? ''),
      minDaysBetweenContacts: String(settings.minDaysBetweenContacts ?? ''),
    },
    digest: {
      enabled: Boolean(settings.digest?.enabled),
      time: settings.digest?.time ?? '08:00',
    },
    aiDailyCallCap: String(settings.aiDailyCallCap ?? 200),
  };
}

/** The three sender lines that must not be empty; the page warns inline. */
export function emptySenderFields(form) {
  const checks = [
    { key: 'name', label: 'Sender name' },
    { key: 'postalAddress', label: 'Postal address' },
    { key: 'optOutLine', label: 'Opt-out line' },
  ];
  return checks
    .filter((check) => !String(form.sender?.[check.key] ?? '').trim())
    .map((check) => check.label);
}

export function validateSettings(form) {
  const errors = {};

  if (!form.defaultTz.trim()) errors.defaultTz = 'A default time zone is required';
  if (!CLOCK.test(form.sendWindow.start)) errors.sendWindow = 'Send window start must be HH:MM';
  else if (!CLOCK.test(form.sendWindow.end)) errors.sendWindow = 'Send window end must be HH:MM';

  for (const channel of CHANNELS) {
    const cap = form.caps[channel];
    if (!isIntInRange(cap, 0, 1000)) {
      errors[`caps.${channel}`] = 'Daily cap must be a whole number from 0 to 1000';
    }
  }

  if (form.sender.email && !EMAIL.test(form.sender.email.trim())) {
    errors['sender.email'] = 'Sender email is not a valid address';
  }

  const followUp = parseNumberList(form.followUp);
  if (!followUp.length) errors.followUp = 'Add at least one follow-up day';
  else if (followUp.length > 10) errors.followUp = 'Use at most 10 follow-up days';
  else if (followUp.some((day) => !Number.isInteger(day) || day < 1 || day > 365)) {
    errors.followUp = 'Follow-up days must be whole numbers from 1 to 365';
  }

  if (!isIntInRange(form.limits.linkedinNoteLimit, 50, 3000)) {
    errors.linkedinNoteLimit = 'LinkedIn note limit must be a whole number from 50 to 3000';
  }
  if (!isIntInRange(form.limits.undoSeconds, 0, 600)) {
    errors.undoSeconds = 'Undo seconds must be a whole number from 0 to 600';
  }
  if (!isIntInRange(form.limits.minDaysBetweenContacts, 0, 90)) {
    errors.minDaysBetweenContacts = 'Minimum days between contacts must be 0 to 90';
  }
  if (!CLOCK.test(form.digest.time)) {
    errors['digest.time'] = 'Digest time must be HH:MM';
  }
  if (!isIntInRange(form.aiDailyCallCap, 0, 100000)) {
    errors.aiDailyCallCap = 'AI daily cap must be a whole number from 0 to 100000';
  }

  const priority = String(form.priority)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (priority.some((code) => !COUNTRY.test(code))) {
    errors.priority = 'Priority countries are ISO-2 codes, for example AE, SA';
  }

  form.countries.forEach((entry, index) => {
    if (!COUNTRY.test(entry.country)) errors[`country.${index}.country`] = 'Use an ISO-2 country code';
    if (!entry.tz.trim()) errors[`country.${index}.tz`] = 'A time zone is required';
    if (!entry.workingDays.length) errors[`country.${index}.workingDays`] = 'Pick at least one working day';
    if (entry.start && !CLOCK.test(entry.start)) errors[`country.${index}.window`] = 'Window start must be HH:MM';
    else if (entry.end && !CLOCK.test(entry.end)) errors[`country.${index}.window`] = 'Window end must be HH:MM';
  });

  for (const channel of CHANNELS) {
    const plan = form.ramp[channel];
    if (!plan.enabled) continue;
    if (!plan.startDate || Number.isNaN(new Date(plan.startDate).getTime())) {
      errors[`ramp.${channel}.startDate`] = 'Pick a ramp start date';
    }
    if (!plan.steps.length) errors[`ramp.${channel}.steps`] = 'Add at least one ramp step';
    if (plan.steps.some((step) => !isIntInRange(step.days, 0, 3650) || !isIntInRange(step.cap, 0, 1000))) {
      errors[`ramp.${channel}.steps`] = 'Ramp steps need whole days and caps';
    }
  }

  return errors;
}

export function toPayload(form) {
  return {
    sender: {
      name: form.sender.name.trim(),
      company: form.sender.company.trim(),
      email: form.sender.email.trim(),
      postalAddress: form.sender.postalAddress.trim(),
      optOutLine: form.sender.optOutLine.trim(),
      bookingUrl: form.sender.bookingUrl.trim(),
      websiteUrl: form.sender.websiteUrl.trim(),
    },
    dailyCaps: {
      whatsapp: Number(form.caps.whatsapp),
      email: Number(form.caps.email),
      linkedin: Number(form.caps.linkedin),
    },
    rampPlan: Object.fromEntries(
      CHANNELS.filter((channel) => form.ramp[channel].enabled).map((channel) => [
        channel,
        {
          startDate: form.ramp[channel].startDate,
          steps: form.ramp[channel].steps.map((step) => ({
            days: Number(step.days),
            cap: Number(step.cap),
          })),
        },
      ]),
    ),
    defaultTz: form.defaultTz.trim(),
    sendWindow: { start: form.sendWindow.start, end: form.sendWindow.end },
    countryConfig: form.countries.map((entry) => ({
      country: entry.country.toUpperCase(),
      tz: entry.tz.trim(),
      workingDays: entry.workingDays,
      ...(entry.start || entry.end
        ? { sendWindow: { start: entry.start || form.sendWindow.start, end: entry.end || form.sendWindow.end } }
        : {}),
    })),
    priorityCountries: String(form.priority)
      .split(',')
      .map((part) => part.trim().toUpperCase())
      .filter(Boolean),
    followUpDays: parseNumberList(form.followUp),
    linkedinNoteLimit: Number(form.limits.linkedinNoteLimit),
    undoSeconds: Number(form.limits.undoSeconds),
    minDaysBetweenContacts: Number(form.limits.minDaysBetweenContacts),
    digest: { enabled: form.digest.enabled, time: form.digest.time },
    aiDailyCallCap: Number(form.aiDailyCallCap),
  };
}
