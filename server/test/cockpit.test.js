import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Activity, Lead, Message, MessageTemplate, Setting, Task } from '@lead-engine/shared';
import {
  clearDatabase,
  currentWorkspaceId,
  login,
  makeLead,
  makeMessage,
  seedQueueTemplates,
  seedSettings,
  startApi,
} from './support.js';

let app;
let agent;

beforeAll(async () => {
  app = await startApi();
});

beforeEach(async () => {
  await clearDatabase();
  await seedSettings();
  await seedQueueTemplates();
  ({ agent } = await login(app));
});

const queue = (mode, channel) => agent.get(`/api/cockpit/queue?mode=${mode}&channel=${channel}`);

describe('new-mode eligibility', () => {
  it('drops a lead with neither a draft nor a template for the channel', async () => {
    await MessageTemplate.deleteMany({ channel: 'linkedin' });
    await makeLead({ name: 'No LinkedIn Template Co' });

    const linkedin = await queue('new', 'linkedin');
    expect(linkedin.status).toBe(200);
    expect(linkedin.body.data.items).toHaveLength(0);

    const email = await queue('new', 'email');
    expect(email.body.data.items).toHaveLength(1);
  });

  it('keeps a lead that already has a draft even when no template exists', async () => {
    await MessageTemplate.deleteMany({ channel: 'email' });
    const lead = await makeLead();
    await makeMessage(lead, { body: 'Hi there, attendance and leave in one place. Would next week work?' });

    const response = await queue('new', 'email');
    expect(response.body.data.items).toHaveLength(1);
    expect(response.body.data.items[0].draft.body).toContain('attendance');
    expect(response.body.data.items[0].contact.address).toBe(lead.emails[0].address);
  });

  it('offers a lead without a LinkedIn profile to the LinkedIn tab', async () => {
    const lead = await makeLead({ name: 'Find Me On LinkedIn Ltd' });
    const response = await queue('new', 'linkedin');
    expect(response.body.data.items).toHaveLength(1);
    expect(response.body.data.items[0].contact).toBeNull();
    expect(lead.social?.linkedin).toBeUndefined();
  });

  it('never offers a lead whose only email bounced', async () => {
    await makeLead({
      emails: [{ address: 'gone@example.com', verified: 'invalid', mxOk: true, bouncedAt: new Date() }],
    });
    expect((await queue('new', 'email')).body.data.items).toHaveLength(0);
  });

  it('never offers a lead outside its country working days', async () => {
    // Working on a weekday that is not today (UTC), so the test passes on every day of the week.
    const notToday = (new Date().getUTCDay() + 1) % 7;
    await Setting.updateOne(
      { workspaceId: currentWorkspaceId() },
      { $set: { countryConfig: [{ country: 'AE', tz: 'UTC', workingDays: [notToday] }] } },
    );
    await makeLead();
    const response = await queue('new', 'email');
    expect(response.body.data.items.every((item) => item.window.open === false)).toBe(true);
  });
});

describe('follow-up eligibility', () => {
  it('hides won, lost and do-not-contact leads that still have a task', async () => {
    for (const stage of ['won', 'lost', 'do_not_contact']) {
      const lead = await makeLead({ stage });
      await Task.create({
        workspaceId: lead.workspaceId,
        leadId: lead._id,
        kind: 'followup',
        step: 1,
        dueAt: new Date(Date.now() - 1000),
        status: 'open',
      });
    }
    const visible = await makeLead({ stage: 'contacted' });
    await Task.create({
      workspaceId: visible.workspaceId,
      leadId: visible._id,
      kind: 'followup',
      step: 1,
      dueAt: new Date(Date.now() - 1000),
      status: 'open',
    });

    const response = await queue('followup', 'email');
    expect(response.body.data.items).toHaveLength(1);
    expect(response.body.data.items[0].lead.name).toBe(visible.name);
  });
});

describe('counters', () => {
  it('agrees with /today for every channel', async () => {
    const first = await makeLead({ score: 90, tier: 'A' });
    await makeMessage(first);
    await makeLead({ score: 50, tier: 'B', country: 'SA', city: 'Riyadh' });

    const counters = await agent.get('/api/cockpit/counters');
    const today = await agent.get('/api/today');

    for (const channel of ['whatsapp', 'email', 'linkedin']) {
      expect(counters.body.data.counters.new[channel].count).toBe(today.body.data.toMessage[channel]);
    }
  });
});

describe('cap override', () => {
  it('writes a cap_override activity instead of sending anything', async () => {
    const lead = await makeLead();
    const response = await agent
      .post('/api/cockpit/override')
      
      .send({ leadId: String(lead._id), channel: 'whatsapp', note: 'client asked for a same-day reply' });

    expect(response.status).toBe(201);
    expect(response.body.data.activity.type).toBe('cap_override');
    expect(response.body.data.activity.channel).toBe('whatsapp');

    const saved = await Activity.findById(response.body.data.activity._id);
    expect(saved.meta.note).toBe('client asked for a same-day reply');
    expect(await Message.countDocuments({ status: 'sent' })).toBe(0);
    expect((await Lead.findById(lead._id)).lastContactedAt ?? null).toBeNull();
  });

  it('answers 404 for an opted-out lead and 400 for an unknown channel', async () => {
    const hidden = await makeLead({ optedOut: true, stage: 'do_not_contact' });
    const missing = await agent
      .post('/api/cockpit/override')
      
      .send({ leadId: String(hidden._id), channel: 'email' });
    expect(missing.status).toBe(404);

    const lead = await makeLead();
    const bad = await agent
      .post('/api/cockpit/override')
      
      .send({ leadId: String(lead._id), channel: 'carrier-pigeon' });
    expect(bad.status).toBe(400);
  });
});
