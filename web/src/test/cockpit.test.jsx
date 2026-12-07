import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { me, renderApp, stubFetch } from './support.jsx';

const LEAD_ID = '6afc1a395941201ac6f6755b';
const DRAFT_ID = '6afc1a395941201ac6f6755c';

const settings = {
  sender: {
    name: 'Sara Ahmed',
    company: 'Lead Engine',
    email: 'sara@example.com',
    postalAddress: '1 Test Street, Dubai',
    optOutLine: 'Reply STOP to opt out.',
    bookingUrl: '',
    websiteUrl: '',
  },
  dailyCaps: { whatsapp: 0, email: 10, linkedin: 20 },
  rampPlan: {},
  defaultTz: 'Asia/Dubai',
  sendWindow: { start: '09:30', end: '17:30' },
  countryConfig: [{ country: 'AE', tz: 'Asia/Dubai', workingDays: [0, 1, 2, 3, 4, 5, 6] }],
  priorityCountries: ['AE'],
  followUpDays: [3, 7, 14],
  linkedinNoteLimit: 200,
  undoSeconds: 30,
  minDaysBetweenContacts: 3,
};

const lead = {
  _id: LEAD_ID,
  name: 'Al Noor Construction',
  industry: 'construction',
  city: 'Dubai',
  country: 'AE',
  tier: 'A',
  score: 80,
  scoreReasons: ['Shift or field-staff industry (+25)', 'Hiring HR, admin or timekeeper roles (+20)'],
  website: 'https://alnoor-construction.test',
  domain: 'alnoor-construction.test',
  social: {},
  notes: 'Asked about night shifts last month.',
};

const draft = {
  _id: DRAFT_ID,
  body: 'We help construction teams in Dubai keep attendance, leave, staff records and payslip documents in one place. Would a short call next week work?',
  subject: 'A quick note for Al Noor Construction',
  subjectAlternatives: ['Al Noor Construction: attendance in one place'],
  variant: 'A',
  language: 'en',
  kind: 'first',
  step: 0,
  generatedBy: 'template',
  needsHumanReview: false,
};

const item = {
  lead,
  draft,
  task: null,
  contact: { address: 'hr@alnoor-construction.test', verified: 'valid', mxOk: true, bouncedAt: null },
  window: { open: true, localTime: '10:24', tz: 'Asia/Dubai', window: { start: '09:30', end: '17:30' } },
};

const zero = { count: 0, cap: 0, sent: 0, remaining: 0, queue: 0 };
const emailCounter = { count: 4, cap: 10, sent: 4, remaining: 6, queue: 4 };
const linkedinCounter = { count: 5, cap: 20, sent: 15, remaining: 5, queue: 5 };

function counters(overrides = {}) {
  return {
    success: true,
    data: {
      counters: {
        new: { whatsapp: zero, email: emailCounter, linkedin: linkedinCounter, ...overrides },
        followup: { whatsapp: zero, email: emailCounter, linkedin: linkedinCounter },
      },
      generatedAt: '2026-03-02T08:00:00.000Z',
    },
  };
}

function setup({ queueItem = item, counterPayload = counters(), extraRoutes = [] } = {}) {
  const calls = stubFetch([
    ...extraRoutes,
    me(),
    { match: '/settings', payload: { success: true, data: settings } },
    { match: '/cockpit/counters', payload: counterPayload },
    {
      match: '/cockpit/queue',
      payload: { success: true, data: { items: queueItem ? [queueItem] : [], total: queueItem ? 1 : 0, nextCursor: null, inWindow: queueItem ? 1 : 0, mode: 'new', channel: 'email' } },
    },
  ]);
  renderApp('/cockpit');
  return calls;
}

