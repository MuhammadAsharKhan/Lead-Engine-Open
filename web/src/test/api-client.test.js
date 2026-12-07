import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, request } from '../api/client.js';
import { stubFetch } from './support.jsx';

const firebase = vi.hoisted(() => ({ auth: { currentUser: null } }));

vi.mock('../lib/firebase.js', () => ({ auth: firebase.auth }));

function signIn(token = 'id-token-123') {
  const getIdToken = vi.fn(async () => token);
  firebase.auth.currentUser = { getIdToken };
  return getIdToken;
}

describe('api client', () => {
  beforeEach(() => {
    firebase.auth.currentUser = null;
  });

  it('sends the Firebase ID token as a Bearer header', async () => {
    const calls = stubFetch([
      { match: '/leads/lead-1/stage', method: 'POST', payload: { success: true, data: {} } },
    ]);
    signIn('id-token-123');

    await request('/leads/lead-1/stage', { method: 'POST', body: { stage: 'contacted' } });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('/api/leads/lead-1/stage');
    expect(calls[0].headers.Authorization).toBe('Bearer id-token-123');
    expect(calls[0].headers['x-csrf-token']).toBeUndefined();
    expect(calls[0].headers['Content-Type']).toBe('application/json');
    expect(calls[0].body).toBe(JSON.stringify({ stage: 'contacted' }));
    expect(calls[0].credentials).toBeUndefined();
  });

  it('fetches a fresh token for every request', async () => {
    stubFetch([{ match: '/today', payload: { success: true, data: { ok: true } } }]);
    const getIdToken = signIn('first-token');

    await request('/today');
    await request('/today');

    expect(getIdToken).toHaveBeenCalledTimes(2);
  });

  it('sends no Authorization header while signed out', async () => {
    const calls = stubFetch([{ match: '/today', status: 401, payload: { success: false, message: 'No token' } }]);

    await expect(request('/today')).rejects.toBeInstanceOf(ApiError);
    expect(calls[0].headers.Authorization).toBeUndefined();
  });

  it('turns an API error payload into a plain message', async () => {
    stubFetch([
      {
        match: '/leads',
        method: 'POST',
        status: 401,
        payload: { success: false, message: 'Invalid or expired Firebase token' },
      },
    ]);
    signIn();

    await expect(request('/leads', { method: 'POST', body: {} })).rejects.toThrow(
      'Invalid or expired Firebase token',
    );
  });

  it('joins validation problems into the message', async () => {
    stubFetch([
      {
        match: '/leads',
        method: 'POST',
        status: 400,
        payload: {
          success: false,
          message: 'Invalid input',
          problems: [{ path: 'name', message: 'Name is required' }],
        },
      },
    ]);
    signIn();

    await expect(request('/leads', { method: 'POST', body: {} })).rejects.toThrow(
      'Invalid input: name: Name is required',
    );
  });
});
