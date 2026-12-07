import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Workspace } from '@lead-engine/shared';
import { clearDatabase, currentWorkspaceId, login, seedSettings, startApi } from './support.js';

let app;

beforeAll(async () => {
  app = await startApi();
});

beforeEach(async () => {
  await clearDatabase();
  await seedSettings();
});

describe('PATCH /api/workspace', () => {
  it('renames the workspace of the token and returns it from /auth/me', async () => {
    const { agent } = await login(app);

    const saved = await agent.patch('/api/workspace').send({ name: '  Acme Talent  ' });

    expect(saved.status).toBe(200);
    expect(saved.body.data.workspace.name).toBe('Acme Talent');
    expect((await Workspace.findById(currentWorkspaceId())).name).toBe('Acme Talent');

    const identity = await agent.get('/api/auth/me');
    expect(identity.body.data.workspace).toEqual({
      id: saved.body.data.workspace.id,
      name: 'Acme Talent',
    });
  });

  it('rejects a blank name', async () => {
    const { agent } = await login(app);

    const response = await agent.patch('/api/workspace').send({ name: '   ' });

    expect(response.status).toBe(400);
    expect((await Workspace.findById(currentWorkspaceId())).name).toBe('Test workspace');
  });
});
