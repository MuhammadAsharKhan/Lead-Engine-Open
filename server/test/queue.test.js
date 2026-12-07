import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Message, Task } from '@lead-engine/shared';
import { countQueue, listQueue } from '../src/services/queueService.js';
import {
  clearDatabase,
  login,
  makeLead,
  seedQueueTemplates,
  seedSettings,
  settingsObject,
  startApi,
} from './support.js';

const DAY_MS = 24 * 60 * 60 * 1000;
// Monday 10:00 in Dubai, inside the 09:30 to 17:30 window.
const MONDAY = new Date('2026-11-16T06:00:00Z');

let app;

beforeAll(async () => {
  app = await startApi();
});

beforeEach(async () => {
  await clearDatabase();
  await seedSettings();
  await seedQueueTemplates();
});

describe('queue exclusions', () => {
  it('keeps opted-out, unreachable, snoozed and recently contacted leads out', async () => {
    const settings = settingsObject({ minDaysBetweenContacts: 3 });
    const now = MONDAY;

    const reachable = await makeLead({ name: 'Reachable' });
    await makeLead({ name: 'Opted out', optedOut: true });
    await makeLead({ name: 'No email', emails: [] });
    await makeLead({
      name: 'Landline only',
      phones: [{ e164: '+97142345678', type: 'landline' }],
    });
    await makeLead({ name: 'Contacted an hour ago', lastContactedAt: new Date(now.getTime() - 60 * 60 * 1000) });
    await makeLead({ name: 'Snoozed', nextActionAt: new Date(now.getTime() + DAY_MS) });
    await makeLead({
      name: 'Invalid email',
      emails: [{ address: 'bad@example.com', verified: 'invalid', mxOk: true }],
    });

    const emailQueue = await listQueue({ mode: 'new', channel: 'email', now, settings });
    const names = emailQueue.items.map((item) => item.lead.name);
    expect(names).toContain('Reachable');
    expect(names).toContain('Landline only');
    expect(names).not.toContain('Opted out');
    expect(names).not.toContain('No email');
    expect(names).not.toContain('Contacted an hour ago');
    expect(names).not.toContain('Snoozed');
    expect(names).not.toContain('Invalid email');
    expect(emailQueue.items.every((item) => item.lead.name !== 'Reachable' || item.contact.address)).toBeTruthy();
    expect(reachable.stage).toBe('new');

    const whatsappQueue = await listQueue({ mode: 'new', channel: 'whatsapp', now, settings });
    const whatsappNames = whatsappQueue.items.map((item) => item.lead.name);
    expect(whatsappNames).toContain('Reachable');
    expect(whatsappNames).not.toContain('Landline only');
  });
});

describe('queue ordering', () => {
  it('sorts new leads by tier, then score, then oldest', async () => {
    const settings = settingsObject();
    await makeLead({ name: 'Tier C', tier: 'C', score: 90 });
    await makeLead({ name: 'Tier A low', tier: 'A', score: 50 });
    await makeLead({ name: 'Tier B', tier: 'B', score: 80 });
    await makeLead({ name: 'Tier A high', tier: 'A', score: 95 });

    const queue = await listQueue({ mode: 'new', channel: 'email', now: MONDAY, settings });
    expect(queue.items.map((item) => item.lead.name)).toEqual([
      'Tier A high',
      'Tier A low',
      'Tier B',
      'Tier C',
    ]);
  });

  it('orders follow-ups by due date', async () => {
    const settings = settingsObject();
    const later = await makeLead({ name: 'Later follow-up' });
    const earlier = await makeLead({ name: 'Earlier follow-up' });
    await Task.create({
      workspaceId: later.workspaceId,
      leadId: later._id,
      kind: 'followup',
      step: 1,
      dueAt: new Date(MONDAY.getTime() - 60 * 60 * 1000),
      status: 'open',
    });
    await Task.create({
      workspaceId: earlier.workspaceId,
      leadId: earlier._id,
      kind: 'followup',
      step: 1,
      dueAt: new Date(MONDAY.getTime() - 3 * 60 * 60 * 1000),
      status: 'open',
    });

    const queue = await listQueue({ mode: 'followup', channel: 'email', now: MONDAY, settings });
    expect(queue.items.map((item) => item.lead.name)).toEqual(['Earlier follow-up', 'Later follow-up']);
    expect(queue.items[0].task.step).toBe(1);
  });

  it('paginates with a cursor', async () => {
    const settings = settingsObject();
    for (let index = 0; index < 4; index += 1) await makeLead({ name: `Lead ${index}` });

    const firstPage = await listQueue({ mode: 'new', channel: 'email', limit: 2, now: MONDAY, settings });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.nextCursor).toBe('2');

    const secondPage = await listQueue({
      mode: 'new',
      channel: 'email',
      limit: 2,
      cursor: 2,
      now: MONDAY,
      settings,
    });
    expect(secondPage.items).toHaveLength(2);
    expect(secondPage.nextCursor).toBeNull();
  });
});

