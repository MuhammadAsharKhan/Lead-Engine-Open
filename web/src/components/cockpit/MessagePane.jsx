import { Badge } from '../ui/Badge.jsx';
import { Button } from '../ui/Button.jsx';

/**
 * The draft, its character count and the guardrail result. The textarea edits a copy,
 * so the stored body and the A/B statistics stay clean.
 */
export function MessagePane({
  draft,
  body,
  onBodyChange,
  composed,
  channel,
  limit,
  problems,
  dirty,
  saving,
  onSaveEdit,
  onRegenerate,
  regenerating,
}) {
  const length = composed.text.length;
  const overLimit = channel === 'linkedin' && length > limit;

  return (
    <section className="rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Message</h2>
          {draft?.variant ? <Badge tone="neutral">Variant {draft.variant}</Badge> : null}
          {draft?.generatedBy ? <Badge tone="neutral">{draft.generatedBy}</Badge> : null}
        </div>
        <p className={`text-xs tabular-nums ${overLimit ? 'text-danger' : 'text-muted'}`}>
          {length} characters{channel === 'linkedin' ? ` / ${limit}` : ''}
        </p>
      </div>

      {draft?.needsHumanReview ? (
        <p className="mt-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
          This draft is marked for human review. Read it before you send.
        </p>
      ) : null}

      {draft ? (
        <>
          {draft.subject ? (
            <p className="mt-3 text-sm text-ink">
              <span className="text-muted">Subject: </span>
              {draft.subject}
            </p>
          ) : null}

          <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-muted" htmlFor="draft-body">
            Draft body
          </label>
          <textarea
            id="draft-body"
            className="mt-1 min-h-[140px] w-full rounded-md border border-line bg-bg px-3 py-2 text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            value={body}
            onChange={(event) => onBodyChange(event.target.value)}
          />

          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={onSaveEdit} disabled={!dirty || saving}>
              {saving ? 'Saving…' : 'Save edit'}
            </Button>
            <Button variant="ghost" onClick={onRegenerate} disabled={regenerating}>
              {regenerating ? 'Regenerating…' : 'Regenerate'}
            </Button>
          </div>

          {problems.length ? (
            <div role="alert" className="mt-3 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
              <p className="font-medium">This message cannot be opened yet:</p>
              <ul className="mt-1 list-disc pl-5">
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : (
        <div className="mt-3 rounded-md border border-line bg-surfaceAlt px-3 py-3 text-sm text-muted">
          No draft for this channel yet.{' '}
          <Button variant="secondary" size="sm" onClick={onRegenerate} disabled={regenerating}>
            {regenerating ? 'Generating…' : 'Generate a draft'}
          </Button>
        </div>
      )}
    </section>
  );
}
