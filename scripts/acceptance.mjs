#!/usr/bin/env node
/**
 * `npm run acceptance` - the end-to-end run described in the README setup section.
 *
 * It uses a throwaway in-memory MongoDB and the loopback mock sites only: no network, no AI key,
 * no Telegram, no real customer data, and nothing is sent anywhere. Every step prints PASS or
 * FAIL with the numbers it checked; exit code 0 means all of them ran.
 */
import crypto from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Activity, Lead, Message, OptOut, Task, checkMessage, loadSettings, usableEmail } from '@lead-engine/shared';
import { generateDraft, scoreLead, scoringConfig } from '@lead-engine/scoring';
import { createApp } from '../server/src/app.js';
import { connectDatabase, disconnectDatabase } from '../server/src/db.js';
import { seedDatabase } from '../server/src/scripts/seed.js';
import { dumpDatabase, restoreCheck } from '../server/src/services/backupService.js';
import { crawlOptions, scraperUserAgent } from '../workers/scraper/src/cli.js';
import { runJob } from '../workers/scraper/src/jobs/index.js';
import { createCsvSource } from '../workers/scraper/src/sources/csv.js';
import { startMockSites } from '../workers/scraper/test/mock-site.js';

const workDir = await mkdtemp(path.join(os.tmpdir(), 'lead-engine-acceptance-'));
const mongo = await MongoMemoryServer.create();
const CAL_SECRET = 'acceptance-calcom-secret';

Object.assign(process.env, {
  NODE_ENV: 'test',
  MONGODB_URI: mongo.getUri(),
  FIREBASE_PROJECT_ID: 'acceptance-project',
  DASHBOARD_ORIGIN: 'http://localhost:5173',
  BACKUP_DIR: path.join(workDir, 'backups'),
  SCRAPER_USER_AGENT: 'LeadEngineBot/1.0 (+https://example.test/bot)',
  AI_API_KEY: '',
  APIFY_TOKEN: '',
  TELEGRAM_BOT_TOKEN: '',
  CALCOM_WEBHOOK_SECRET: CAL_SECRET,
  LOG_LEVEL: 'silent',
});

let passed = 0;
const failures = [];

function check(condition, label, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`PASS  ${label}${detail ? ` — ${detail}` : ''}`);
    return;
  }
  failures.push(label);
  console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function step(name, fn) {
  console.log(`\n— ${name}`);
  try {
    await fn();
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
    console.error(`FAIL  ${name} — ${error.message}`);
  }
}

let mock;
let app;
let agent;
let workspaceId;

// The acceptance run has no Firebase credentials, so it verifies a local token the same way
// the test suite does. Real deployments use the Firebase Admin SDK instead.
const AUTH_HEADER = `Bearer acceptance.${Buffer.from(
  JSON.stringify({ uid: 'owner', email: 'owner@localhost', name: 'Owner' }),
).toString('base64url')}`;

async function verifyIdToken(token) {
  if (typeof token !== 'string' || !token.startsWith('acceptance.')) throw new Error('invalid token');
  return JSON.parse(Buffer.from(token.slice('acceptance.'.length), 'base64url').toString('utf8'));
}

