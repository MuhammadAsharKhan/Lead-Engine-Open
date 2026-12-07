import { CHANNELS, CHANNEL_LABELS } from '../../lib/format.js';

const BASE =
  'flex min-h-[44px] shrink-0 flex-col items-start rounded-md border px-3 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60';

/** Channel tabs; a channel whose daily cap is 0 stays visible but disabled. */
export function ChannelTabs({ channel, counters, onChange }) {
  return (
    <div role="tablist" aria-label="Channel" className="flex gap-2 overflow-x-auto pb-1">
      {CHANNELS.map((value) => {
        const info = counters?.[value];
        const off = (info?.cap ?? 0) === 0;
        const active = channel === value;
        return (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={off}
            onClick={() => onChange(value)}
            className={`${BASE} ${active ? 'border-primary bg-primary/10 text-primary' : 'border-line bg-surface text-ink hover:bg-surfaceAlt'}`}
          >
            <span className="font-medium">{CHANNEL_LABELS[value]}</span>
            <span className="text-xs text-muted">
              {off ? 'Off in Settings' : `${info?.sent ?? 0} / ${info?.cap ?? 0}`}
            </span>
          </button>
        );
      })}
    </div>
  );
}
