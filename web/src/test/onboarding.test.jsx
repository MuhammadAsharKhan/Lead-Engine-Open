import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { signOut } from 'firebase/auth';
import { me, renderApp, stubFetch, todayFixture } from './support.jsx';
import { needsWorkspaceOnboarding } from '../lib/workspace.js';

const firebase = vi.hoisted(() => {
  const listeners = new Set();
  return {
    auth: { currentUser: null },
    listeners,
    setUser(user) {
      this.auth.currentUser = user;
      for (const listener of [...listeners]) listener(user);
    },
  };
});

vi.mock('../lib/firebase.js', () => ({ auth: firebase.auth }));

vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {},
  onAuthStateChanged: (_auth, listener) => {
    firebase.listeners.add(listener);
    listener(firebase.auth.currentUser);
    return () => firebase.listeners.delete(listener);
  },
  signOut: vi.fn(async () => firebase.setUser(null)),
  signInWithEmailAndPassword: vi.fn(),
  signInWithPopup: vi.fn(),
}));

beforeEach(() => {
  firebase.setUser({
    uid: 'user-1',
    email: 'owner@test.local',
    getIdToken: async () => 'test-id-token',
  });
});

describe('onboarding', () => {
  it('asks a new workspace for a name, saves it and opens Today', async () => {
    const calls = stubFetch([
      {
        match: '/workspace',
        method: 'PATCH',
        payload: { success: true, data: { workspace: { id: 'w1', name: 'Acme Talent' } } },
      },
      me({ workspace: { id: 'w1', name: "Test Owner's workspace" } }),
      { match: '/today', payload: todayFixture },
    ]);

    renderApp('/');

    expect(await screen.findByRole('heading', { name: 'Welcome!' })).toBeTruthy();
    expect(screen.getByText('What is the name of your company or agency?')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Workspace name'), {
      target: { value: '  Acme Talent  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create workspace' }));

    expect(await screen.findByRole('heading', { name: 'Today' })).toBeTruthy();

    const patch = calls.find((call) => call.method === 'PATCH');
    expect(patch.url).toBe('/api/workspace');
    expect(JSON.parse(patch.body)).toEqual({ name: 'Acme Talent' });
  });

  it('shows the workspace name in the header and logs out with Firebase', async () => {
    stubFetch([
      me({ workspace: { id: 'w1', name: 'Acme Talent' } }),
      { match: '/today', payload: todayFixture },
    ]);

    renderApp('/');

    expect(await screen.findByText('Acme Talent')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Logout' }));

    await waitFor(() => expect(signOut).toHaveBeenCalled());
  });
});

describe('needsWorkspaceOnboarding', () => {
  it.each([
    ["Test Owner's workspace", true],
    ['Default workspace', true],
    ['', true],
    [null, true],
    ['Acme Talent', false],
    ['Workspace', false],
  ])('%s -> %s', (name, expected) => {
    expect(needsWorkspaceOnboarding(name)).toBe(expected);
  });
});
