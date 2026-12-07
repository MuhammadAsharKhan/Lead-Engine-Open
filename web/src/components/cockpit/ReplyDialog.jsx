import { useEffect, useState } from 'react';
import { Button } from '../ui/Button.jsx';
import { Dialog } from '../ui/Dialog.jsx';

const REPLY_TYPES = [
  { value: 'positive', label: 'Positive' },
  { value: 'question', label: 'Question' },
  { value: 'not_now', label: 'Not now' },
  { value: 'not_interested', label: 'Not interested' },
  { value: 'wrong_person', label: 'Wrong person' },
];

/** Log what the lead replied, exactly as DOC-4 section 6 describes it. */
export function ReplyDialog({ open, onClose, onSubmit, pending = false }) {
  const [replyType, setReplyType] = useState('positive');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (open) {
      setReplyType('positive');
      setNote('');
    }
  }, [open]);

  return (
    <Dialog
      open={open}
      title="Log a reply"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={() => onSubmit(replyType, note.trim())} disabled={pending}>
            {pending ? 'Saving…' : 'Save reply'}
          </Button>
        </>
      }
    >
      <label className="block text-xs font-semibold uppercase tracking-wide text-muted" htmlFor="reply-type">
        Reply type
      </label>
      <select
        id="reply-type"
        className="mt-1 min-h-[44px] w-full rounded-md border border-line bg-bg px-3 py-2 text-sm text-ink"
        value={replyType}
        onChange={(event) => setReplyType(event.target.value)}
      >
        {REPLY_TYPES.map((type) => (
          <option key={type.value} value={type.value}>
            {type.label}
          </option>
        ))}
      </select>

      <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-muted" htmlFor="reply-note">
        Note (optional)
      </label>
      <textarea
        id="reply-note"
        className="mt-1 min-h-[90px] w-full rounded-md border border-line bg-bg px-3 py-2 text-sm text-ink"
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
    </Dialog>
  );
}