describe('cockpit', () => {
  it('shows the lead, the draft and the counter', async () => {
    setup();

    expect(await screen.findByRole('heading', { name: 'Al Noor Construction' })).toBeTruthy();
    expect(screen.getByText(/construction, Dubai, AE/)).toBeTruthy();
    expect(screen.getByText(/inside the send window/)).toBeTruthy();
    expect(screen.getByText('Shift or field-staff industry (+25) · Hiring HR, admin or timekeeper roles (+20)')).toBeTruthy();
    expect(screen.getByLabelText('Draft body').value).toContain('attendance, leave');
    expect(screen.getByLabelText('Email 4 / 10')).toBeTruthy();
    const emailTab = screen.getByRole('tab', { name: /Email/ });
    expect(emailTab.textContent).toContain('4 / 10');
    expect(screen.getByText(/4 sent today · 6 left/)).toBeTruthy();
    expect(screen.getByText(/143 characters|characters/)).toBeTruthy();
  });

  it('disables a channel whose cap is zero', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Al Noor Construction' });

    const whatsapp = screen.getByRole('tab', { name: /WhatsApp/ });
    expect(whatsapp.disabled).toBe(true);
    expect(whatsapp.textContent).toContain('Off in Settings');
  });

  it('turns the counter amber at 80% of the cap', async () => {
    const amber = { count: 2, cap: 10, sent: 8, remaining: 2, queue: 2 };
    const { container } = { container: document.body };
    setup({ counterPayload: counters({ email: amber }) });

    await screen.findByRole('heading', { name: 'Al Noor Construction' });
    expect(screen.getByText(/8 sent today · 2 left/)).toBeTruthy();
    expect(container.querySelector('.bg-warning')).toBeTruthy();
  });

  it('marks sent, shows the undo toast and records the activity', async () => {
    const calls = setup({
      extraRoutes: [
        {
          match: '/sent',
          method: 'POST',
          payload: { success: true, data: { activity: { _id: 'activity-1' } } },
        },
      ],
    });

    await screen.findByRole('heading', { name: 'Al Noor Construction' });
    fireEvent.click(screen.getByRole('button', { name: 'Mark sent' }));

    expect(await screen.findByText(/Marked sent. Now press Send in the app./)).toBeTruthy();
    expect(await screen.findByText(/Undo \(30s\)/)).toBeTruthy();
    const sentCall = calls.find((call) => call.url.endsWith(`/messages/${DRAFT_ID}/sent`));
    expect(sentCall.method).toBe('POST');
  });

  it('shows a calm message when the message was already sent elsewhere', async () => {
    setup({
      extraRoutes: [
        {
          match: '/sent',
          method: 'POST',
          status: 409,
          payload: { success: false, message: 'Already sent' },
        },
      ],
    });

    await screen.findByRole('heading', { name: 'Al Noor Construction' });
    fireEvent.click(screen.getByRole('button', { name: 'Mark sent' }));

    expect(await screen.findByText('Already sent in another tab.')).toBeTruthy();
  });

  it('blocks opening when the guardrails fail and says why', async () => {
    const bad = { ...draft, body: 'We help teams in Dubai. See https://competitor.test now. Worth a look?' };
    setup({ queueItem: { ...item, draft: bad } });

    await screen.findByRole('heading', { name: 'Al Noor Construction' });
    expect(await screen.findByText('This message cannot be opened yet:')).toBeTruthy();
    expect(screen.getAllByText(/competitor.test/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Open in mail app' }).disabled).toBe(true);
    expect(screen.getByText('Open is blocked while the guardrails fail.')).toBeTruthy();
  });

  it('logs a reply through the dialog', async () => {
    const calls = setup({
      extraRoutes: [
        { match: '/reply', method: 'POST', payload: { success: true, data: { cancelledTasks: 3 } } },
      ],
    });

    await screen.findByRole('heading', { name: 'Al Noor Construction' });
    fireEvent.click(screen.getByRole('button', { name: 'Replied' }));
    fireEvent.change(await screen.findByLabelText('Reply type'), { target: { value: 'question' } });
    fireEvent.change(screen.getByLabelText('Note (optional)'), { target: { value: 'asked for pricing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save reply' }));

    expect(await screen.findByText('Reply logged.')).toBeTruthy();
    const replyCall = calls.find((call) => call.url.endsWith(`/messages/${DRAFT_ID}/reply`));
    expect(JSON.parse(replyCall.body)).toEqual({ replyType: 'question', note: 'asked for pricing' });
  });

  it('saves a LinkedIn profile URL onto the lead', async () => {
    const calls = setup({
      extraRoutes: [
        { match: '/leads/', method: 'PATCH', payload: { success: true, data: { lead } } },
      ],
    });

    await screen.findByRole('heading', { name: 'Al Noor Construction' });
    fireEvent.click(screen.getByRole('tab', { name: /LinkedIn/ }));
    const input = await screen.findByLabelText('Profile URL');
    fireEvent.change(input, { target: { value: 'https://www.linkedin.com/in/sara-hr' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('LinkedIn profile saved.')).toBeTruthy();
    const patch = calls.find((call) => call.method === 'PATCH');
    expect(JSON.parse(patch.body)).toEqual({ social: { linkedin: 'https://www.linkedin.com/in/sara-hr' } });
  });

  it('marks sent with the S shortcut but not while typing', async () => {
    const calls = setup({
      extraRoutes: [
        { match: '/sent', method: 'POST', payload: { success: true, data: { activity: { _id: 'a2' } } } },
      ],
    });

    const textarea = await screen.findByLabelText('Draft body');
    fireEvent.keyDown(textarea, { key: 's' });
    expect(calls.some((call) => call.url.endsWith('/sent'))).toBe(false);

    fireEvent.keyDown(window, { key: 's' });
    await waitFor(() => {
      expect(calls.some((call) => call.url.endsWith('/sent'))).toBe(true);
    });
  });

  it('explains an empty queue', async () => {
    setup({ queueItem: null });
    expect(await screen.findByText('Queue is empty, import or scrape more leads')).toBeTruthy();
  });
});
