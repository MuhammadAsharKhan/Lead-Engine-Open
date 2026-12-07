import { useId } from 'react';

export function Select({ label, hint, error, id, className = '', children, ...props }) {
  const fallbackId = useId();
  const fieldId = id ?? fallbackId;
  return (
    <div className="w-full">
      {label ? (
        <label htmlFor={fieldId} className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">
          {label}
        </label>
      ) : null}
      <select
        id={fieldId}
        className={`w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none ${className}`}
        {...props}
      >
        {children}
      </select>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
      {error ? <p className="mt-1 text-xs text-danger">{error}</p> : null}
    </div>
  );
}
