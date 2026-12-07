import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { me, renderApp, stubFetch } from './support.jsx';

const LEADS = [
  { _id: 'lead-1', name: 'New Co', stage: 'new', city: 'Dubai', country: 'AE', tier: 'A' },
  { _id: 'lead-2', name: 'Won Co', stage: 'won', city: 'Doha', country: 'QA', tier: 'B' },
];

function routes() {
  return [
    me(),
    { match: '/api/leads/lead-1/stage', method: 'POST', payload: { success: true, data: { lead: { ...LEADS[0], stage: 'contacted' } } } },
    { match: '/api/leads', method: 'GET', payload: { success: true, data: { leads: LEADS, total: 2, limit: 2000, offset: 0 } } },
  ];
}

describe('pipeline', () => {
  it('shows a column per stage with counts', async () => {
    stubFetch(routes());
    renderApp('/pipeline');

    expect(await screen.findByRole('heading', { name: 'Pipeline' })).toBeTruthy();
    expect(await screen.findByText('New Co')).toBeTruthy();
    expect(screen.getByText('Won Co')).toBeTruthy();

    const newColumn = screen.getByRole('region', { name: 'New leads' });
    expect(newColumn.textContent).toContain('New Co');
    const wonColumn = screen.getByRole('region', { name: 'Won leads' });
    expect(wonColumn.textContent).toContain('Won Co');
    expect(screen.getByRole('region', { name: 'Contacted leads' }).textContent).toContain('Empty');
  });

  it('moves a card through the stage endpoint', async () => {
    const calls = stubFetch(routes());
    renderApp('/pipeline');

    const select = await screen.findByLabelText('Stage for New Co');
    fireEvent.change(select, { target: { value: 'contacted' } });

    await waitFor(() => {
      const move = calls.find((call) => call.url.includes('/leads/lead-1/stage'));
      expect(move).toBeTruthy();
      expect(JSON.parse(move.body)).toEqual({ stage: 'contacted' });
    });
  });
});
