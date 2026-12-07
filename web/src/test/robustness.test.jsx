import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ErrorBoundary } from '../components/ErrorBoundary.jsx';
import { OfflineBanner } from '../components/OfflineBanner.jsx';
import { request } from '../api/client.js';

describe('robustness', () => {
  it('shows a calm recovery screen instead of a stack trace', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Boom = () => {
      throw new Error('render exploded');
    };

    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('could not load');
    expect(alert.textContent).toContain('saved on the server');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    consoleError.mockRestore();
  });

  it('shows the offline banner and hides it when the network returns', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    render(<OfflineBanner />);
    expect(screen.getByRole('status').textContent).toContain('offline');

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    fireEvent(window, new Event('online'));
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });

  it('announces an expired session when the API answers 401', async () => {
    const listener = vi.fn();
    window.addEventListener('lead-engine:unauthorized', listener);
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ success: false, message: 'Login required' }),
    }));

    await expect(request('/leads')).rejects.toThrow(/Login required/);
    expect(listener).toHaveBeenCalledTimes(1);

    window.removeEventListener('lead-engine:unauthorized', listener);
  });
});
