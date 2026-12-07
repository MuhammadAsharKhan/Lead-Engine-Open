import { CHANNEL_LABELS } from '../../lib/format.js';

/**
 * The active channel's counter. Amber from 80% of the cap, and a plain message at 100%.
 * Nothing is sent from here; the counter only describes the queue.
 */
export function DailyCounter({ channel, info, blocked }) {
  const cap = info?.cap ?? 0;
  const sent = info?.sent ?? 0;
  const percent = cap > 0 ? Math.min(100, (sent / cap) * 100) : 0;
  const tone = cap === 0 ? 'text-muted' : percent >= 100 ? 'text-danger' : percent >= 80 ? 'text-warning' : 'text-muted';

  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2">
      <p
        className="text-sm font-medium text-ink"
        aria-label={`${CHANNEL_LABELS[channel]} ${sent} / ${cap}`}
      >
        {CHANNEL_LABELS[channel]} <span className={`tabular-nums ${tone}`}>{sent} / {cap}</span>
      </p>
      <div className="mt-2 h-1.5 rounded-full bg-surfaceAlt">
        <div
          className={`h-1.5 rounded-full ${percent >= 100 ? 'bg-danger' : percent >= 80 ? 'bg-warning' : 'bg-primary'}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="mt-1 text-xs text-muted">
        {cap === 0
          ? 'Channel off (cap 0)'
          : blocked
            ? 'Daily cap reached. Mark sent is blocked unless you log an override.'
            : `${sent} sent today · ${info?.remaining ?? 0} left · ${info?.queue ?? 0} in the queue`}
      </p>
    </div>
  );
}
