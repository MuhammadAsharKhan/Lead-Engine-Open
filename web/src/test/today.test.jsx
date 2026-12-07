import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { me, renderApp, stubFetch, todayFixture } from './support.jsx';

describe('today', () => {
  it('renders the counts and the caps used', async () => {
    stubFetch([me(), { match: '/today', payload: todayFixture }]);

    renderApp('/');

    expect(await screen.findByRole('heading', { name: 'Today' })).toBeTruthy();
    expect(screen.getByText('To message')).toBeTruthy();
    expect(screen.getByText('30')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('4 / 10')).toBeTruthy();
    expect(screen.getByText('20 / 20')).toBeTruthy();

    const cockpit = screen.getByRole('link', { name: 'Start cockpit' });
    expect(cockpit.getAttribute('href')).toBe('/cockpit');
  });

  it('shows the API message when the counts fail', async () => {
    stubFetch([
      me(),
      { match: '/today', status: 500, payload: { success: false, message: 'Database is down' } },
    ]);

    renderApp('/');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Database is down');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
