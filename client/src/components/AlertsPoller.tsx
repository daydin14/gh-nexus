import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { shouldPoll } from '../lib/metrics';
import { useStore } from '../stores/store';

/**
 * Drives in-tab failure alerts app-wide: a 30s tick checks the poll gate
 * (enabled + tab visible + interval elapsed + non-empty watchlist), and
 * returning to a hidden tab checks immediately if due. Also renders the
 * in-app toast fallback. No backend, no service-worker push — alerts only
 * exist while gh-nexus is open.
 */
export default function AlertsPoller() {
  const enabled = useStore((s) => s.settings.failureAlerts);
  const watchlistCount = useStore((s) => s.watchlist.length);
  const lastAlertCheck = useStore((s) => s.lastAlertCheck);
  const toasts = useStore((s) => s.alertToasts);
  const dismissToast = useStore((s) => s.dismissToast);
  const pollFailures = useStore((s) => s.pollFailures);
  const busy = useRef(false);

  useEffect(() => {
    if (!enabled || watchlistCount === 0) return;
    const tick = () => {
      const due = shouldPoll({
        enabled,
        documentHidden: document.hidden,
        watchlistCount,
        lastCheckedMs: lastAlertCheck ? Date.parse(lastAlertCheck) : null,
        nowMs: Date.now(),
        busy: busy.current,
      });
      if (!due) return;
      busy.current = true;
      void pollFailures().finally(() => {
        busy.current = false;
      });
    };
    tick();
    const id = window.setInterval(tick, 30_000);
    const onVisible = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, watchlistCount, lastAlertCheck, pollFailures]);

  if (toasts.length === 0) return null;
  return (
    <div className="toast toast-end z-50" role="alert">
      {toasts.map((toast) => (
        <div key={toast.id} className="alert alert-error shadow-lg">
          <div className="min-w-0">
            <p className="font-semibold">{toast.title}</p>
            <p className="text-xs opacity-80">{toast.body}</p>
            <p className="mt-1 flex gap-3 text-xs">
              {toast.url && (
                <a href={toast.url} target="_blank" rel="noreferrer" className="link">
                  View run
                </a>
              )}
              <Link to="/watchlist" className="link" onClick={() => dismissToast(toast.id)}>
                Watchlist
              </Link>
            </p>
          </div>
          <button
            className="btn btn-ghost btn-xs"
            aria-label="Dismiss alert"
            onClick={() => dismissToast(toast.id)}
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
