import { describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { me, renderApp, settingsFixture, stubFetch } from './support.jsx';

function settingsRoutes(extra = []) {
  return [
    ...extra,
    { match: '/settings', method: 'GET', payload: { success: true, data: { settings: settingsFixture } } },
    me(),
  ];
}

describe('settings', () => {
  it('warns inline when the sender block is incomplete', async () => {
    stubFetch(settingsRoutes());

    renderApp('/settings');

    const warning = await screen.findByRole('status');
    expect(warning.textContent).toContain('Sender name');
    expect(warning.textContent).toContain('Postal address');
    expect(warning.textContent).toContain('Opt-out line');
  });

  it('blocks an invalid save and reports the field', async () => {
    const calls = stubFetch(settingsRoutes());

    renderApp('/settings');
    await screen.findByLabelText('LinkedIn note limit');

    fireEvent.change(screen.getByLabelText('LinkedIn note limit'), { target: { value: '10' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save settings' })[0]);

    expect(
      await screen.findByText(/LinkedIn note limit must be a whole number from 50 to 3000/),
    ).toBeTruthy();
    expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(0);
  });

  it('saves the settings once they are valid', async () => {
    const calls = stubFetch(
      settingsRoutes([
        {
          match: '/settings',
          method: 'PATCH',
          payload: { success: true, data: { settings: { ...settingsFixture, linkedinNoteLimit: 250 } } },
        },
      ]),
    );

    renderApp('/settings');
    await screen.findByLabelText('LinkedIn note limit');

    fireEvent.change(screen.getByLabelText('LinkedIn note limit'), { target: { value: '250' } });
    fireEvent.change(screen.getByLabelText('Sender name'), { target: { value: 'Layla' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save settings' })[0]);

    const patch = await (async () => {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const found = calls.find((call) => call.method === 'PATCH');
        if (found) return found;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      return null;
    })();

    expect(patch).toBeTruthy();
    const payload = JSON.parse(patch.body);
    expect(payload.linkedinNoteLimit).toBe(250);
    expect(payload.sender.name).toBe('Layla');
    expect(payload.dailyCaps.email).toBe(40);
    expect(payload.followUpDays).toEqual([3, 7, 14]);
    expect(patch.headers['x-csrf-token']).toBeUndefined();
  });

  it('saves the digest and the AI cap, and runs a backup', async () => {
    const calls = stubFetch(
      settingsRoutes([
        { match: '/admin/backup', method: 'POST', payload: { success: true, data: { file: 'lead-engine-20261117-101500.json.gz' } } },
        { match: '/settings', method: 'PATCH', payload: { success: true, data: { settings: settingsFixture } } },
      ]),
    );

    renderApp('/settings');
    await screen.findByLabelText('Digest time (local)');

    fireEvent.click(screen.getByLabelText('Send the Telegram digest'));
    fireEvent.change(screen.getByLabelText('Digest time (local)'), { target: { value: '07:30' } });
    fireEvent.change(screen.getByLabelText('AI daily call cap'), { target: { value: '55' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save settings' })[0]);

    const patch = await (async () => {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const found = calls.find((call) => call.method === 'PATCH');
        if (found) return found;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      return null;
    })();
    const payload = JSON.parse(patch.body);
    expect(payload.digest).toEqual({ enabled: true, time: '07:30' });
    expect(payload.aiDailyCallCap).toBe(55);

    fireEvent.click(screen.getByRole('button', { name: 'Back up now' }));
    expect(await screen.findByText(/Backup written: lead-engine-/)).toBeTruthy();
  });

  it('refuses a broken follow-up list', async () => {
    const calls = stubFetch(settingsRoutes());

    renderApp('/settings');
    await screen.findByLabelText(/Follow-up days/);

    fireEvent.change(screen.getByLabelText(/Follow-up days/), { target: { value: '' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save settings' })[0]);

    expect(await screen.findByText('Add at least one follow-up day')).toBeTruthy();
    expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(0);
  });
});
