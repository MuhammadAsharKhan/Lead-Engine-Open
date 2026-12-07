import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Message, MessageTemplate } from '@lead-engine/shared';
import { clearDatabase, currentWorkspaceId, login, makeLead, seedSettings, startApi } from './support.js';

let app;
let agent;

const TEMPLATES = [
  {
    name: 'Email first message A',
    channel: 'email',
    kind: 'first',
    step: 0,
    variant: 'A',
    body: 'Hi {{name}},\n\n{{opener}}\n\nWe help {{industry}} teams in {{city}} keep {{productLine}} in one place.\n\n{{question}}',
    subject: 'A quick note for {{name}}',
  },
  {
    name: 'WhatsApp first message A',
    channel: 'whatsapp',
    kind: 'first',
    step: 0,
    variant: 'A',
    body: 'Hello {{name}}, this is {{sender.name}}. We help {{industry}} businesses in {{city}} keep {{productLine}} in one place. Would a 10 minute look next week help?',
  },
];

beforeAll(async () => {
  app = await startApi();
});

beforeEach(async () => {
  await clearDatabase();
  await seedSettings();
  await MessageTemplate.insertMany(TEMPLATES.map((template) => ({ ...template, workspaceId: currentWorkspaceId() })));
  ({ agent } = await login(app));
});

const regenerate = (id, body) =>
  agent.post(`/api/leads/${id}/regenerate`).send(body);

describe('POST /leads/:id/regenerate', () => {
  it('generates and saves a template draft', async () => {
    const lead = await makeLead({ name: 'Al Noor Construction' });

    const response = await regenerate(lead._id, { channel: 'email', kind: 'first', step: 0 });

    expect(response.status).toBe(201);
    const { message } = response.body.data;
    expect(message.status).toBe('draft');
    expect(message.generatedBy).toBe('template');
    expect(message.variant).toBe('A');
    expect(message.subject).toBe('A quick note for Al Noor Construction');
    expect(message.body).toContain('Al Noor Construction');
    expect(message.body).not.toContain('{{');
    expect(message.templateId).toBeTruthy();

    const saved = await Message.findById(message._id);
    expect(saved.body).toBe(message.body);
  });

  it('leaves exactly one active draft per lead, channel, kind and step', async () => {
    const lead = await makeLead();

    const first = await regenerate(lead._id, { channel: 'email', kind: 'first', step: 0 });
    const second = await regenerate(lead._id, { channel: 'email', kind: 'first', step: 0 });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.data.message._id).not.toBe(first.body.data.message._id);

    const all = await Message.find({ leadId: lead._id, channel: 'email', kind: 'first', step: 0 });
    expect(all).toHaveLength(2);
    const active = all.filter((message) => message.status === 'draft');
    expect(active).toHaveLength(1);
    expect(active[0]._id.toString()).toBe(second.body.data.message._id);
    expect(all.find((message) => message.status === 'superseded')._id.toString()).toBe(
      first.body.data.message._id,
    );
  });

  it('answers 422 with a clear message when no template exists', async () => {
    const lead = await makeLead();
    const response = await regenerate(lead._id, { channel: 'linkedin', kind: 'first', step: 0 });

    expect(response.status).toBe(422);
    expect(response.body.message).toContain('No active linkedin first template');
    expect(await Message.countDocuments()).toBe(0);
  });

  it('answers 422 instead of saving a draft that fails a guardrail', async () => {
    await MessageTemplate.create({
      workspaceId: currentWorkspaceId(),
      name: 'Bad LinkedIn',
      channel: 'linkedin',
      kind: 'first',
      step: 0,
      variant: 'A',
      body: 'We guarantee payroll compliance for {{industry}} teams. Can we talk?',
    });
    const lead = await makeLead();

    const response = await regenerate(lead._id, { channel: 'linkedin', kind: 'first', step: 0 });
    expect(response.status).toBe(422);
    expect(response.body.message).toContain('cannot be used');
    expect(await Message.countDocuments()).toBe(0);
  });

  it('hides an opted-out lead', async () => {
    const lead = await makeLead({ optedOut: true, stage: 'do_not_contact' });
    const response = await regenerate(lead._id, { channel: 'email', kind: 'first', step: 0 });
    expect(response.status).toBe(404);
  });

  it('validates the body', async () => {
    const lead = await makeLead();
    const response = await regenerate(lead._id, { channel: 'pigeon', kind: 'first', step: 0 });
    expect(response.status).toBe(400);
  });
});
