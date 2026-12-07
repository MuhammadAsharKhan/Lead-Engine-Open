import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearDatabase, login, makeLead, seedSettings, startApi } from './support.js';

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

describe('bad input never becomes a 500', () => {
  it('rejects an empty lead body with 400', async () => {
    const response = await agent.post('/api/leads').send({});
    expect(response.status).toBe(400);
    expect(response.body.problems[0].path).toBe('name');
  });

  it('rejects a lead name of the wrong type with 400', async () => {
    const response = await agent.post('/api/leads').send({ name: 42 });
    expect(response.status).toBe(400);
  });

  it('rejects an invalid email with 400', async () => {
    const response = await agent
      .post('/api/leads')
      
      .send({ name: 'Bad Email Co', emails: [{ address: 'not-an-email' }] });
    expect(response.status).toBe(400);
  });

  it('rejects an invalid id with 400', async () => {
    const response = await agent.get('/api/leads/not-an-id');
    expect(response.status).toBe(400);
  });

  it('answers 404 for a valid but unknown id', async () => {
    const response = await agent.get('/api/leads/000000000000000000000000');
    expect(response.status).toBe(404);
  });

  it('answers 404 when marking an unknown message sent', async () => {
    const response = await agent
      .post('/api/messages/000000000000000000000000/sent')
      
      .send({});
    expect(response.status).toBe(404);
  });

  it('rejects an unknown queue mode with 400', async () => {
    const response = await agent.get('/api/cockpit/queue?mode=everything&channel=email');
    expect(response.status).toBe(400);
  });

  it('rejects an unknown channel with 400', async () => {
    const response = await agent.get('/api/cockpit/queue?mode=new&channel=pigeon');
    expect(response.status).toBe(400);
  });

  it('rejects a template without a body with 400', async () => {
    const response = await agent
      .post('/api/templates')
      
      .send({ name: 'Incomplete', channel: 'email', kind: 'first' });
    expect(response.status).toBe(400);
  });

  it('rejects a negative cap with 400', async () => {
    const response = await agent
      .patch('/api/settings')
      
      .send({ dailyCaps: { email: -5 } });
    expect(response.status).toBe(400);
  });

  it('rejects malformed JSON with 400', async () => {
    const response = await agent
      .post('/api/leads')
      
      .set('Content-Type', 'application/json')
      .send('{"name": ');
    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
  });

  it('answers 404 for an unknown route', async () => {
    const response = await agent.get('/api/does-not-exist');
    expect(response.status).toBe(404);
  });

  it('answers a clear 422 when regenerate has no template to use', async () => {
    const lead = await makeLead();
    const response = await agent
      .post(`/api/leads/${lead._id}/regenerate`)
      
      .send({ channel: 'email', kind: 'first', step: 0 });
    expect(response.status).toBe(422);
    expect(response.body.message).toContain('No active email first template');
  });

  it('rejects a regenerate body with a bad kind with 400', async () => {
    const lead = await makeLead();
    const response = await agent
      .post(`/api/leads/${lead._id}/regenerate`)
      
      .send({ channel: 'email', kind: 'second', step: 0 });
    expect(response.status).toBe(400);
  });

  it('rejects a reply type outside the table with 400', async () => {
    const lead = await makeLead();
    const message = await agent
      .post('/api/messages')
      
      .send({ leadId: String(lead._id), channel: 'email', kind: 'first', step: 0, body: 'Hello.' });
    const response = await agent
      .post(`/api/messages/${message.body.data.message._id}/reply`)
      
      .send({ replyType: 'maybe' });
    expect(response.status).toBe(400);
  });
});
