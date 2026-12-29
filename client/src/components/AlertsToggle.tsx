import { useState } from 'react';
import {
  notificationPermission, requestNotificationPermission,
  type NotificationPermissionState,
} from '../lib/alerts';
import { ALERT_POLL_INTERVAL_MS } from '../lib/metrics';
import { useStore } from '../stores/store';

/**
 * Opt-in switch for in-tab failure alerts. Notification permission is
 * requested only here, on the explicit enable click. Shared by Settings
 * and the watchlist page.
 */
export default function AlertsToggle() {
  const enabled = useStore((s) => s.settings.failureAlerts);
  const setFailureAlerts = useStore((s) => s.setFailureAlerts);
  const watchlist = useStore((s) => s.watchlist);
  const lastAlertCheck = useStore((s) => s.lastAlertCheck);
  const [permission, setPermission] = useState<NotificationPermissionState>(
    notificationPermission(),
  );

  const minutes = Math.round(ALERT_POLL_INTERVAL_MS / 60000);

  return (
    <div>
      <label className="flex cursor-pointer items-center justify-between gap-4">
        <span className="text-sm text-base-content/70">
          Alert me when a watched account's workflow fails. Checks every{' '}
          {minutes} minutes <strong>while gh-nexus is open in a visible tab</strong> —
          there is no backend, so nothing fires when the app is closed.
        </span>
        <input
          type="checkbox"
          className="toggle toggle-primary shrink-0"
          checked={enabled}
          aria-label="Workflow failure alerts"
          onChange={async (e) => {
            if (e.target.checked) {
              // Permission ask happens only on this explicit opt-in click.
              setPermission(await requestNotificationPermission());
              setFailureAlerts(true);
            } else {
              setFailureAlerts(false);
            }
          }}
        />
      </label>
      <p className="mt-2 text-xs text-base-content/50">
        {enabled ? (
          <>
            On — watching {watchlist.length} account{watchlist.length === 1 ? '' : 's'},
            checking every {minutes} min while this tab is visible.
            {lastAlertCheck &&
              ` Last checked ${new Date(lastAlertCheck).toLocaleTimeString()}.`}{' '}
            {permission === 'granted'
              ? 'Browser notifications allowed.'
              : permission === 'denied'
                ? 'Browser notifications are blocked, so alerts appear as in-app toasts instead.'
                : permission === 'unsupported'
                  ? 'This browser has no Notification API, so alerts appear as in-app toasts.'
                  : 'Alerts appear as in-app toasts unless notifications are allowed.'}
          </>
        ) : (
          'Off. Turning this on asks for browser notification permission; without it, alerts still show as in-app toasts.'
        )}
      </p>
      {enabled && watchlist.length === 0 && (
        <p className="mt-1 text-xs text-warning">
          Your watchlist is empty — pin an account first, or there is nothing to alert on.
        </p>
      )}
    </div>
  );
}
