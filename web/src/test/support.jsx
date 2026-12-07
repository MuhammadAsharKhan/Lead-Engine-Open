import { render } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { AppRoutes } from '../AppRoutes.jsx';
import { AuthProvider } from '../auth/AuthProvider.jsx';
import { ToastProvider } from '../components/ui/Toast.jsx';
import { createQueryClient } from '../lib/queryClient.js';

export function jsonResponse(payload, status = 200) {
  return {
    ok: status < 400,
    status,
    json: async () => payload,
    blob: async () => new Blob(['']),
  };
}

/**
 * Stubs fetch with a route table. Each route: { match: string | (call) => boolean,
 * method?: string, status?: number, payload?: object }. Routes are checked in order,
 * so put the specific ones first.
 */
export function stubFetch(routes) {
  const calls = [];
  globalThis.fetch = vi.fn(async (url, options = {}) => {
    const call = {
      url: String(url),
      method: (options.method ?? 'GET').toUpperCase(),
      headers: options.headers ?? {},
      body: options.body,
      credentials: options.credentials,
    };
    calls.push(call);
    for (const route of routes) {
      const matches =
        typeof route.match === 'function'
          ? route.match(call)
          : route.match instanceof RegExp
            ? route.match.test(call.url)
            : call.url.includes(route.match);
      if (matches && (!route.method || route.method === call.method)) {
        return jsonResponse(route.payload ?? { success: true, data: {} }, route.status ?? 200);
      }
    }
    return jsonResponse({ success: false, message: `No stub for ${call.method} ${call.url}` }, 404);
  });
  return calls;
}

export function me(overrides = {}) {
  return {
    match: '/auth/me',
    payload: {
      success: true,
      data: {
        authenticated: true,
        user: { id: 'user-1', email: 'owner@test.local', name: 'Test Owner' },
        workspace: { id: '6afc00000000000000000001', name: 'Test workspace' },
        role: 'owner',
        ...overrides,
      },
    },
  };
}

export const todayFixture = {
  success: true,
  data: {
    generatedAt: '2026-03-02T08:00:00.000Z',
    toMessage: { whatsapp: 0, email: 10, linkedin: 20 },
    followUpsDue: 3,
    demosToday: 1,
    repliesWaiting: 2,
    caps: {
      whatsapp: { queue: 0, cap: 0, sent: 0, remaining: 0, count: 0 },
      email: { queue: 10, cap: 10, sent: 4, remaining: 6, count: 6 },
      linkedin: { queue: 20, cap: 20, sent: 20, remaining: 0, count: 0 },
    },
  },
};

export const settingsFixture = {
  sender: {
    name: '',
    company: 'Lead Engine',
    email: 'hello@example.com',
    postalAddress: '',
    optOutLine: '',
    bookingUrl: '',
    websiteUrl: '',
  },
  dailyCaps: { whatsapp: 0, email: 40, linkedin: 20 },
  rampPlan: {},
  defaultTz: 'Asia/Dubai',
  sendWindow: { start: '09:30', end: '17:30' },
  countryConfig: [{ country: 'AE', tz: 'Asia/Dubai', workingDays: [1, 2, 3, 4, 5] }],
  priorityCountries: ['AE'],
  followUpDays: [3, 7, 14],
  linkedinNoteLimit: 200,
  undoSeconds: 30,
  minDaysBetweenContacts: 3,
  aiDailyCallCap: 200,
  digest: { enabled: false, time: '08:00' },
};

export function renderApp(path = '/') {
  const queryClient = createQueryClient();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
  return { ...view, queryClient };
}
