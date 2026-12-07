import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { Badge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Card } from '../components/ui/Card.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';
import { ErrorState } from '../components/ui/ErrorState.jsx';
import { PageSkeleton } from '../components/ui/Skeleton.jsx';
import { CHANNELS, CHANNEL_LABELS, formatNumber } from '../lib/format.js';

export function TodayPage() {
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['today'], queryFn: api.today });

  if (isPending) return <PageSkeleton />;
  if (error) return <ErrorState error={error} onRetry={refetch} title="Could not load today" />;

  const toMessage = data.toMessage ?? {};
  const totalToMessage = CHANNELS.reduce((sum, channel) => sum + (toMessage[channel] ?? 0), 0);
  const stats = [
    {
      label: 'To message',
      value: totalToMessage,
      hint: CHANNELS.map((channel) => `${CHANNEL_LABELS[channel]} ${toMessage[channel] ?? 0}`).join(' · '),
    },
    { label: 'Follow-ups due', value: data.followUpsDue },
    { label: 'Demos today', value: data.demosToday },
    { label: 'Replies waiting', value: data.repliesWaiting },
  ];
  const allZero = stats.every((stat) => (stat.value ?? 0) === 0);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold text-ink">Today</h1>
        <p className="text-sm text-muted">Start here: what needs your attention right now.</p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">{stat.label}</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums text-ink">
              {formatNumber(stat.value ?? 0)}
            </p>
            {stat.hint ? <p className="mt-1 text-xs text-muted">{stat.hint}</p> : null}
          </Card>
        ))}
      </div>

      {allZero ? (
        <EmptyState title="Nothing is queued yet">
          Import leads or run the scraper, and the counts here fill in.
        </EmptyState>
      ) : null}

      <Card title="Caps used today" description="Counted in the lead's local day.">
        <ul className="grid gap-2 sm:grid-cols-3">
          {CHANNELS.map((channel) => {
            const cap = data.caps?.[channel] ?? { sent: 0, cap: 0, remaining: 0 };
            const percent = cap.cap > 0 ? Math.min(100, (cap.sent / cap.cap) * 100) : 0;
            return (
              <li key={channel} className="rounded-md border border-line px-3 py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium text-ink">{CHANNEL_LABELS[channel]}</span>
                  <span className="text-sm tabular-nums text-muted">
                    {cap.sent} / {cap.cap}
                  </span>
                </div>
                <div className="mt-2 h-1.5 rounded-full bg-surfaceAlt">
                  <div className="h-1.5 rounded-full bg-primary" style={{ width: `${percent}%` }} />
                </div>
                <p className="mt-1 text-xs text-muted">
                  {cap.cap === 0 ? 'Channel off (cap 0)' : `${cap.remaining} left`}
                </p>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card title="Start cockpit">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/cockpit"
            className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-primary px-4 py-2.5 text-base font-medium text-onPrimary hover:opacity-90"
          >
            Start cockpit
          </Link>
          <p className="text-sm text-muted">
            One lead at a time with the message ready. Nothing is sent from this page.
          </p>
        </div>
        <p className="mt-3 text-xs text-muted">
          <Badge tone="neutral">You send in the app</Badge> The cockpit only opens links and records what you did.
        </p>
      </Card>
    </div>
  );
}
