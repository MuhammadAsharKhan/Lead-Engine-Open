import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { signInWithEmailAndPassword, signInWithPopup } from 'firebase/auth';
import { me, renderApp, stubFetch, todayFixture } from './support.jsx';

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

function firstMeSignedOutThenAuthenticated() {
  return stubFetch([
    {
      match: (call) => call.url === '/api/auth/me' && Boolean(call.headers.Authorization),
      payload: me().payload,
    },
    { match: '/auth/me', status: 401, payload: { success: false, message: 'A Firebase ID token is required' } },
    { match: '/today', payload: todayFixture },
  ]);
}

beforeEach(() => {
  firebase.setUser(null);
  vi.mocked(signInWithEmailAndPassword).mockImplementation(async (_auth, email) => {
    const user = { uid: 'email-user', email, getIdToken: async () => 'test-id-token' };
    firebase.setUser(user);
    return { user };
  });
  vi.mocked(signInWithPopup).mockImplementation(async () => {
    const user = {
      uid: 'google-user',
      email: 'google@example.com',
      getIdToken: async () => 'test-id-token',
    };
    firebase.setUser(user);
    return { user };
  });
});

describe('login', () => {
  it('sends a signed-out visitor to the login screen', async () => {
    stubFetch([
      { match: '/auth/me', status: 401, payload: { success: false, message: 'Not signed in' } },
      { match: '/today', payload: todayFixture },
    ]);

    renderApp('/');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Today' })).toBeNull();
  });

  it('signs in with email and password and lands on Today', async () => {
    const calls = firstMeSignedOutThenAuthenticated();

    renderApp('/');

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'owner@test.local' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'lead-engine-dev' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Today' })).toBeTruthy();

    expect(signInWithEmailAndPassword).toHaveBeenCalledWith(firebase.auth, 'owner@test.local', 'lead-engine-dev');
    const meCall = calls.find((call) => call.url === '/api/auth/me' && call.headers.Authorization);
    expect(meCall).toBeTruthy();
  });

  it('signs in with Google', async () => {
    firstMeSignedOutThenAuthenticated();

    renderApp('/');

    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with Google' }));

    expect(await screen.findByRole('heading', { name: 'Today' })).toBeTruthy();
    expect(signInWithPopup).toHaveBeenCalledTimes(1);
  });

  it('shows a plain message when the password is wrong', async () => {
    vi.mocked(signInWithEmailAndPassword).mockRejectedValueOnce(
      Object.assign(new Error('Firebase: Error (auth/invalid-credential).'), { code: 'auth/invalid-credential' }),
    );
    stubFetch([
      { match: '/auth/me', status: 401, payload: { success: false, message: 'Not signed in' } },
    ]);

    renderApp('/login');

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'owner@test.local' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'bad' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Wrong email or password.');
  });

  it('shows the server message when the account is not allowed', async () => {
    stubFetch([
      {
        match: (call) => call.url === '/api/auth/me' && Boolean(call.headers.Authorization),
        status: 403,
        payload: {
          success: false,
          message: 'This account is not allowed. Ask an admin to allow your email domain.',
        },
      },
      {
        match: '/auth/me',
        status: 401,
        payload: { success: false, message: 'A Firebase ID token is required' },
      },
    ]);

    renderApp('/login');

    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'outsider@elsewhere.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect((await screen.findByRole('alert')).textContent).toContain('This account is not allowed');
  });

  it('renders the shell for a signed-in visitor', async () => {
    stubFetch([me(), { match: '/today', payload: todayFixture }]);

    renderApp('/');

    expect(await screen.findByRole('heading', { name: 'Today' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Leads' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Cockpit' })).toBeNull();
  });
});
