import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import { clearDatabase, login, makeLead, seedSettings, startApi } from './support.js';

let app;
let agent;

const ID = '6afc00000000000000000000';

const PROTECTED = [
  ['get', '/api/leads'],
  ['get', `/api/leads/${ID}`],
  ['get', '/api/leads/export'],
  ['get', '/api/messages'],
  ['get', '/api/tasks'],
  ['get', '/api/templates'],
  ['get', '/api/settings'],
  ['patch', '/api/workspace'],
  ['get', '/api/optouts'],
  ['get', '/api/cockpit/queue'],
  ['get', '/api/cockpit/counters'],
  ['get', '/api/today'],
  ['get', '/api/stats'],
  ['post', '/api/leads'],
  ['post', `/api/leads/${ID}/stage`],
  ['post', `/api/leads/${ID}/snooze`],
  ['post', `/api/leads/${ID}/skip`],
  ['post', `/api/leads/${ID}/regenerate`],
  ['post', '/api/leads/merge'],
  ['post', '/api/leads/import'],
  ['post', '/api/messages'],
  ['post', `/api/messages/${ID}/sent`],
  ['post', `/api/messages/${ID}/reply`],
  ['post', `/api/messages/${ID}/edit-copy`],
  ['post', `/api/activities/${ID}/undo`],
  ['post', '/api/emails/bounced'],
  ['post', '/api/optouts'],
  ['post', '/api/cockpit/override'],
  ['post', '/api/templates'],
  ['post', '/api/admin/backup'],
  ['patch', `/api/leads/${ID}`],
  ['patch', `/api/messages/${ID}`],
  ['patch', `/api/tasks/${ID}`],
  ['patch', `/api/templates/${ID}`],
  ['patch', '/api/settings'],
  ['delete', `/api/leads/${ID}`],
];

beforeAll(async () => {
  app = await startApi();
});

beforeEach(async () => {
  await clearDatabase();
  await seedSettings();
  ({ agent } = await login(app));
});

describe('route protection', () => {
  it('refuses every protected route without a session', async () => {
    for (const [method, path] of PROTECTED) {
      const response = await request(app)[method](path).send({});
      expect(response.status, `${method.toUpperCase()} ${path}`).toBe(401);
    }
  });

  it('refuses every protected route with a forged Bearer token', async () => {
    for (const [method, path] of PROTECTED) {
      const response = await request(app)
        [method](path)
        .set('Authorization', 'Bearer not-a-firebase-token')
        .send({});
      expect(response.status, `${method.toUpperCase()} ${path}`).toBe(401);
    }
  });

  it('rejects operator objects in query strings', async () => {
    for (const query of ['q[$ne]=x', 'stage[$ne]=new', 'limit[$gt]=1', 'country[$regex]=.*']) {
      const response = await agent.get(`/api/leads?${query}`);
      expect(response.status, query).toBe(400);
    }
    const stats = await agent.get('/api/stats?from[$ne]=2026-01-01');
    expect(stats.status).toBe(400);
  });

  it('rejects operator objects in the template filters', async () => {
    const response = await agent.get('/api/templates?channel[$ne]=email&kind[$ne]=first');
    expect(response.status).toBe(400);
  });

  it('rejects operator objects in bodies', async () => {
    const response = await agent
      .post('/api/leads')
      
      .send({ name: { $ne: null } });
    expect(response.status).toBe(400);
  });
});

describe('bad input never crashes the API', () => {
  const cases = [
    ['get', '/api/leads/not-an-id', undefined],
    ['delete', '/api/leads/not-an-id', undefined],
    ['post', '/api/leads', { name: '' }],
    ['post', '/api/leads', { name: 'X', country: 'AE1' }],
    ['patch', '/api/settings', { dailyCaps: { email: -1 } }],
    ['get', '/api/stats?from=not-a-date', undefined],
    ['get', '/api/leads?limit=abc', undefined],
    ['post', '/api/leads/merge', { leadId: 'x', mergeLeadId: 'y' }],
    ['post', `/api/messages/${ID}/sent`, {}],
    ['get', '/api/nope', undefined],
  ];

  it('answers 4xx, never 5xx', async () => {
    for (const [method, path, body] of cases) {
      const call = agent[method](path);
      const response = body === undefined ? await call : await call.send(body);
      expect(response.status, `${method} ${path}`).toBeGreaterThanOrEqual(400);
      expect(response.status, `${method} ${path}`).toBeLessThan(500);
    }
  });

  it('answers 400 for malformed JSON and 413 for an oversized body', async () => {
    const malformed = await agent
      .post('/api/leads')
      
      .set('content-type', 'application/json')
      .send('{"name": ');
    expect(malformed.status).toBe(400);

    const oversized = await agent
      .post('/api/leads/import')
      
      .send({ csv: 'a'.repeat(1_200_000) });
    expect(oversized.status).toBe(413);
  });

  it('refuses an import with more than 5000 rows', async () => {
    const rows = ['name'];
    for (let index = 0; index < 5001; index += 1) rows.push(`Company ${index}`);
    const response = await agent
      .post('/api/leads/import')
      
      .send({ csv: rows.join('\n') });
    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/5000/);
  });
});

describe('health', () => {
  it('reports the database as up', async () => {
    const response = await request(app).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ status: 'ok', database: 'up' });
  });

  it('answers 503 when the database is not connected', async () => {
    const spy = vi.spyOn(mongoose.connection, 'readyState', 'get').mockReturnValue(0);
    const response = await request(app).get('/api/health');
    spy.mockRestore();

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({ success: false, data: { status: 'degraded', database: 'down' } });
  });
});

describe('opt-outs', () => {
  it('hide a lead from the list and the queue as soon as it is opted out', async () => {
    const lead = await makeLead();
    const opted = await agent
      .post(`/api/leads/${lead._id}/stage`)
      
      .send({ stage: 'do_not_contact' });
    expect(opted.status).toBe(200);

    const list = await agent.get('/api/leads');
    expect(list.body.data.leads).toHaveLength(0);
    const queue = await agent.get('/api/cockpit/queue?channel=email');
    expect(queue.body.data.items).toHaveLength(0);
  });
});
