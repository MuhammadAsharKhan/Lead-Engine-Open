import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { me, renderApp, stubFetch } from './support.jsx';

const leadsPayload = {
  success: true,
  data: {
    leads: [
      {
        _id: 'lead-1',
        name: 'Acme Contracting',
        industry: 'construction',
        city: 'Dubai',
        country: 'AE',
        tier: 'A',
        stage: 'new',
        score: 82,
        tags: ['priority'],
        emails: [{ address: 'ops@acme.test' }],
        phones: [{ e164: '+971500000001', type: 'mobile' }],
      },
      {
        _id: 'lead-2',
        name: 'Beta Facilities',
        industry: 'facilities',
        city: 'Riyadh',
        country: 'SA',
        tier: 'B',
        stage: 'contacted',
        score: 61,
        tags: [],
        emails: [],
        phones: [],
      },
    ],
    total: 2,
    limit: 25,
    offset: 0,
  },
};

function leadsRoutes(extra = []) {
  return [me(), ...extra, { match: '/leads', method: 'GET', payload: leadsPayload }];
}

describe('leads', () => {
  it('builds a query from the filters', async () => {
    const calls = stubFetch(leadsRoutes());

    renderApp('/leads');
    await screen.findAllByRole('link', { name: 'Acme Contracting' });

    fireEvent.change(screen.getByLabelText('Country'), { target: { value: 'ae' } });
    fireEvent.change(screen.getByLabelText('Tier'), { target: { value: 'A' } });
    fireEvent.change(screen.getByLabelText('Has usable email'), { target: { value: 'true' } });

    await waitFor(() => {
      const listCalls = calls.filter((call) => call.url.startsWith('/api/leads?'));
      expect(listCalls[listCalls.length - 1].url).toContain('country=AE');
    });
    const listCalls = calls.filter((call) => call.url.startsWith('/api/leads?'));
    const last = listCalls[listCalls.length - 1];
    expect(last.url).toContain('tier=A');
    expect(last.url).toContain('hasEmail=true');
    expect(last.url).toContain('limit=25');
    expect(last.url).toContain('offset=0');
  });

  it('calls the stage endpoint once per selected lead', async () => {
    const calls = stubFetch([
      { match: /\/stage$/, method: 'POST', payload: { success: true, data: {} } },
      ...leadsRoutes(),
    ]);

    renderApp('/leads');
    await screen.findAllByRole('link', { name: 'Acme Contracting' });

    fireEvent.click(screen.getAllByLabelText('Select Acme Contracting')[0]);
    fireEvent.click(screen.getAllByLabelText('Select Beta Facilities')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Apply stage' }));

    await waitFor(() => {
      expect(calls.filter((call) => call.url.endsWith('/stage'))).toHaveLength(2);
    });

    const stageCalls = calls.filter((call) => call.url.endsWith('/stage'));
    expect(stageCalls.map((call) => call.url).sort()).toEqual([
      '/api/leads/lead-1/stage',
      '/api/leads/lead-2/stage',
    ]);
    for (const call of stageCalls) {
      expect(JSON.parse(call.body)).toEqual({ stage: 'contacted' });
      expect(call.headers['x-csrf-token']).toBeUndefined();
    }
  });

  it('shows the dry-run report with row errors', async () => {
    const calls = stubFetch([
      {
        match: '/leads/import',
        method: 'POST',
        payload: {
          success: true,
          data: {
            dryRun: true,
            total: 3,
            imported: 1,
            skipped: [{ row: 3, reason: 'duplicate of "Acme Contracting"' }],
            errors: [{ row: 2, message: 'Invalid phone number: 123' }],
          },
        },
      },
      ...leadsRoutes(),
    ]);

    renderApp('/leads');
    await screen.findAllByRole('link', { name: 'Acme Contracting' });

    fireEvent.click(screen.getByRole('button', { name: 'Import CSV' }));
    fireEvent.change(screen.getByLabelText('Or paste CSV'), {
      target: { value: 'name,email\nAcme,a@acme.test\nBroken,x@y.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Check rows' }));

    expect(await screen.findByText(/Row 2: Invalid phone number: 123/)).toBeTruthy();
    expect(screen.getByText(/Row 3: duplicate of "Acme Contracting"/)).toBeTruthy();
    expect(screen.getByText(/1 of 3 rows accepted/)).toBeTruthy();

    const importCall = calls.find((call) => call.url === '/api/leads/import');
    expect(JSON.parse(importCall.body).dryRun).toBe(true);
  });

  it('asks for confirmation before a bulk do-not-contact', async () => {
    const calls = stubFetch([
      { match: /\/stage$/, method: 'POST', payload: { success: true, data: {} } },
      ...leadsRoutes(),
    ]);

    renderApp('/leads');
    await screen.findAllByRole('link', { name: 'Acme Contracting' });

    fireEvent.click(screen.getAllByLabelText('Select Acme Contracting')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Do not contact' }));

    expect(await screen.findByRole('dialog', { name: 'Do not contact these leads?' })).toBeTruthy();
    expect(calls.filter((call) => call.url.endsWith('/stage'))).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Mark do not contact' }));
    await waitFor(() => {
      expect(calls.filter((call) => call.url.endsWith('/stage'))).toHaveLength(1);
    });
  });

  it('offers CSV export', async () => {
    stubFetch(leadsRoutes());

    renderApp('/leads');
    await screen.findAllByRole('link', { name: 'Acme Contracting' });

    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeTruthy();
  });
});
