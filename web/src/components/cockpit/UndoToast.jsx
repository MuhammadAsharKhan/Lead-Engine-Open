import { useEffect, useState } from 'react';
import { Button } from '../ui/Button.jsx';

/** The 30 second window from `Setting.undoSeconds`, shown right after a send is recorded. */
export function UndoToast({ undo, onUndo, onExpire }) {
  const [secondsLeft, setSecondsLeft] = useState(undo?.seconds ?? 0);

  useEffect(() => {
    if (!undo) return undefined;
    setSecondsLeft(undo.seconds);
    const timer = setInterval(() => {
      setSecondsLeft((value) => {
        if (value <= 1) {
          clearInterval(timer);
          onExpire?.();
          return 0;
        }
        return value - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [undo, onExpire]);

  if (!undo || secondsLeft <= 0) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 right-4 z-40 flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink shadow-lg sm:left-auto sm:max-w-md"
    >
      <span>Send recorded. Undo while the window is open.</span>
      <Button size="sm" variant="secondary" onClick={onUndo}>
        Undo ({secondsLeft}s)
      </Button>
    </div>
  );
}