describe('send windows', () => {
  let settings;

  beforeEach(() => {
    settings = settingsObject({
      sendWindow: { start: '09:30', end: '17:30' },
      countryConfig: [{ country: 'AE', tz: 'Asia/Dubai', workingDays: [1, 2, 3, 4, 5] }],
    });
  });

  it('shows a lead inside the window and counts it', async () => {
    await makeLead();
    const queue = await listQueue({ mode: 'new', channel: 'email', now: MONDAY, settings });
    expect(queue.items[0].window.open).toBe(true);
    expect(queue.items[0].window.localTime).toBe('10:00');

    const counts = await countQueue({ mode: 'new', channel: 'email', now: MONDAY, settings });
    expect(counts.queue).toBe(1);
  });

  it('marks a lead outside the window as later and does not count it', async () => {
    await makeLead();
    const evening = new Date('2026-11-16T16:00:00Z'); // 20:00 in Dubai
    const queue = await listQueue({ mode: 'new', channel: 'email', now: evening, settings });
    expect(queue.items[0].window.open).toBe(false);
    expect(queue.items[0].window.localTime).toBe('20:00');

    const counts = await countQueue({ mode: 'new', channel: 'email', now: evening, settings });
    expect(counts.queue).toBe(0);
    expect(counts.count).toBe(0);
  });

  it('respects the working days of the lead country', async () => {
    await makeLead();
    const sunday = new Date('2026-11-15T06:00:00Z'); // 10:00 Sunday in Dubai
    const counts = await countQueue({ mode: 'new', channel: 'email', now: sunday, settings });
    expect(counts.queue).toBe(0);
  });
});

describe('daily caps', () => {
  it('counts sends today in defaultTz and caps the queue count', async () => {
    const settings = settingsObject({
      dailyCaps: { whatsapp: 40, email: 5, linkedin: 20 },
      rampPlan: { email: { startDate: new Date('2026-11-01T00:00:00Z'), steps: [{ days: 0, cap: 10 }] } },
    });

    for (let index = 0; index < 6; index += 1) await makeLead({ name: `Queued ${index}` });
    for (let index = 0; index < 3; index += 1) {
      const lead = await makeLead({ name: `Already sent ${index}`, stage: 'contacted' });
      await Message.create({
        workspaceId: lead.workspaceId,
        leadId: lead._id,
        channel: 'email',
        kind: 'first',
        step: 0,
        body: 'Sent earlier today.',
        status: 'sent',
        sentAt: MONDAY,
      });
    }

    const counts = await countQueue({ mode: 'new', channel: 'email', now: MONDAY, settings });
    expect(counts.cap).toBe(5);
    expect(counts.sent).toBe(3);
    expect(counts.remaining).toBe(2);
    expect(counts.queue).toBe(6);
    expect(counts.count).toBe(2);
  });

  it('does not count yesterday in the daily total', async () => {
    const settings = settingsObject({ dailyCaps: { whatsapp: 40, email: 5, linkedin: 20 } });
    const lead = await makeLead();
    await Message.create({
      workspaceId: lead.workspaceId,
      leadId: lead._id,
      channel: 'email',
      kind: 'first',
      step: 0,
      body: 'Sent yesterday.',
      status: 'sent',
      sentAt: new Date(MONDAY.getTime() - DAY_MS),
    });

    const counts = await countQueue({ mode: 'new', channel: 'email', now: MONDAY, settings });
    expect(counts.sent).toBe(0);
  });

  it('disables a channel when the cap is zero', async () => {
    const settings = settingsObject({ dailyCaps: { whatsapp: 0, email: 0, linkedin: 20 } });
    await makeLead();
    const counts = await countQueue({ mode: 'new', channel: 'whatsapp', now: MONDAY, settings });
    expect(counts.cap).toBe(0);
    expect(counts.count).toBe(0);
  });
});

describe('Today and the cockpit counters', () => {
  it('agree on every channel', async () => {
    await makeLead();
    await makeLead({ phones: [{ e164: '+97142345000', type: 'landline' }], emails: [] });
    const { agent } = await login(app);

    const today = await agent.get('/api/today');
    const counters = await agent.get('/api/cockpit/counters');
    expect(today.status).toBe(200);
    expect(counters.status).toBe(200);

    for (const channel of ['whatsapp', 'email', 'linkedin']) {
      expect(today.body.data.toMessage[channel]).toBe(counters.body.data.counters.new[channel].count);
      expect(today.body.data.caps[channel].cap).toBe(counters.body.data.counters.new[channel].cap);
    }
  });

  it('returns queue items with the lead, contact and window state', async () => {
    await makeLead({ name: 'Queue lead' });
    const { agent } = await login(app);
    const response = await agent.get('/api/cockpit/queue?mode=new&channel=email');
    expect(response.status).toBe(200);
    expect(response.body.data.items[0].lead.name).toBe('Queue lead');
    expect(response.body.data.items[0].contact.address).toContain('@');
    expect(response.body.data.items[0].window.open).toBeTypeOf('boolean');
  });
});
