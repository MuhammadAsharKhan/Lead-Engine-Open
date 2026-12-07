import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MessageTemplate, Setting, User, Workspace } from '@lead-engine/shared';
import { clearDatabase, login, makeLead, seedSettings, startApi } from './support.js';

let app;

beforeAll(async () => {
  app = await startApi();
});

beforeEach(async () => {
  await clearDatabase();
  await seedSettings();
});

describe('Firebase authentication', () => {
  it('serves health without a token', async () => {
    const response = await request(app).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('ok');
  });

  it('answers 401 on protected routes without a Bearer token', async () => {
    const response = await request(app).get('/api/leads');
    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
  });

  it('answers 401 for a malformed Bearer token', async () => {
    const response = await request(app).get('/api/leads').set('Authorization', 'Bearer forged.token.value');
    expect(response.status).toBe(401);
    expect(response.body.message).toMatch(/Invalid or expired Firebase token/);
  });

  it('returns the Firebase user and workspace on /auth/me', async () => {
    const { agent } = await login(app);
    const response = await agent.get('/api/auth/me');
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      authenticated: true,
      user: { email: 'owner@test.local', name: 'Test Owner' },
      role: 'owner',
    });
    expect(response.body.data.workspace.id).toMatch(/^[0-9a-f]{24}$/);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('creates a User and a Workspace for a first-time account', async () => {
    const before = await Workspace.countDocuments();

    const { agent } = await login(app, { uid: 'new-person', email: 'new@example.com', name: 'New Person' });
    const response = await agent.get('/api/auth/me');

    expect(response.status).toBe(200);
    expect(response.body.data.user).toMatchObject({ email: 'new@example.com', name: 'New Person' });
    expect(response.body.data.role).toBe('owner');

    const user = await User.findOne({ firebaseUid: 'new-person' });
    expect(String(user.workspaceId)).toBe(response.body.data.workspace.id);

    const workspace = await Workspace.findById(response.body.data.workspace.id);
    expect(String(workspace.ownerId)).toBe(String(user._id));
    expect(workspace.name).toBe("New Person's workspace");
    expect(response.body.data.workspace).toEqual({
      id: response.body.data.workspace.id,
      name: "New Person's workspace",
    });
    expect(await Workspace.countDocuments()).toBe(before + 1);

    // The new tenant is usable immediately: defaults exist and the template library is full.
    expect(await Setting.exists({ workspaceId: workspace._id })).toBeTruthy();
    expect(await MessageTemplate.countDocuments({ workspaceId: workspace._id })).toBe(13);
    expect(await MessageTemplate.countDocuments({ workspaceId: workspace._id, active: true })).toBe(13);
  });

  it('keeps a first-time account inside its own new workspace', async () => {
    await makeLead({ name: 'Owner only lead' });

    const { agent } = await login(app, { uid: 'isolated', email: 'isolated@example.com' });
    const list = await agent.get('/api/leads');
    expect(list.status).toBe(200);
    expect(list.body.data.leads).toHaveLength(0);
  });
});

describe('AUTH_ALLOWED_DOMAINS', () => {
  afterEach(() => {
    delete process.env.AUTH_ALLOWED_DOMAINS;
  });

  it('refuses a new account from another domain and creates nothing', async () => {
    process.env.AUTH_ALLOWED_DOMAINS = 'acme.com, @partner.test';
    const usersBefore = await User.countDocuments();
    const workspacesBefore = await Workspace.countDocuments();

    const { agent } = await login(app, {
      uid: 'outsider',
      email: 'person@elsewhere.com',
      name: 'Outsider',
    });
    const response = await agent.get('/api/auth/me');

    expect(response.status).toBe(403);
    expect(response.body.message).toBe(
      'This account is not allowed. Ask an admin to allow your email domain.',
    );
    expect(await User.countDocuments()).toBe(usersBefore);
    expect(await Workspace.countDocuments()).toBe(workspacesBefore);
  });

  it('creates a workspace for an approved domain', async () => {
    process.env.AUTH_ALLOWED_DOMAINS = 'acme.com, partner.test';

    const { agent } = await login(app, { uid: 'insider', email: 'person@acme.com', name: 'Insider' });
    const response = await agent.get('/api/auth/me');

    expect(response.status).toBe(200);
    expect(response.body.data.user.email).toBe('person@acme.com');
    expect(Boolean(await User.exists({ firebaseUid: 'insider' }))).toBe(true);
  });

  it('never locks an existing user out when the allowlist changes', async () => {
    process.env.AUTH_ALLOWED_DOMAINS = 'acme.com';

    // The seeded owner is owner@test.local, which is no longer on the list.
    const { agent } = await login(app);
    const response = await agent.get('/api/auth/me');

    expect(response.status).toBe(200);
    expect(response.body.data.user.email).toBe('owner@test.local');
  });
});
