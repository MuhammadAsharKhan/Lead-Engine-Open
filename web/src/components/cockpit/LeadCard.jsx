import { Badge } from '../ui/Badge.jsx';
import { joinParts, tierTone } from '../../lib/format.js';

/** Everything the operator needs to recognise the lead before opening the channel app. */
export function LeadCard({ item }) {
  const { lead, window: sendWindow, contact } = item;
  const reasons = (lead.scoreReasons ?? []).slice(0, 2).join(' · ');

  return (
    <article className="rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-ink">{lead.name}</h2>
          <p className="text-sm text-muted">
            {joinParts([lead.industry, lead.city, lead.country])}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={tierTone(lead.tier)}>Tier {lead.tier ?? '—'}</Badge>
          <Badge tone="neutral">Score {lead.score ?? 0}</Badge>
        </div>
      </div>

      <dl className="mt-3 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        <div className="flex gap-2">
          <dt className="text-muted">Local time</dt>
          <dd className="text-ink tabular-nums">
            {sendWindow?.localTime ?? '—'}{' '}
            <span className={sendWindow?.open ? 'text-success' : 'text-warning'}>
              {sendWindow?.open ? 'inside the send window' : 'outside the send window'}
            </span>
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-muted">Contact</dt>
          <dd className="text-ink">
            {contact?.address ?? contact?.e164 ?? (contact?.linkedin ? 'LinkedIn profile saved' : 'no profile yet')}
          </dd>
        </div>
      </dl>

      {reasons ? <p className="mt-2 text-sm text-ink">{reasons}</p> : null}

      {lead.website ? (
        <p className="mt-2 text-sm">
          <a className="text-primary underline" href={lead.website} target="_blank" rel="noreferrer">
            {lead.domain ?? lead.website}
          </a>
        </p>
      ) : null}

      {lead.notes ? <p className="mt-2 whitespace-pre-wrap text-sm text-muted">{lead.notes}</p> : null}
    </article>
  );
}
