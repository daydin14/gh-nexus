import type { FailureAlert } from './metrics';

/**
 * Browser Notification delivery for in-tab failure alerts. There is no
 * backend and no service-worker push: alerts only fire while gh-nexus is
 * open in a tab. Permission is requested only from the explicit opt-in
 * click (Settings / watchlist toggle), never on page load.
 */

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export function notificationPermission(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

/** Ask for permission. Call only from a user gesture (the opt-in toggle). */
export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export interface AlertToast {
  id: string;
  title: string;
  body: string;
  url: string | null;
}

/**
 * Deliver one alert: a system notification when permission is granted,
 * otherwise null so the caller falls back to an in-app toast.
 */
export function notifyFailure(alert: FailureAlert): boolean {
  if (notificationPermission() !== 'granted') return false;
  try {
    const n = new Notification(`❌ ${alert.repo} — ${alert.workflowName} failed`, {
      body: `@${alert.username} · ${new Date(alert.createdAt).toLocaleString()}`,
      tag: `gh-nexus-run-${alert.runId}`,
    });
    n.onclick = () => {
      window.focus();
      window.open(alert.htmlUrl, '_blank', 'noreferrer');
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

/** Summary delivery when a poll finds more failures than the per-poll cap. */
export function notifyFailureSummary(count: number): boolean {
  if (notificationPermission() !== 'granted') return false;
  try {
    const n = new Notification(`❌ ${count} more workflow failures`, {
      body: 'Open the watchlist to see them all.',
      tag: 'gh-nexus-failures-summary',
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}
