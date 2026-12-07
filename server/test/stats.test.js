import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Activity, Message, MessageTemplate } from '@lead-engine/shared';
import { clearDatabase, currentWorkspaceId, login, makeLead, seedSettings, startApi } from './support.js';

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

async function sentFirst(lead, { sentAt, templateId, variant, channel = 'email' }) {
  return Message.create({
    workspaceId: lead.workspaceId,
    leadId: lead._id,
    channel,
    kind: 'first',
    step: 0,
    templateId,
    variant,
    body: 'Hello, a note about attendance and leave.',
    status: 'sent',
    sentAt,
  });
}

async function moveAt(lead, to, at) {
  await Activity.create({
    workspaceId: lead.workspaceId,
    leadId: lead._id,
    type: 'stage_change',
    summary: `-> ${to}`,
    at,
    meta: { from: 'new', to },
  });
}

/**
 * Hand calculation for the seeded cohort (first messages 1-4 March 2026):
 *   cohort 4, replied 2 -> 0.5, demo reached 2 -> 0.5, demo_done 1, won 1 -> close 1.0,
 *   avg days to close = 11 March 12:00 - 1 March 00:00 = 10.5 days.
 */
describe('GET /stats', () => {
  it('matches the hand-calculated totals and groups', async () => {
    const [templateA, templateB] = await MessageTemplate.insertMany(
      [
        { name: 'Email first A', channel: 'email', kind: 'first', step: 0, variant: 'A', body: 'x', active: true },
        { name: 'Email first B', channel: 'email', kind: 'first', step: 0, variant: 'B', body: 'x', active: true },
      ].map((template) => ({ ...template, workspaceId: currentWorkspaceId() })),
    );

    const won = await makeLead({
      name: 'Won Co',
      country: 'AE',
      industry: 'construction',
      stage: 'won',
      firstContactedAt: new Date('2026-03-01T00:00:00Z'),
    });
    const replied = await makeLead({
      name: 'Replied Co',
      country: 'AE',
      industry: 'clinics',
      stage: 'replied',
      firstContactedAt: new Date('2026-03-02T00:00:00Z'),
    });
    const quiet = await makeLead({
      name: 'Quiet Co',
      country: 'SA',
      industry: 'construction',
      stage: 'contacted',
      firstContactedAt: new Date('2026-03-03T00:00:00Z'),
    });
    const booked = await makeLead({
      name: 'Booked Co',
      country: 'SA',
      industry: 'construction',
      stage: 'demo_booked',
      firstContactedAt: new Date('2026-03-04T00:00:00Z'),
    });
    const outside = await makeLead({ name: 'Outside Co', country: 'AE', stage: 'replied' });

    await sentFirst(won, { sentAt: new Date('2026-03-01T09:00:00Z'), templateId: templateA._id, variant: 'A' });
    await sentFirst(replied, { sentAt: new Date('2026-03-02T09:00:00Z'), templateId: templateA._id, variant: 'A' });
    await sentFirst(quiet, { sentAt: new Date('2026-03-03T09:00:00Z'), templateId: templateA._id, variant: 'B' });
    await sentFirst(booked, { sentAt: new Date('2026-03-04T09:00:00Z'), templateId: templateB._id, variant: 'A' });
    await sentFirst(outside, { sentAt: new Date('2026-02-01T09:00:00Z'), templateId: templateA._id, variant: 'A' });

    await Message.create({
      workspaceId: replied.workspaceId,
      leadId: replied._id,
      channel: 'email',
      kind: 'first',
      step: 0,
      body: 'reply',
      status: 'sent',
      sentAt: new Date('2026-03-02T09:00:00Z'),
      replyType: 'question',
      repliedAt: new Date('2026-03-02T12:00:00Z'),
    });
    await moveAt(won, 'demo_booked', new Date('2026-03-03T12:00:00Z'));
    await moveAt(won, 'demo_done', new Date('2026-03-05T12:00:00Z'));
    await moveAt(won, 'won', new Date('2026-03-11T12:00:00Z'));
    await moveAt(booked, 'demo_booked', new Date('2026-03-05T12:00:00Z'));

    // A won lead necessarily replied; mark the first message so the cohort sees it.
    await Message.updateOne(
      { workspaceId: won.workspaceId, leadId: won._id },
      { $set: { replyType: 'positive', repliedAt: new Date('2026-03-02T12:00:00Z') } },
    );

    const response = await agent
      .get('/api/stats?from=2026-03-01&to=2026-04-01&groupBy=country')
      ;

    expect(response.status).toBe(200);
    const data = response.body.data;
    expect(data.totals).toMatchObject({
      messages: 4,
      replied: 2,
      demoBooked: 2,
      demoDone: 1,
      won: 1,
      replyRate: 0.5,
      demoRate: 0.5,
      closeRate: 1,
      avgDaysToClose: 10.5,
      enoughData: false,
    });
    expect(data.groups.map((group) => group.key)).toEqual(['AE', 'SA']);
    expect(data.groups.find((group) => group.key === 'AE')).toMatchObject({
      messages: 2,
      replied: 2,
      replyRate: 1,
      demoBooked: 1,
      demoDone: 1,
      won: 1,
      closeRate: 1,
    });

    const byTemplate = await agent
      .get('/api/stats?from=2026-03-01&to=2026-04-01&groupBy=template')
      ;
    expect(byTemplate.body.data.groups.map((group) => group.key).sort()).toEqual([
      'Email first A',
      'Email first B',
    ]);

    const byVariant = await agent
      .get('/api/stats?from=2026-03-01&to=2026-04-01&groupBy=variant')
      ;
    expect(byVariant.body.data.groups.find((group) => group.key === 'B')).toMatchObject({ messages: 1 });
  });

  it('rejects a backwards range and an unknown group', async () => {
    const backwards = await agent
      .get('/api/stats?from=2026-04-01&to=2026-03-01')
      ;
    expect(backwards.status).toBe(400);

    const unknown = await agent.get('/api/stats?groupBy=planets');
    expect(unknown.status).toBe(400);
  });

  it('returns empty totals for a range with no sent first messages', async () => {
    const response = await agent.get('/api/stats?from=2027-01-01&to=2027-02-01');
    expect(response.body.data.totals).toMatchObject({ messages: 0, replied: 0, replyRate: null });
    expect(response.body.data.groups).toEqual([]);
  });
});
