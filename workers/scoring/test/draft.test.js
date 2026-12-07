import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Lead, Message, MessageTemplate } from '@lead-engine/shared';
import { buildDraftMessage, generateDraft } from '../src/draft.js';
import { pickTemplate, renderBody } from '../src/templates.js';
import { plainLead, settings, templateFixtures } from './fixtures.js';

let mongo;
const workspaceId = new mongoose.Types.ObjectId();

beforeAll(async () => {
  mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
  process.env.WORKSPACE_ID = String(workspaceId);
  await mongoose.connect(mongo.getUri());
}, 180000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

beforeEach(async () => {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
  await MessageTemplate.insertMany(templateFixtures.map((template) => ({ ...template, workspaceId })));
});

async function makeLead(overrides = {}) {
  return Lead.create({ workspaceId, ...plainLead, ...overrides });
}

describe('template selection', () => {
  it('prefers the most specific template and falls back to a generic one', () => {
    const generic = { name: 'Generic', channel: 'email', kind: 'first', step: 0, active: true };
    const regional = { ...generic, name: 'Regional', region: 'AE' };
    const industry = { ...generic, name: 'Industry', industry: 'construction' };

    expect(pickTemplate([generic, regional, industry], { lead: plainLead, channel: 'email', kind: 'first', step: 0 }))
      .toMatchObject({ name: 'Industry' });
    expect(
      pickTemplate([generic, regional], { lead: { ...plainLead, industry: 'clinics' }, channel: 'email', kind: 'first', step: 0 }),
    ).toMatchObject({ name: 'Regional' });
    expect(
      pickTemplate([generic], { lead: plainLead, channel: 'email', kind: 'first', step: 0 }),
    ).toMatchObject({ name: 'Generic' });
    expect(
      pickTemplate([generic], { lead: plainLead, channel: 'email', kind: 'first', step: 2 }),
    ).toBeNull();
  });

  it('ignores inactive templates and picks the requested language', () => {
    const inactive = { name: 'Off', channel: 'email', kind: 'first', step: 0, active: false };
    const arabic = { name: 'Arabic', channel: 'email', kind: 'first', step: 0, active: true, language: 'ar' };
    const english = { name: 'English', channel: 'email', kind: 'first', step: 0, active: true };
    expect(pickTemplate([inactive], { lead: plainLead, channel: 'email', kind: 'first', step: 0 })).toBeNull();
    expect(pickTemplate([arabic, english], { lead: plainLead, channel: 'email', kind: 'first', step: 0 }))
      .toMatchObject({ name: 'English' });
    expect(
      pickTemplate([arabic], { lead: plainLead, channel: 'email', kind: 'first', step: 0, language: 'ar' }),
    ).toMatchObject({ name: 'Arabic' });
  });
});

describe('rendering', () => {
  it('drops the opener line when the opener is empty', () => {
    const body = renderBody('Hi {{name}},\n\n{{opener}}\n\nWe help {{industry}} teams.\n\n{{question}}', {
      lead: plainLead,
      settings,
    });
    expect(body).not.toContain('{{opener}}');
    expect(body).not.toContain('\n\n\n');
    expect(body.startsWith('Hi Al Noor Construction,')).toBe(true);
    expect(body).toContain('We help construction teams.');
  });

  it('keeps the opener when there is one', () => {
    const body = renderBody('Hi {{name}},\n\n{{opener}}\n\nWe help.', { lead: plainLead, settings, opener: 'Lovely branch launch.' });
    expect(body).toContain('Lovely branch launch.');
  });

  it('fills every placeholder the templates use', () => {
    const body = renderBody(
      '{{name}} / {{industry}} / {{city}} / {{productLine}} / {{question}} / {{sender.name}}',
      { lead: plainLead, settings },
    );
    expect(body).toBe(
      'Al Noor Construction / construction / Dubai / attendance, leave, staff records and payslip documents / Would a short call next week work? / Test Sender',
    );
  });
});

describe('generateDraft', () => {
  it('saves one template draft per key and supersedes the old one', async () => {
    const lead = await makeLead();

    const first = await generateDraft(lead, { channel: 'email', settings });
    expect(first.status).toBe('draft');
    expect(first.generatedBy).toBe('template');
    expect(first.variant).toBe('A');
    expect(first.subject).toBe('A quick note for Al Noor Construction');
    expect(first.subjectAlternatives).toEqual(['Al Noor Construction: attendance and payslips in one place']);
    expect(first.needsHumanReview).toBe(false);

    const second = await generateDraft(lead, { channel: 'email', settings });
    const drafts = await Message.find({ leadId: lead._id, channel: 'email', kind: 'first', step: 0 });
    expect(drafts).toHaveLength(2);
    expect(drafts.filter((draft) => draft.status === 'draft')).toHaveLength(1);
    expect(drafts.find((draft) => draft.status === 'superseded')._id.toString()).toBe(first._id.toString());
    expect(second.status).toBe('draft');
  });

  it('produces a valid draft on every channel', async () => {
    const lead = await makeLead();
    for (const channel of ['whatsapp', 'email', 'linkedin']) {
      const draft = await generateDraft(lead, { channel, settings });
      expect(draft.body).toContain('attendance');
      expect(draft.body).not.toContain('{{');
    }
  });

  it('refuses a template that fails a guardrail and saves nothing', async () => {
    await MessageTemplate.create({
      workspaceId,
      name: 'Bad email',
      channel: 'email',
      kind: 'followup',
      step: 1,
      variant: 'A',
      body: 'We guarantee payroll compliance for {{industry}} teams. Can we talk?',
    });
    const lead = await makeLead();

    await expect(generateDraft(lead, { channel: 'email', kind: 'followup', step: 1, settings })).rejects.toThrow(
      /cannot be used/,
    );
    expect(await Message.countDocuments()).toBe(0);
  });

  it('refuses an opted-out lead', async () => {
    const lead = await makeLead({ optedOut: true, stage: 'do_not_contact' });
    await expect(generateDraft(lead, { channel: 'email', settings })).rejects.toThrow(/opted out/);
  });

  it('explains when no template exists', async () => {
    const lead = await makeLead();
    await expect(
      generateDraft(lead, { channel: 'email', kind: 'followup', step: 3, settings }),
    ).rejects.toThrow(/No active email followup template for step 3/);
  });

  it('falls back to the only template language and flags it for review', async () => {
    await MessageTemplate.deleteMany({ channel: 'linkedin' });
    await MessageTemplate.create({
      workspaceId,
      name: 'Arabic first',
      channel: 'linkedin',
      kind: 'first',
      step: 0,
      variant: 'A',
      language: 'ar',
      body: 'مرحبا {{name}}. نساعد الفرق على إدارة الحضور والإجازات. هل نتحدث؟',
    });
    const lead = await makeLead();

    const draft = await generateDraft(lead, { channel: 'linkedin', settings });
    expect(draft.language).toBe('ar');
    expect(draft.needsHumanReview).toBe(true);
  });

  it('marks an Arabic template for human review', () => {
    const arabic = [
      {
        name: 'Arabic first',
        channel: 'linkedin',
        kind: 'first',
        step: 0,
        variant: 'A',
        language: 'ar',
        active: true,
        body: 'مرحبا {{name}}. نساعد الفرق على إدارة الحضور والإجازات. هل نتحدث؟',
      },
    ];
    const built = buildDraftMessage({ lead: plainLead, templates: arabic, settings, channel: 'linkedin', language: 'ar' });
    expect(built.message.language).toBe('ar');
    expect(built.message.needsHumanReview).toBe(true);
  });
});

describe('buildDraftMessage', () => {
  it('builds without saving, so the evaluation can run on plain leads', () => {
    const built = buildDraftMessage({ lead: plainLead, templates: templateFixtures, settings, channel: 'linkedin' });
    expect(built.message.body).toContain('Al Noor Construction');
    expect(built.template.name).toBe('LinkedIn first message A');
  });
});
