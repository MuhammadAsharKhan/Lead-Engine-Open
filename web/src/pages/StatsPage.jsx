import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client.js';
import { Card } from '../components/ui/Card.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';
import { ErrorState } from '../components/ui/ErrorState.jsx';
import { Input } from '../components/ui/Input.jsx';
import { Select } from '../components/ui/Select.jsx';
import { Skeleton } from '../components/ui/Skeleton.jsx';
import { Table } from '../components/ui/Table.jsx';

const DAY_MS = 24 * 60 * 60 * 1000;
const GROUPS = [
  { value: 'country', label: 'Country' },
  { value: 'industry', label: 'Industry' },
  { value: 'template', label: 'Template' },
  { value: 'variant', label: 'Variant' },
];

function dayInput(date) {
  return date.toISOString().slice(0, 10);
}

function percent(value) {
  return value === null || value === undefined ? '—' : `${Math.round(value * 100)}%`;
}

function days(value) {
  return value === null || value === undefined ? '—' : `${value} days`;
}

function totalCard(label, value, hint) {
  return (
    <div key={label} className="rounded-lg border border-line bg-surface p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{value}</p>
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function StatsPage() {
  const today = new Date();
  const [from, setFrom] = useState(dayInput(new Date(today.getTime() - 30 * DAY_MS)));
  const [to, setTo] = useState(dayInput(today));
  const [groupBy, setGroupBy] = useState('country');

  // The range ends at the end of the chosen day, so `to` is sent exclusive.
  const toExclusive = dayInput(new Date(new Date(`${to}T00:00:00Z`).getTime() + DAY_MS));
  const query = useQuery({
    queryKey: ['stats', from, to, groupBy],
    queryFn: () => api.stats({ from, to: toExclusive, groupBy }),
  });

  const totals = query.data?.totals;
  const groups = query.data?.groups ?? [];

  const columns = [
    {
      key: 'key',
      header: GROUPS.find((group) => group.value === groupBy)?.label ?? 'Group',
      cell: (row) => row.key,
    },
    { key: 'messages', header: 'Messages', cell: (row) => <span className="tabular-nums">{row.messages}</span> },
    {
      key: 'reply',
      header: 'Reply rate',
      cell: (row) => <span className="tabular-nums">{row.enoughData ? percent(row.replyRate) : 'Not enough data'}</span>,
    },
    {
      key: 'demo',
      header: 'Demo-booked rate',
      cell: (row) => <span className="tabular-nums">{row.enoughData ? percent(row.demoRate) : 'Not enough data'}</span>,
    },
    {
      key: 'close',
      header: 'Close rate',
      cell: (row) => <span className="tabular-nums">{row.enoughData ? percent(row.closeRate) : 'Not enough data'}</span>,
    },
    {
      key: 'days',
      header: 'Avg days to close',
      cell: (row) => <span className="tabular-nums">{row.enoughData ? days(row.avgDaysToClose) : 'Not enough data'}</span>,
    },
  ];

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-semibold text-ink">Stats</h1>
        <p className="text-sm text-muted">
          Leads whose first message was sent in the range. Groups under 30 messages show "not enough
          data".
        </p>
      </header>

      <Card title="Range">
        <div className="grid gap-3 sm:grid-cols-3">
          <Input label="From" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          <Input label="To" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          <Select label="Group by" value={groupBy} onChange={(event) => setGroupBy(event.target.value)}>
            {GROUPS.map((group) => (
              <option key={group.value} value={group.value}>
                {group.label}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      {query.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={query.refetch} title="Could not load stats" />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {totalCard('Reply rate', percent(totals.replyRate), `${totals.replied} of ${totals.messages} leads`)}
            {totalCard('Demo-booked rate', percent(totals.demoRate), `${totals.demoBooked} of ${totals.messages} leads`)}
            {totalCard('Close rate', percent(totals.closeRate), `${totals.won} won of ${totals.demoDone} demos done`)}
            {totalCard('Avg days to close', days(totals.avgDaysToClose), `${totals.won} won lead(s)`)}
          </div>

          <Card title={`By ${GROUPS.find((group) => group.value === groupBy)?.label.toLowerCase()}`}>
            {groups.length ? (
              <Table columns={columns} rows={groups} rowKey={(row) => row.key} />
            ) : (
              <EmptyState title="No messages in this range">
                Send a first message, or widen the dates.
              </EmptyState>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
