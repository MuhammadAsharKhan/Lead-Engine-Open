import mongoose from 'mongoose';
import request from 'supertest';
import { inject } from 'vitest';
import { Lead, Message, MessageTemplate, Setting } from '@lead-engine/shared';
import { createApp } from '../src/app.js';
import { connectDatabase } from '../src/db.js';
import { ensureWorkspace } from '../src/services/workspaceService.js';

const ZONES = {
  AE: 'Asia/Dubai',
  SA: 'Asia/Riyadh',
  QA: 'Asia/Qatar',
  KW: 'Asia/Kuwait',
  OM: 'Asia/Muscat',
  BH: 'Asia/Bahrain',
  IN: 'Asia/Kolkata',
  PK: 'Asia/Karachi',
  EG: 'Africa/Cairo',
  GB: 'Europe/London',
  US: 'America/Chicago',
};

function merge(base, extra) {
  if (!extra) return base;
  const out = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    const bothObjects =
      value && typeof value === 'object' && !Array.isArray(value) && base[key] && typeof base[key] === 'object';
    out[key] = bothObjects && !Array.isArray(base[key]) ? merge(base[key], value) : value;
  }
  return out;
}

/** Sets the test environment, connects to the shared in-memory database and builds the app. */
export async function startApi() {
  process.env.NODE_ENV = 'test';
  process.env.FIREBASE_PROJECT_ID = 'test-project';
  process.env.DASHBOARD_ORIGIN = 'http://localhost:5173';

  await connectDatabase(inject('mongoUri'));
  // Build the unique indexes before the first request: a duplicate-domain test must not
  // depend on mongoose having finished that work in the background.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  return createApp({ verifyIdToken: verifyTestToken });
}

export async function clearDatabase() {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}

/** The workspace every fixture of the current test belongs to. */
let workspaceId = null;

/** Creates (or reuses) the workspace and owner the session logs into. */
export async function seedWorkspace() {
  const { workspace, user } = await ensureWorkspace({
    name: 'Test workspace',
    ownerEmail: 'owner@test.local',
    ownerFirebaseUid: 'test-owner',
    ownerName: 'Test Owner',
  });
  workspaceId = workspace._id;
  return { workspace, user };
}

/** The workspace of the fixtures seeded by `seedSettings`. */
export function currentWorkspaceId() {
  if (!workspaceId) throw new Error('Call seedSettings or seedWorkspace before building fixtures');
  return workspaceId;
}

