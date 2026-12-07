import { useId } from 'react';

const FIELD_CLASS =
  'w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-primary focus:outline-none';

function FieldFrame({ id, label, hint, error, children }) {
  return (
    <div className="w-full">
      {label ? (
        <label htmlFor={id} className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">
          {label}
        </label>
      ) : null}
      {children}
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
      {error ? <p className="mt-1 text-xs text-danger">{error}</p> : null}
    </div>
  );
}

export function Input({ label, hint, error, id, className = '', ...props }) {
  const fallbackId = useId();
  const fieldId = id ?? fallbackId;
  return (
    <FieldFrame id={fieldId} label={label} hint={hint} error={error}>
      <input id={fieldId} className={`${FIELD_CLASS} ${className}`} {...props} />
    </FieldFrame>
  );
}

export function Textarea({ label, hint, error, id, className = '', rows = 4, ...props }) {
  const fallbackId = useId();
  const fieldId = id ?? fallbackId;
  return (
    <FieldFrame id={fieldId} label={label} hint={hint} error={error}>
      <textarea id={fieldId} rows={rows} className={`${FIELD_CLASS} ${className}`} {...props} />
    </FieldFrame>
  );
}
