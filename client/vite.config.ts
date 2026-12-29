import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages project site under /gh-nexus/.
// Clean-URL routing (BrowserRouter) + build-time index.html -> 404.html copy
// (see the "build" script in package.json) so deep links, refreshes, and
// shared ?user= URLs work cold, without a cached service worker masking a 404.
export default defineConfig({
  base: '/gh-nexus/',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // Registration is manual in src/pwa.ts (auto-reload on update +
      // hourly/focus update checks) — don't also inject a register script.
      injectRegister: false,
      includeAssets: ['favicon.svg', 'icons/*.png'],
      manifest: {
        name: 'gh-nexus — GitHub Dev Dashboard',
        short_name: 'gh-nexus',
        description:
          'Charts and metrics for any GitHub user: repositories, Pages sites, Actions runs, and deployments. No login needed.',
        theme_color: '#0d1117',
        background_color: '#0d1117',
        display: 'standalone',
        scope: '/gh-nexus/',
        start_url: '/gh-nexus/',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        // New deploys take over immediately; src/pwa.ts reloads once so
        // returning users never sit on a stale build.
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // SPA fallback for navigations when the SW is in control.
        navigateFallback: '/gh-nexus/index.html',
      },
    }),
  ],
});
