import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { Badge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Card } from '../components/ui/Card.jsx';
import { EmptyState } from '../components/ui/EmptyState.jsx';
import { ErrorState } from '../components/ui/ErrorState.jsx';
import { ListSkeleton } from '../components/ui/Skeleton.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { STAGES, STAGE_LABELS, joinParts, stageTone, tierTone } from '../lib/format.js';

// The list route caps a page at 500; the header says when there are more.
const FETCH_LIMIT = 500;
// A stage can hold hundreds of cards; each one is a link plus a seven-option
// select, so the board mounts a page at a time and the rest wait behind a button.
const COLUMN_PAGE = 25;

export function PipelinePage() {
  const toast = useToast();
  const [shown, setShown] = useState({});
  const queryClient = useQueryClient();
  const leadsQuery = useQuery({
    queryKey: ['pipeline', FETCH_LIMIT],
    queryFn: () => api.leads({ limit: FETCH_LIMIT }),
  });

  const move = useMutation({
    mutationFn: ({ id, stage }) => api.setStage(id, stage),
    onSuccess: (_data, { stage }) => {
      toast(`Moved to ${STAGE_LABELS[stage]}`, 'success');
      queryClient.invalidateQueries({ queryKey: ['pipeline'] });
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['today'] });
    },
    onError: (error) => toast(error.message, 'danger'),
  });

  const leads = leadsQuery.data?.leads ?? [];
  const total = leadsQuery.data?.total ?? 0;
  const byStage = new Map(STAGES.map((stage) => [stage, []]));
  for (const lead of leads) {
    if (!byStage.has(lead.stage)) byStage.set(lead.stage, []);
    byStage.get(lead.stage).push(lead);
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-ink">Pipeline</h1>
          <p className="text-sm text-muted">
            Every lead by stage. Change a stage here and it goes through the same rules as the rest of
            the app.
          </p>
        </div>
        <p className="text-sm text-muted">
          {total > leads.length ? `Showing ${leads.length} of ${total} leads` : `${total} leads`}
        </p>
      </header>

      {leadsQuery.isPending ? (
        <Card>
          <ListSkeleton />
        </Card>
      ) : leadsQuery.error ? (
        <ErrorState error={leadsQuery.error} onRetry={leadsQuery.refetch} title="Could not load the board" />
      ) : leads.length === 0 ? (
        <Card>
          <EmptyState title="No leads yet">Import a CSV or run the scraper, then the board fills up.</EmptyState>
        </Card>
      ) : (
        // Bounded to the viewport so the sideways scrollbar stays reachable and the wheel scrolls a
        // column, instead of one 38 000 px page with a single 285-card column.
        <div className="flex flex-col gap-3 md:h-[calc(100dvh-11rem)] md:flex-row md:overflow-x-auto md:pb-2">
          {STAGES.map((stage) => {
            const cards = byStage.get(stage) ?? [];
            const hidden = cards.length - (shown[stage] ?? COLUMN_PAGE);
            return (
              <section
                key={stage}
                aria-label={`${STAGE_LABELS[stage]} leads`}
                className="scrollbar-hidden edge-fade-bottom flex flex-col rounded-lg border border-line bg-surface md:min-h-0 md:min-w-80 md:flex-1 md:snap-y md:snap-proximity md:overflow-y-auto md:[scroll-padding-top:2.5rem]"
              >
                <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-line bg-surface px-3 py-2">
                  <h2 className="text-sm font-semibold text-ink">{STAGE_LABELS[stage]}</h2>
                  <Badge tone={stageTone(stage)}>{cards.length}</Badge>
                </div>
                {cards.length === 0 ? (
                  <p className="px-3 py-3 text-xs text-muted">Empty</p>
                ) : (
                  <ul className="space-y-1 p-2">
                    {cards.slice(0, shown[stage] ?? COLUMN_PAGE).map((lead) => (
                      <li key={lead._id} className="md:snap-start">
                        <div
                          className="flex items-center gap-2 rounded-md border border-line bg-bg px-2 py-1"
                          title={joinParts([lead.city, lead.country])}
                        >
                          <Link
                            to={`/leads/${lead._id}`}
                            className="min-w-0 flex-1 truncate text-sm font-medium text-primary hover:underline"
                          >
                            {lead.name}
                          </Link>
                          {lead.tier ? <Badge tone={tierTone(lead.tier)}>{lead.tier}</Badge> : null}
                          <select
                            aria-label={`Stage for ${lead.name}`}
                            value={lead.stage}
                            disabled={move.isPending}
                            onChange={(event) => move.mutate({ id: lead._id, stage: event.target.value })}
                            className="w-20 shrink-0 rounded-md border border-line bg-surface px-1 py-1 text-xs text-ink focus:border-primary focus:outline-none disabled:opacity-50"
                          >
                            {STAGES.map((option) => (
                              <option key={option} value={option}>
                                {STAGE_LABELS[option]}
                              </option>
                            ))}
                          </select>
                        </div>
                      </li>
                    ))}
                    {hidden > 0 ? (
                      <li>
                        <Button
                          variant="secondary"
                          size="sm"
                          className="w-full"
                          onClick={() =>
                            setShown((current) => ({
                              ...current,
                              [stage]: (current[stage] ?? COLUMN_PAGE) + COLUMN_PAGE,
                            }))
                          }
                        >
                          Show {Math.min(COLUMN_PAGE, hidden)} more ({hidden} not shown)
                        </Button>
                      </li>
                    ) : null}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
