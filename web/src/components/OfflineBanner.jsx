import { useEffect, useState } from 'react';

/** A quiet banner while the browser is offline, so a failed save is never a mystery. */
export function OfflineBanner() {
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);

  useEffect(() => {
    const online = () => setOffline(false);
    const gone = () => setOffline(true);
    window.addEventListener('online', online);
    window.addEventListener('offline', gone);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', gone);
    };
  }, []);

  if (!offline) return null;
  return (
    <p role="status" className="border-b border-warning/40 bg-warning/10 px-4 py-2 text-center text-sm text-warning">
      You are offline. Nothing will save until the connection is back.
    </p>
  );
}
