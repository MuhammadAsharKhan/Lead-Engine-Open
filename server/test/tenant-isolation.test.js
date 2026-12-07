import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Lead, Workspace } from '@lead-engine/shared';
import {
  clearDatabase,
  currentWorkspaceId,
  login,
  makeLead,
  makeMessage,
  seedSettings,
  startApi,
} from './support.js';

let app;

beforeAll(async () => {
  app = await startApi();
});

beforeEach(async () => {
  await clearDatabase();
  await seedSettings();
});

/** Signs in a second account, which provisions its own workspace on the first request. */
async function secondTenant() {
  const { agent } = await login(app, {
    uid: 'tenant-b',
    email: 'owner@tenant-b.test',
    name: 'Owner B',
  });
  const me = await agent.get('/api/auth/me');
  expect(me.status).toBe(200);
  return { agent, workspaceId: me.body.data.workspace.id };
}

describe('tenant isolation', () => {
  it('answers 404 on every lead and message route of another workspace', async () => {
    const tenantA = String(currentWorkspaceId());
    const lead = await makeLead();
    const message = await makeMessage(lead);

    const { agent: agentB, workspaceId: tenantB } = await secondTenant();
    expect(tenantB).not.toBe(tenantA);

    const id = String(lead._id);
    const attempts = [
      ['read the lead', agentB.get(`/api/leads/${id}`)],
      ['edit the lead', agentB.patch(`/api/leads/${id}`).send({ notes: 'stolen' })],
      ['move the lead stage', agentB.post(`/api/leads/${id}/stage`).send({ stage: 'won' })],
      ['delete the lead', agentB.delete(`/api/leads/${id}`)],
      [
        'draft a message on the lead',
        agentB
          .post('/api/messages')
          .send({ leadId: id, channel: 'email', kind: 'first', step: 0, body: 'Hello there' }),
      ],
      ['send the lead message', agentB.post(`/api/messages/${message._id}/sent`).send({})],
      [
        'log a reply on the lead message',
        agentB.post(`/api/messages/${message._id}/reply`).send({ replyType: 'positive' }),
      ],
    ];

    for (const [action, call] of attempts) {
      const response = await call;
      expect(response.status, action).toBe(404);
    }

    // The list, the message list and the cockpit are all empty for the second workspace.
    const listB = await agentB.get('/api/leads');
    expect(listB.status).toBe(200);
    expect(listB.body.data.leads).toHaveLength(0);
    const messagesB = await agentB.get('/api/messages');
    expect(messagesB.body.data.messages).toHaveLength(0);

    // The data is untouched and still readable by its own workspace.
    const { agent: agentA } = await login(app);
    const readA = await agentA.get(`/api/leads/${id}`);
    expect(readA.status).toBe(200);
    expect(readA.body.data.lead.notes).toBeUndefined();
    expect(readA.body.data.lead.stage).toBe('new');
    expect(await Lead.countDocuments({ workspaceId: tenantA })).toBe(1);
    expect(await Lead.countDocuments({ workspaceId: tenantB })).toBe(0);
  });

  it('renames only the workspace of the token', async () => {
    const tenantA = String(currentWorkspaceId());

    const { agent: agentB, workspaceId: tenantB } = await secondTenant();

    const renamed = await agentB.patch('/api/workspace').send({ name: 'Workspace B' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.data.workspace).toEqual({ id: tenantB, name: 'Workspace B' });

    expect((await Workspace.findById(tenantA)).name).toBe('Test workspace');
    expect((await Workspace.findById(tenantB)).name).toBe('Workspace B');
  });
});
