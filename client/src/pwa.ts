/// <reference types="vite-plugin-pwa/client" />
import { registerSW } from 'virtual:pwa-register';

/**
 * Service-worker auto-update (same pattern as Power Panel): a new deploy
 * activates immediately and reloads once, so returning users never sit on a
 * stale build. Polls hourly and on tab focus for long-lived installed PWAs.
 * Cached snapshots/settings live in localStorage, so a reload is safe.
 */
export function registerPwa() {
  if (!('serviceWorker' in navigator)) return;
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      void updateSW(true);
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      const check = () => {
        registration.update().catch(() => {
          /* offline or transient — next check will retry */
        });
      };
      setInterval(check, 60 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
      });
    },
  });
}
