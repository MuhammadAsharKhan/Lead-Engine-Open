import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Activity, Lead, Message, OptOut, Task } from '@lead-engine/shared';
import { clearDatabase, login, makeLead, makeMessage, seedSettings, startApi } from './support.js';

const DAY_MS = 24 * 60 * 60 * 1000;

let app;
let agent;

beforeAll(async () => {
  app = await startApi();
});

beforeEach(async () => {
  await clearDatabase();
  await seedSettings();
  ({ agent } = await login(app));
});

const markSent = (message, options = {}) => agent.post(`/api/messages/${message._id}/sent`).send(options);

const reply = (message, replyType) =>
  agent.post(`/api/messages/${message._id}/reply`).send({ replyType });

describe('marking the first message sent', () => {
  it('moves the lead to contacted and creates exactly three follow-up tasks', async () => {
    const lead = await makeLead();
    const message = await makeMessage(lead);

    const response = await markSent(message, {});
    expect(response.status).toBe(200);
    expect(response.body.data.tasks).toHaveLength(3);

    const saved = await Lead.findById(lead._id);
    expect(saved.stage).toBe('contacted');
    expect(saved.firstContactedAt).toBeTruthy();
    expect(saved.lastContactedAt).toBeTruthy();

    const tasks = await Task.find({ leadId: lead._id, kind: 'followup' }).sort({ step: 1 });
    expect(tasks.map((task) => task.step)).toEqual([1, 2, 3]);
    expect(tasks.every((task) => task.status === 'open')).toBe(true);

    const sentAt = new Date(response.body.data.message.sentAt).getTime();
    expect(Math.round((tasks[0].dueAt.getTime() - sentAt) / DAY_MS)).toBe(3);
    expect(Math.round((tasks[1].dueAt.getTime() - sentAt) / DAY_MS)).toBe(7);
    expect(Math.round((tasks[2].dueAt.getTime() - sentAt) / DAY_MS)).toBe(14);

    const activities = await Activity.find({ leadId: lead._id, type: 'sent' });
    expect(activities).toHaveLength(1);
    expect(activities[0].meta.createdTaskIds).toHaveLength(3);
  });

  it('answers 409 on a second mark-sent call', async () => {
    const lead = await makeLead();
    const message = await makeMessage(lead);

    expect((await markSent(message)).status).toBe(200);
    const second = await markSent(message);
    expect(second.status).toBe(409);
    expect(second.body.message).toBe('Already sent');
    expect(await Task.countDocuments({ leadId: lead._id })).toBe(3);
  });

  it('gives one 200 and one 409 when two calls race', async () => {
    const lead = await makeLead();
    const message = await makeMessage(lead);

    const [first, second] = await Promise.all([markSent(message), markSent(message)]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    expect(await Task.countDocuments({ leadId: lead._id })).toBe(3);
  });

  it('creates no extra tasks when a second channel is used', async () => {
    const lead = await makeLead();
    const email = await makeMessage(lead);
    await markSent(email);

    const whatsapp = await makeMessage(lead, { channel: 'whatsapp' });
    const response = await markSent(whatsapp);
    expect(response.status).toBe(200);
    expect(response.body.data.tasks).toHaveLength(0);
    expect(await Task.countDocuments({ leadId: lead._id })).toBe(3);
  });

  it('creates nothing when a first message is sent to an already contacted lead', async () => {
    const lead = await makeLead({ stage: 'contacted', lastContactedAt: new Date() });
    const message = await makeMessage(lead, { channel: 'linkedin' });

    const response = await markSent(message);
    expect(response.status).toBe(200);
    expect(response.body.data.tasks).toHaveLength(0);
    expect(await Task.countDocuments({ leadId: lead._id })).toBe(0);
  });
});

describe('marking a follow-up sent', () => {
  it('completes its task and creates nothing new', async () => {
    const lead = await makeLead();
    const first = await makeMessage(lead);
    await markSent(first);

    const followUp = await makeMessage(lead, { channel: 'email', kind: 'followup', step: 1 });
    const response = await markSent(followUp);
    expect(response.status).toBe(200);
    expect(response.body.data.tasks).toHaveLength(0);

    const task = await Task.findOne({ leadId: lead._id, kind: 'followup', step: 1 });
    expect(task.status).toBe('done');
    expect(await Task.countDocuments({ leadId: lead._id, kind: 'followup' })).toBe(3);
  });

  it('moves the lead to nurture after the last follow-up with no reply', async () => {
    const lead = await makeLead();
    const first = await makeMessage(lead);
    await markSent(first);

    const last = await makeMessage(lead, { channel: 'email', kind: 'followup', step: 3 });
    const response = await markSent(last);
    expect(response.status).toBe(200);
    expect(response.body.data.lead.stage).toBe('nurture');
  });
});

describe('reply handling', () => {
  const cases = [
    { replyType: 'positive', stage: 'replied', taskKind: 'demo', ruleId: 'demo-after-reply' },
    { replyType: 'question', stage: 'replied', taskKind: 'custom', ruleId: 'answer-question' },
    { replyType: 'not_now', stage: 'nurture', taskKind: 'custom', ruleId: 'revisit' },
    { replyType: 'not_interested', stage: 'lost', taskKind: null, ruleId: null },
    { replyType: 'wrong_person', stage: 'contacted', taskKind: 'custom', ruleId: 'find-right-contact' },
  ];

  for (const testCase of cases) {
    it(`applies the "${testCase.replyType}" rule and cancels the open tasks`, async () => {
      const lead = await makeLead({ stage: 'contacted', lastContactedAt: new Date() });
      const message = await makeMessage(lead, { status: 'sent', sentAt: new Date() });
      await Task.create({
        workspaceId: lead.workspaceId,
        leadId: lead._id,
        kind: 'followup',
        step: 1,
        dueAt: new Date(),
        status: 'open',
      });

      const response = await reply(message, testCase.replyType);
      expect(response.status).toBe(200);

      const saved = await Lead.findById(lead._id);
      expect(saved.stage).toBe(testCase.stage);
      if (testCase.replyType === 'not_interested') expect(saved.lostReason).toBe('not interested');

      const savedMessage = await Message.findById(message._id);
      expect(savedMessage.replyType).toBe(testCase.replyType);
      expect(savedMessage.repliedAt).toBeTruthy();

      const followUps = await Task.find({ leadId: lead._id, kind: 'followup' });
      expect(followUps.every((task) => task.status === 'cancelled')).toBe(true);

      if (testCase.taskKind) {
        const created = await Task.findOne({ leadId: lead._id, kind: testCase.taskKind });
        expect(created).toBeTruthy();
        expect(created.ruleId).toBe(testCase.ruleId);
      } else {
        expect(await Task.countDocuments({ leadId: lead._id })).toBe(1);
      }
    });
  }

  it('moves a nurtured lead to replied when a reply is logged', async () => {
    const lead = await makeLead({ stage: 'nurture' });
    const message = await makeMessage(lead, { status: 'sent', sentAt: new Date() });

    const response = await reply(message, 'positive');
    expect(response.status).toBe(200);
    expect(response.body.data.lead.stage).toBe('replied');
  });
});

describe('do not contact', () => {
  it('writes opt-out rows, cancels tasks and hides the lead everywhere', async () => {
    const lead = await makeLead({
      domain: 'blocked-company.com',
      stage: 'contacted',
      lastContactedAt: new Date(Date.now() - 5 * DAY_MS),
    });
    await Task.create({
      workspaceId: lead.workspaceId,
      leadId: lead._id,
      kind: 'followup',
      step: 1,
      dueAt: new Date(),
      status: 'open',
    });

    const response = await agent
      .post(`/api/leads/${lead._id}/stage`)
      
      .send({ stage: 'do_not_contact' });
    expect(response.status).toBe(200);

    const saved = await Lead.findById(lead._id);
    expect(saved.optedOut).toBe(true);
    expect(saved.stage).toBe('do_not_contact');

    const optouts = await OptOut.find({});
    const types = optouts.map((entry) => entry.type).sort();
    expect(types).toEqual(['domain', 'email', 'phone']);
    expect(optouts.find((entry) => entry.type === 'domain').value).toBe('blocked-company.com');

    const tasks = await Task.find({ leadId: lead._id });
    expect(tasks.every((task) => task.status === 'cancelled')).toBe(true);

    const list = await agent.get('/api/leads');
    expect(list.body.data.total).toBe(0);

    const queue = await agent.get('/api/cockpit/queue?mode=new&channel=email');
    expect(queue.body.data.items).toHaveLength(0);
    expect(queue.body.data.total).toBe(0);
  });
});

describe('undo', () => {
  it('puts the message back to draft and removes the created tasks', async () => {
    const lead = await makeLead();
    const message = await makeMessage(lead);
    const sent = await markSent(message);
    const activityId = sent.body.data.activity._id;

    const undo = await agent.post(`/api/activities/${activityId}/undo`).send({});
    expect(undo.status).toBe(200);

    const restored = await Message.findById(message._id);
    expect(restored.status).toBe('draft');
    expect(restored.sentAt).toBeNull();
    expect(await Task.countDocuments({ leadId: lead._id })).toBe(0);

    const leadAfter = await Lead.findById(lead._id);
    expect(leadAfter.stage).toBe('new');
    expect(leadAfter.firstContactedAt).toBeNull();
    expect(leadAfter.lastContactedAt).toBeNull();
  });

  it('refuses an undo outside the window', async () => {
    const lead = await makeLead();
    const message = await makeMessage(lead);
    const sent = await markSent(message);
    const activityId = sent.body.data.activity._id;

    await Activity.updateOne(
      { _id: activityId, workspaceId: lead.workspaceId },
      { $set: { at: new Date(Date.now() - 60 * 1000), undoneAt: null } },
    );

    const undo = await agent.post(`/api/activities/${activityId}/undo`).send({});
    expect(undo.status).toBe(422);
    expect(undo.body.message).toContain('undo window');

    const stillSent = await Message.findById(message._id);
    expect(stillSent.status).toBe('sent');
    expect(await Task.countDocuments({ leadId: lead._id })).toBe(3);
  });
});

describe('draft editing', () => {
  it('creates a copy and supersedes the original', async () => {
    const lead = await makeLead();
    const original = await makeMessage(lead);

    const response = await agent
      .post(`/api/messages/${original._id}/edit-copy`)
      
      .send({ body: 'An edited body.' });
    expect(response.status).toBe(201);
    expect(response.body.data.message.copyOf).toBe(String(original._id));

    const savedOriginal = await Message.findById(original._id);
    expect(savedOriginal.status).toBe('superseded');
    expect(await Message.countDocuments({ leadId: lead._id, status: 'draft' })).toBe(1);
  });

  it('refuses to patch a message that is no longer a draft', async () => {
    const lead = await makeLead();
    const message = await makeMessage(lead, { status: 'sent', sentAt: new Date() });
    const response = await agent
      .patch(`/api/messages/${message._id}`)
      
      .send({ body: 'Changed.' });
    expect(response.status).toBe(409);
  });

  it('refuses a duplicate active draft for the same key', async () => {
    const lead = await makeLead();
    await makeMessage(lead);
    const response = await agent
      .post('/api/messages')
      
      .send({ leadId: String(lead._id), channel: 'email', kind: 'first', step: 0, body: 'Second draft.' });
    expect(response.status).toBe(409);
  });
});