export async function seedSettings(overrides = {}) {
  const { workspace } = await seedWorkspace();
  const base = {
    sender: {
      name: 'Test Sender',
      company: 'Lead Engine',
      email: 'sender@example.com',
      postalAddress: '1 Test Street, Dubai',
      optOutLine: 'Reply STOP to opt out.',
      bookingUrl: '',
      websiteUrl: '',
    },
    dailyCaps: { whatsapp: 40, email: 40, linkedin: 20 },
    defaultTz: 'Asia/Dubai',
    sendWindow: { start: '00:00', end: '23:59' },
    countryConfig: Object.keys(ZONES).map((country) => ({
      country,
      tz: ZONES[country],
      workingDays: [0, 1, 2, 3, 4, 5, 6],
    })),
    priorityCountries: ['AE', 'SA'],
    followUpDays: [3, 7, 14],
    linkedinNoteLimit: 200,
    undoSeconds: 30,
    minDaysBetweenContacts: 0,
    digest: { enabled: false, time: '08:00' },
  };
  return Setting.findOneAndUpdate(
    { workspaceId: workspace._id },
    { $set: merge(base, overrides) },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
}

/** Settings as a plain object, for service-level tests. */
export function settingsObject(overrides = {}) {
  return merge(
    {
      workspaceId: currentWorkspaceId(),
      sender: { name: 'Test Sender', company: 'Lead Engine', email: 'sender@example.com', postalAddress: '1 Test Street' },
      dailyCaps: { whatsapp: 40, email: 40, linkedin: 20 },
      defaultTz: 'Asia/Dubai',
      sendWindow: { start: '00:00', end: '23:59' },
      countryConfig: Object.keys(ZONES).map((country) => ({
        country,
        tz: ZONES[country],
        workingDays: [0, 1, 2, 3, 4, 5, 6],
      })),
      followUpDays: [3, 7, 14],
      undoSeconds: 30,
      minDaysBetweenContacts: 0,
    },
    overrides,
  );
}

/** Test ID tokens carry their claims after a fixed prefix; the injected verifier reads them. */
const TEST_TOKEN_PREFIX = 'test-firebase.';

function firebaseTokenFor({ uid = 'test-owner', email = 'owner@test.local', name = 'Test Owner' } = {}) {
  const claims = Buffer.from(JSON.stringify({ uid, email, name })).toString('base64url');
  return `${TEST_TOKEN_PREFIX}${claims}`;
}

/** Stands in for the Firebase Admin SDK in tests; a real token would not decode here. */
async function verifyTestToken(token) {
  if (typeof token !== 'string' || !token.startsWith(TEST_TOKEN_PREFIX)) {
    throw new Error('invalid test token');
  }
  const claims = JSON.parse(Buffer.from(token.slice(TEST_TOKEN_PREFIX.length), 'base64url').toString('utf8'));
  if (!claims?.uid) throw new Error('invalid test token');
  return claims;
}

function bearerAgent(app, token) {
  const header = `Bearer ${token}`;
  const call = (method) => (path) => request(app)[method](path).set('Authorization', header);
  return {
    get: call('get'),
    post: call('post'),
    put: call('put'),
    patch: call('patch'),
    delete: call('delete'),
  };
}

/** An agent whose every request carries a valid Firebase ID token. */
export function login(app, claims = {}) {
  return { agent: bearerAgent(app, firebaseTokenFor(claims)) };
}

let leadCounter = 0;

export async function makeLead(overrides = {}) {
  leadCounter += 1;
  return Lead.create({
    workspaceId: currentWorkspaceId(),
    name: `Test Company ${leadCounter}`,
    industry: 'construction',
    country: 'AE',
    city: 'Dubai',
    tz: 'Asia/Dubai',
    emails: [{ address: `info${leadCounter}@test-company.com`, type: 'generic', mxOk: true, verified: 'unknown' }],
    phones: [{ e164: `+97150123${String(4000 + leadCounter)}`, type: 'mobile' }],
    source: { type: 'manual', fetchedAt: new Date() },
    stage: 'new',
    ...overrides,
  });
}

/** One first-message template per channel, as the seed leaves the database. */
export async function seedQueueTemplates() {
  const bodies = {
    whatsapp:
      'Hello {{name}}, we help {{industry}} teams in {{city}} keep {{productLine}} in one place. Would a 10 minute look next week help?',
    email:
      'Hi {{name}},\n\nWe help {{industry}} teams in {{city}} keep {{productLine}} in one place.\n\nWould a short call next week work?',
    linkedin: 'Hi {{name}} - we put {{productLine}} in one place for {{industry}} teams. Worth a quick look?',
  };
  const tenant = currentWorkspaceId();
  await MessageTemplate.insertMany(
    Object.entries(bodies).map(([channel, body]) => ({
      workspaceId: tenant,
      name: `Test ${channel} first`,
      channel,
      kind: 'first',
      step: 0,
      variant: 'A',
      body,
      active: true,
    })),
  );
}

export async function makeMessage(lead, overrides = {}) {
  return Message.create({
    workspaceId: lead.workspaceId ?? currentWorkspaceId(),
    leadId: lead._id,
    channel: 'email',
    kind: 'first',
    step: 0,
    body: 'Hello, a short note about attendance and leave.',
    status: 'draft',
    ...overrides,
  });
}
