import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { me, renderApp, stubFetch } from './support.jsx';

const STATS = {
  success: true,
  data: {
    range: { from: '2026-03-01T00:00:00.000Z', to: '2026-04-01T00:00:00.000Z' },
    groupBy: 'country',
    totals: {
      messages: 42,
      replied: 21,
      demoBooked: 8,
      demoDone: 4,
      won: 2,
      replyRate: 0.5,
      demoRate: 0.19,
      closeRate: 0.5,
      avgDaysToClose: 12.4,
      enoughData: true,
    },
    groups: [
      {
        key: 'AE',
        messages: 40,
        replied: 20,
        demoBooked: 8,
        demoDone: 4,
        won: 2,
        replyRate: 0.5,
        demoRate: 0.2,
        closeRate: 0.5,
        avgDaysToClose: 12.4,
        enoughData: true,
      },
      {
        key: 'QA',
        messages: 2,
        replied: 1,
        demoBooked: 0,
        demoDone: 0,
        won: 0,
        replyRate: 0.5,
        demoRate: 0,
        closeRate: null,
        avgDaysToClose: null,
        enoughData: false,
      },
    ],
  },
};

describe('stats', () => {
  it('renders the totals and hides rates for small groups', async () => {
    stubFetch([me(), { match: '/api/stats', payload: STATS }]);
    renderApp('/stats');

    expect(await screen.findByRole('heading', { name: 'Stats' })).toBeTruthy();
    expect((await screen.findAllByText('Close rate')).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('50%').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('12.4 days').length).toBeGreaterThanOrEqual(2);

    expect(screen.getAllByText('AE').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('QA').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Not enough data').length).toBeGreaterThanOrEqual(1);
  });

  it('shows the API error instead of empty numbers', async () => {
    stubFetch([
      me(),
      { match: '/api/stats', status: 500, payload: { success: false, message: 'Stats are down' } },
    ]);
    renderApp('/stats');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Stats are down');
  });
});
