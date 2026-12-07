/**
 * The one place that talks to the API.
 *
 * Every request carries the current Firebase ID token in `Authorization: Bearer ...`.
 * The Firebase SDK refreshes an expired token when `getIdToken` is called, so the API
 * never sees a stale credential. There are no cookies and no CSRF token.
 */
import { auth } from '../lib/firebase.js';

export class ApiError extends Error {
  constructor(message, status, problems = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.problems = problems;
  }
}

async function authorizationHeader() {
  const user = auth?.currentUser;
  if (!user) return null;
  try {
    return `Bearer ${await user.getIdToken()}`;
  } catch {
    return null;
  }
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function toApiError(response, payload) {
  const problems = Array.isArray(payload?.problems)
    ? payload.problems.map((problem) =>
        problem.path ? `${problem.path}: ${problem.message}` : problem.message,
      )
    : [];
  const message = payload?.message || `Request failed (${response.status})`;
  return new ApiError(
    problems.length ? `${message}: ${problems.join('; ')}` : message,
    response.status,
    problems,
  );
}

/**
 * @param {string} path path below /api, e.g. "/leads?limit=25"
 * @param {{method?: string, body?: unknown, download?: boolean}} options
 */
export async function request(path, { method = 'GET', body, download = false } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const authorization = await authorizationHeader();
  if (authorization) headers.Authorization = authorization;

  const response = await fetch(`/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (download) {
    if (!response.ok) throw toApiError(response, await readJson(response));
    return response;
  }

  // A rejected token sends the user back to the login screen instead of failing quietly.
  if (response.status === 401 && !path.startsWith('/auth/')) {
    window.dispatchEvent(new Event('lead-engine:unauthorized'));
  }

  const payload = await readJson(response);
  if (!response.ok || payload?.success === false) throw toApiError(response, payload);
  return payload?.data;
}

function toQuery(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export const api = {
  me: () => request('/auth/me'),
  updateWorkspace: (name) => request('/workspace', { method: 'PATCH', body: { name } }),

  today: () => request('/today'),

  leads: (query) => request(`/leads${toQuery(query)}`),
  lead: (id) => request(`/leads/${id}`),
  updateLead: (id, patch) => request(`/leads/${id}`, { method: 'PATCH', body: patch }),
  deleteLead: (id) => request(`/leads/${id}`, { method: 'DELETE' }),
  deleteAllLeads: () => request('/leads', { method: 'DELETE' }),
  setStage: (id, stage, lostReason) =>
    request(`/leads/${id}/stage`, {
      method: 'POST',
      body: lostReason ? { stage, lostReason } : { stage },
    }),
  snoozeLead: (id, days) => request(`/leads/${id}/snooze`, { method: 'POST', body: { days } }),
  importLeads: (csv, dryRun) =>
    request('/leads/import', { method: 'POST', body: { csv, dryRun } }),
  exportLeads: (query) => request(`/leads/export${toQuery(query)}`, { download: true }),

  bounceEmail: (leadId, address) =>
    request('/emails/bounced', { method: 'POST', body: { leadId, address } }),

  cockpitQueue: (query) => request(`/cockpit/queue${toQuery(query)}`),
  cockpitCounters: () => request('/cockpit/counters'),
  cockpitOverride: (leadId, channel) =>
    request('/cockpit/override', { method: 'POST', body: { leadId, channel } }),

  regenerateDraft: (leadId, body) =>
    request(`/leads/${leadId}/regenerate`, { method: 'POST', body }),
  skipLead: (leadId) => request(`/leads/${leadId}/skip`, { method: 'POST', body: {} }),
  sendMessage: (messageId) => request(`/messages/${messageId}/sent`, { method: 'POST', body: {} }),
  replyMessage: (messageId, replyType, note) =>
    request(`/messages/${messageId}/reply`, {
      method: 'POST',
      body: note ? { replyType, note } : { replyType },
    }),
  editCopy: (messageId, body) =>
    request(`/messages/${messageId}/edit-copy`, { method: 'POST', body }),
  undoActivity: (activityId) =>
    request(`/activities/${activityId}/undo`, { method: 'POST', body: {} }),

  templates: (query) => request(`/templates${toQuery(query)}`),
  createTemplate: (body) => request('/templates', { method: 'POST', body }),
  updateTemplate: (id, body) => request(`/templates/${id}`, { method: 'PATCH', body }),

  settings: () => request('/settings'),
  updateSettings: (body) => request('/settings', { method: 'PATCH', body }),

  stats: (query) => request(`/stats${toQuery(query)}`),
  backup: () => request('/admin/backup', { method: 'POST', body: {} }),
};