try {
  await connectDatabase(process.env.MONGODB_URI);
  mock = await startMockSites();
  app = createApp({ verifyIdToken });

  await step('Seed the temporary database', async () => {
    const summary = await seedDatabase();
    workspaceId = summary.workspaceId;
    check(summary.leads === 200, 'seed leaves 200 leads', `${summary.leads} leads, ${summary.drafts} drafts`);
    check(summary.templates >= 13, 'seed leaves the template library', `${summary.templates} templates`);
  });

  await step('Authenticate as the owner', async () => {
    agent = request.agent(app);
    const me = await agent.get('/api/auth/me').set('Authorization', AUTH_HEADER);
    assert(me.status === 200, `identity answered ${me.status}`);
    check(me.body.data.workspace?.id === workspaceId, 'the token resolves the seeded workspace');

    const anonymous = await request(app).get('/api/leads');
    check(anonymous.status === 401, 'an anonymous request is refused', `status ${anonymous.status}`);
  });

  await step('Scrape the mock sites twice', async () => {
    const rows = [
      'name,phone,website,city,country,industry',
      ...mock.sites.map(
        (site, index) =>
          `${['Gulf Build Co', 'Al Noor Contracting', 'Emirates Fitout'][index % 3]} ${index + 1},${`+9715${String(10000000 + index)}`},${site.url},Dubai,AE,construction`,
      ),
    ];
    const csvPath = path.join(workDir, 'mock-leads.csv');
    await writeFile(csvPath, rows.join('\n'), 'utf8');

    const settings = await loadSettings(workspaceId);
    const crawl = crawlOptions({ userAgent: scraperUserAgent(), delayMs: 0 });
    const first = await runJob(
      { industry: 'construction', city: 'Dubai', country: 'AE' },
      { source: createCsvSource(csvPath), settings, crawl, workspaceId },
    );
    check(first.counts.found === 30, 'first run reads 30 businesses', `${first.counts.found} found`);
    check(first.counts.new === 30, 'first run adds 30 leads', `${first.counts.new} new`);
    check(first.status === 'done', 'first run finishes cleanly', `status ${first.status}`);

    const second = await runJob(
      { industry: 'construction', city: 'Dubai', country: 'AE' },
      { source: createCsvSource(csvPath), settings, crawl, workspaceId },
    );
    check(second.counts.new === 0, 'second run adds no duplicates', `${second.counts.new} new`);
    check(second.counts.merged === 30, 'second run merges into the first 30', `${second.counts.merged} merged`);

    const total = await Lead.countDocuments({});
    check(total === 230, 'database holds 230 leads after both runs', `${total} leads`);
    const enriched = await Lead.countDocuments({ 'source.type': 'csv', enrichStatus: 'done' });
    check(enriched > 0, 'the crawler enriched the mock sites', `${enriched} enriched`);
  });

  await step('Score every lead', async () => {
    const settings = await loadSettings(workspaceId);
    const config = { ...scoringConfig, priorityCountries: settings.priorityCountries ?? [] };
    const leads = await Lead.find({});
    const updates = [];
    for (const lead of leads) {
      const { score, tier, scoreReasons } = scoreLead(lead, config);
      updates.push({
        updateOne: { filter: { _id: lead._id }, update: { $set: { score, tier, scoreReasons, scoredAt: new Date() } } },
      });
    }
    if (updates.length) await Lead.bulkWrite(updates);
    const tierA = await Lead.countDocuments({ tier: 'A' });
    check(tierA >= 10, 'at least ten tier A leads exist', `${tierA} tier A of ${leads.length}`);
  });

  await step('Personalise ten tier A leads and check every draft', async () => {
    const settings = await loadSettings(workspaceId);
    const candidates = await Lead.find({ tier: 'A', optedOut: { $ne: true } }).sort({ score: -1 }).limit(40);
    const chosen = candidates.filter((lead) => usableEmail(lead)).slice(0, 10);
    assert(chosen.length === 10, `only ${chosen.length} tier A leads had a usable email`);

    let guarded = 0;
    for (const lead of chosen) {
      const draft = await generateDraft(lead, { channel: 'email', settings, useAi: false });
      const result = checkMessage({ message: draft, lead, settings, channel: 'email' });
      assert(result.ok, `${lead.name}: ${result.problems.join(' ')}`);
      guarded += 1;
    }
    check(guarded === 10, 'ten personalised drafts pass the guardrails', `${guarded}/10`);
  });

  await step('Work five leads in the cockpit', async () => {
    const queue = await agent
      .get('/api/cockpit/queue?mode=new&channel=email&limit=5')
      .set('Authorization', AUTH_HEADER);
    assert(queue.status === 200, `queue answered ${queue.status}`);
    const items = queue.body.data.items;
    check(items.length === 5, 'the cockpit returns five leads to work', `${items.length} items`);

    const sentLeads = [];
    for (const item of items) {
      assert(item.draft, `${item.lead.name} has no draft`);
      const sent = await agent
        .post(`/api/messages/${item.draft._id}/sent`)
        .set('Authorization', AUTH_HEADER)
        .send({});
      assert(sent.status === 200, `sending to ${item.lead.name} answered ${sent.status}`);
      sentLeads.push({ lead: sent.body.data.lead, message: sent.body.data.message, tasks: sent.body.data.tasks });
    }
    check(sentLeads[0].tasks.length === 3, 'the first send schedules three follow-ups', `${sentLeads[0].tasks.length} tasks`);
    check(sentLeads[0].lead.stage === 'contacted', 'the first send moves the lead to contacted', sentLeads[0].lead.stage);

    const [replied, opted, bounced, booked, spare] = sentLeads;

    const reply = await agent
      .post(`/api/messages/${replied.message._id}/reply`)
      .set('Authorization', AUTH_HEADER)
      .send({ replyType: 'positive', note: 'Interested, asked for a demo' });
    assert(reply.status === 200, `reply answered ${reply.status}`);
    check(reply.body.data.cancelledTasks >= 3, 'a reply cancels the open follow-ups', `${reply.body.data.cancelledTasks} cancelled`);
    check(reply.body.data.task?.kind === 'demo', 'a positive reply schedules a demo task', reply.body.data.task?.kind ?? 'none');

    const optOut = await agent
      .post(`/api/leads/${opted.lead._id}/stage`)
      .set('Authorization', AUTH_HEADER)
      .send({ stage: 'do_not_contact' });
    assert(optOut.status === 200, `do-not-contact answered ${optOut.status}`);
    const optValues = [
      ...(opted.lead.emails ?? []).map((email) => ({ type: 'email', value: email.address.toLowerCase() })),
      ...(opted.lead.phones ?? []).map((phone) => ({ type: 'phone', value: phone.e164.toLowerCase() })),
      ...(opted.lead.domain ? [{ type: 'domain', value: opted.lead.domain.toLowerCase() }] : []),
    ];
    const optRows = await OptOut.find({ $or: optValues });
    check(optRows.length > 0, 'do-not-contact writes the opt-out rows', `${optRows.length} rows`);

    let refused = false;
    try {
      await generateDraft(await Lead.findById(opted.lead._id), {
        channel: 'email',
        settings: await loadSettings(workspaceId),
      });
    } catch (error) {
      refused = /opted out/i.test(error.message);
    }
    check(refused, 'no new draft is generated for an opted-out lead');

    const optedCsv = path.join(workDir, 'opted-out.csv');
    await writeFile(
      optedCsv,
      `name,phone,city,country,industry\n${opted.lead.name},${opted.lead.phones?.[0]?.e164 ?? '+971500000000'},Dubai,AE,construction`,
      'utf8',
    );
    const before = await Lead.countDocuments({});
    const rescan = await runJob(
      { industry: 'construction', city: 'Dubai', country: 'AE' },
      {
        source: createCsvSource(optedCsv),
        settings: await loadSettings(workspaceId),
        crawl: crawlOptions({ userAgent: scraperUserAgent(), delayMs: 0 }),
        workspaceId,
      },
    );
    const after = await Lead.countDocuments({});
    check(rescan.counts.new === 0 && before === after, 'the scraper refuses to re-add an opted-out business', `${rescan.counts.found} seen, ${rescan.counts.new} added`);

    const bounce = await agent
      .post('/api/emails/bounced')
      .set('Authorization', AUTH_HEADER)
      .send({ leadId: bounced.lead._id, address: bounced.lead.emails[0].address });
    assert(bounce.status === 200, `bounce answered ${bounce.status}`);
    const bouncedAgain = await Lead.findById(bounced.lead._id);
    check(bouncedAgain.emails[0].verified === 'invalid', 'the bounced address is marked invalid', bouncedAgain.emails[0].verified);
    const bounceActivity = await Activity.exists({ leadId: bounced.lead._id, type: 'bounce' });
    check(Boolean(bounceActivity), 'the bounce is on the lead timeline');

    const bookingLead = await Lead.findById(replied.lead._id);
    const webhookBody = JSON.stringify({
      triggerEvent: 'BOOKING_CREATED',
      payload: {
        uid: 'acceptance-booking',
        title: 'Demo call',
        startTime: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        attendees: [{ email: replied.lead.emails[0].address, name: 'Acceptance Owner' }],
      },
    });
    const signature = crypto.createHmac('sha256', CAL_SECRET).update(webhookBody).digest('hex');

    const unsigned = await request(app)
      .post(`/api/webhooks/calcom?workspace=${workspaceId}`)
      .set('content-type', 'application/json')
      .send(webhookBody);
    check(unsigned.status === 401, 'an unsigned booking is refused', `status ${unsigned.status}`);

    const booking = await request(app)
      .post(`/api/webhooks/calcom?workspace=${workspaceId}`)
      .set('content-type', 'application/json')
      .set('x-cal-signature-256', signature)
      .send(webhookBody);
    assert(booking.status === 200, `booking answered ${booking.status}: ${JSON.stringify(booking.body)}`);
    const bookedAgain = await Lead.findById(bookingLead._id);
    check(bookedAgain.stage === 'demo_booked', 'the signed booking moves the right lead to demo booked', bookedAgain.stage);
    const demoTask = await Task.exists({ leadId: bookingLead._id, kind: 'demo', ruleId: 'calcom-booking' });
    const demoActivity = await Activity.exists({ leadId: bookingLead._id, type: 'demo' });
    check(Boolean(demoTask && demoActivity), 'the booking is stored as a task and a timeline entry');

    check(Boolean(spare.message), 'the fifth lead stayed contacted', spare.lead.stage);
  });

  await step('Today and the cockpit agree', async () => {
    const today = await agent.get('/api/today').set('Authorization', AUTH_HEADER);
    const counters = await agent.get('/api/cockpit/counters').set('Authorization', AUTH_HEADER);
    assert(today.status === 200 && counters.status === 200, 'today and counters answered');
    for (const channel of ['email', 'whatsapp', 'linkedin']) {
      check(
        today.body.data.toMessage[channel] === counters.body.data.counters.new[channel].count,
        `Today matches the cockpit for ${channel}`,
        `${today.body.data.toMessage[channel]} to message`,
      );
    }
    check(typeof today.body.data.followUpsDue === 'number', 'Today reports follow-ups due', `${today.body.data.followUpsDue}`);
  });

  await step('Back up and restore into a scratch database', async () => {
    const dump = await dumpDatabase();
    check(Boolean(dump.path), 'a dump file was written', path.basename(dump.path));
    const restore = await restoreCheck({
      sourceConnection: mongoose.connection,
      sourceUri: process.env.MONGODB_URI,
      file: dump.path,
    });
    check(restore.ok, 'the restored counts match the source', restore.message);
    const differing = restore.rows.filter((row) => row.source !== row.restored);
    assert(differing.length === 0, `counts differ: ${JSON.stringify(differing)}`);
  });
} catch (error) {
  failures.push(`fatal: ${error.message}`);
  console.error(`FAIL  fatal — ${error.stack ?? error.message}`);
} finally {
  await mock?.close().catch(() => {});
  await disconnectDatabase().catch(() => {});
  await mongo.stop().catch(() => {});
  await rm(workDir, { recursive: true, force: true }).catch(() => {});
}

console.log(`\n${passed} checks passed, ${failures.length} failed.`);
if (failures.length) {
  console.error(`Acceptance failed: ${failures.join('; ')}`);
  process.exit(1);
}
console.log(
  'Acceptance passed. Not covered here, because it needs a person: the real WhatsApp and email send,\n' +
    'the Telegram digest, Cal.com itself, and the PWA install on a phone.',
);
process.exit(0);
