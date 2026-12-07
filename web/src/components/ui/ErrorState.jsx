import { Button } from './Button.jsx';

export function ErrorState({ error, onRetry, title = 'Could not load this' }) {
  return (
    <div className="rounded-lg border border-danger/40 bg-surface px-4 py-8 text-center" role="alert">
      <p className="text-sm font-semibold text-danger">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted">
        {error?.message ?? 'The request failed. Check that the API is running.'}
      </p>
      {onRetry ? (
        <div className="mt-4 flex justify-center">
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </div>
      ) : null}
    </div>
  );
}
