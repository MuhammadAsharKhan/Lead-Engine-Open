import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Activity, Task } from '@lead-engine/shared';
import { calcomSignature } from '../src/services/calcomService.js';
import { clearDatabase, currentWorkspaceId, makeLead, seedSettings, startApi } from './support.js';

const webhookUrl = () => `/api/webhooks/calcom?workspace=${currentWorkspaceId()}`;

let app;
const SECRET = 'cal-test-secret';

const BOOKING = {
  triggerEvent: 'BOOKING_CREATED',
  payload: {
    uid: 'booking-uid-1',
    title: 'Intro call',
    startTime: '2026-04-02T09:00:00.000Z',
    attendees: [{ email: 'Book@Test-Company.com', name: 'Booking Person' }],
  },
};

function signed(body, secret = SECRET) {
  const raw = JSON.stringify(body);
  return { raw, signature: calcomSignature(raw, secret) };
}

beforeAll(async () => {
  app = await startApi();
});

beforeEach(async () => {
  await clearDatabase();
  await seedSettings();
  process.env.CALCOM_WEBHOOK_SECRET = SECRET;
});

describe('POST /api/webhooks/calcom', () => {
  it('moves a matched lead to demo_booked with a demo task and activity', async () => {
    const lead = await makeLead({ stage: 'contacted' });
    lead.emails = [{ address: 'book@test-company.com', type: 'generic', mxOk: true, verified: 'valid' }];
    await lead.save();

    const { raw, signature } = signed(BOOKING);
    const response = await request(app)
      .post(webhookUrl())
      .set('content-type', 'application/json')
      .set('x-cal-signature-256', signature)
      .send(raw);

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ matched: true, stage: 'demo_booked', alerted: false });

    const updated = await lead.constructor.findById(lead._id);
    expect(updated.stage).toBe('demo_booked');

    const task = await Task.findOne({ leadId: lead._id, kind: 'demo' });
    expect(task).toBeTruthy();
    expect(task.dueAt.toISOString()).toBe('2026-04-02T09:00:00.000Z');
    expect(task.ruleId).toBe('calcom-booking');

    const activity = await Activity.findOne({ leadId: lead._id, type: 'demo' });
    expect(activity.summary).toContain('2026-04-02');
    expect(await Activity.countDocuments({ leadId: lead._id, type: 'stage_change' })).toBe(1);
  });

  it('is idempotent when Cal.com retries the delivery', async () => {
    const lead = await makeLead({ stage: 'new' });
    lead.emails = [{ address: 'book@test-company.com', type: 'generic', mxOk: true, verified: 'valid' }];
    await lead.save();

    const { raw, signature } = signed(BOOKING);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await request(app)
        .post(webhookUrl())
        .set('content-type', 'application/json')
        .set('x-cal-signature-256', signature)
        .send(raw);
      expect(response.status).toBe(200);
    }

    expect(await Task.countDocuments({ leadId: lead._id, kind: 'demo' })).toBe(1);
    expect(await Activity.countDocuments({ leadId: lead._id, type: 'demo' })).toBe(1);
  });

  it('answers unmatched bookings without changing anything', async () => {
    const lead = await makeLead({ stage: 'new' });
    const { raw, signature } = signed(BOOKING);
    const response = await request(app)
      .post(webhookUrl())
      .set('content-type', 'application/json')
      .set('x-cal-signature-256', signature)
      .send(raw);

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ matched: false, alerted: false });
    expect((await lead.constructor.findById(lead._id)).stage).toBe('new');
    expect(await Task.countDocuments()).toBe(0);
  });

  it('rejects a bad signature and an unsigned body', async () => {
    const { raw } = signed(BOOKING, 'the-wrong-secret');
    const bad = await request(app)
      .post(webhookUrl())
      .set('content-type', 'application/json')
      .set('x-cal-signature-256', calcomSignature(raw, 'another-secret'))
      .send(raw);
    expect(bad.status).toBe(401);

    const unsigned = await request(app)
      .post(webhookUrl())
      .set('content-type', 'application/json')
      .send(JSON.stringify(BOOKING));
    expect(unsigned.status).toBe(401);
  });

  it('refuses to run when no secret is configured', async () => {
    delete process.env.CALCOM_WEBHOOK_SECRET;
    const { raw, signature } = signed(BOOKING);
    const response = await request(app)
      .post(webhookUrl())
      .set('content-type', 'application/json')
      .set('x-cal-signature-256', signature)
      .send(raw);
    expect(response.status).toBe(503);
  });

  it('rejects a signed body that is not a booking', async () => {
    const { raw, signature } = signed({ triggerEvent: 'BOOKING_CREATED', payload: { title: 'No attendees' } });
    const response = await request(app)
      .post(webhookUrl())
      .set('content-type', 'application/json')
      .set('x-cal-signature-256', signature)
      .send(raw);
    expect(response.status).toBe(400);
  });
});
