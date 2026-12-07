import { describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { me, renderApp, stubFetch, todayFixture } from './support.jsx';

describe('theme', () => {
  it('toggles the theme and remembers the choice', async () => {
    stubFetch([me(), { match: '/today', payload: todayFixture }]);

    const first = renderApp('/');
    await screen.findByRole('heading', { name: 'Today' });
    expect(document.documentElement.dataset.theme).toBe('light');

    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('lead-engine-theme')).toBe('dark');

    first.unmount();
    renderApp('/');
    await screen.findByRole('heading', { name: 'Today' });

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeTruthy();
  });
});
