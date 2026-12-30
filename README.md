# gh-nexus

[![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://reactjs.org/)
[![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![daisyUI](https://img.shields.io/badge/daisyUI-1ad1a5?style=for-the-badge&logo=daisyui&logoColor=white)](https://daisyui.com/)

Charts and metrics for any GitHub user — repositories, GitHub Pages sites,
Actions runs, and deployments. Type a username, get a dashboard. No login,
no backend, $0 to run.

Shareable deep links: `/gh-nexus/u/<username>` (also `?user=<username>`
on the root URL).

## What it shows

- Profile header + KPI tiles: repositories, total stars, deploys/30d,
  CI success %, shipping streak, followers
- Deploy-frequency chart (12 weeks) and language donut (Recharts)
- Public-activity heatmap (26 weeks, from GitHub's public events feed)
- Repo cards with health scores (formula printed on the page — no black box),
  CI status badges, and live-site links
- Needs-attention strip: failing latest CI runs, stale repos with open issues
- Snapshot caching in localStorage with API-quota display, graceful
  stale-data banner on rate limits, JSON/CSV export
- Installable PWA with auto-update; dark/light + theme chooser
- **Actions board**: currently failing workflows, 12-week success-rate trend,
  slowest workflows, flaky detection (both outcomes, 4+ decided runs, 3+
  outcome flips), per-workflow table
- **Deployments & sites board**: every Pages site / environment with latest
  deployment status, live URL, last deploy, and median push-to-live cycle
  time (head-commit → deployment success)
- **Repo detail pages**: run-history duration/outcome chart, language
  breakdown by bytes, top contributors, deployments timeline
- **Pull request stats**: authored/merged/open, merge rate, median
  time-to-merge, open-source contributions in other people's repos
  (search API, cached 1 hour)
- Fast first load: chart-heavy boards are lazy-loaded routes, so the lookup
  page opens without the charting library; loading skeletons and friendly
  empty states throughout; tables and charts scroll inside their cards on
  narrow screens
- With a token saved, deployment status is fetched for every deployment in
  the timeline; without one, only the latest per environment (rate budget)
- **Token power-ups** (when the saved token belongs to the user being
  viewed): private repos merged in (marked private, visible only in that
  browser), 14-day traffic per repo (views/clones chart, referrers, popular
  paths) with an aggregate tile on the overview, latest GitHub Pages build
  status on the sites board and repo pages, Actions billed minutes when
  GitHub returns them (run-time totals from loaded runs otherwise), and a
  read-only notifications summary. A token for a different user still
  raises the rate limit but sees public data only, with a note saying so.
- Settings shows token status (owner, scopes when GitHub exposes them,
  remaining quota), token removal, and clear-all-local-data
- **Private-repo toggle**: eye button on the dashboard header (and a switch
  in Settings) flips between token-owner view and a public view that
  excludes private repos from every chart, KPI, board, and export — safe
  for screensharing and demos
- **Compare mode** (`/gh-nexus/compare/<a>/<b>`): two users side by side —
  KPIs with per-metric winners, deploy frequency, language donuts.
  Shareable; private data only ever counts on the token owner's own side
  while the toggle is on
- **Share card**: one-click downloadable PNG summary card (avatar, headline
  stats, language bar), drawn locally on a canvas; respects public view
- **Year in review** (`/gh-nexus/u/<username>/year/<year>`): deploys,
  busiest month, longest streak, top repo, PRs merged, language shift —
  with the loaded-data window limits stated on the page
- **Repo filters**: language, topic, visibility, archived status, text
  search, and sorts (pushed/stars/health/size/name), remembered per user
- **Gists**: recent gists on the overview with language and file counts;
  secret gists appear only for the token owner with private visibility on
- **Starred board** (`/gh-nexus/u/<username>/starred`): starred repos with
  starred-at dates, language donut, top topics, recently starred and
  biggest repos starred, filter + CSV export
- **People explorer** (`/gh-nexus/u/<username>/people`): followers,
  following, mutuals, and one-way follows, computed within the loaded
  lists (up to 300 each)
- **True contribution calendar**: GitHub's GraphQL contribution calendar
  with a year selector (token mode — GraphQL has no unauthenticated
  access). Counts can include private contributions, so it is hidden in
  public view, where the public-events heatmap shows instead
- **Security alerts**: open Dependabot alerts per repo by severity
  (token owner, Dependabot alerts read permission), rolled up on the
  overview, integrated into needs-attention, detailed on repo pages;
  repos with alerts disabled or missing permission are labeled, and the
  whole section hides in public view
- **Release downloads**: per-release asset download counts on repo pages
  and an on-demand aggregate tile on the overview
- **Watchlist** (`/gh-nexus/watchlist`): pin up to 12 accounts and see each
  one's latest deploys, currently failing workflows, CI success, and last
  activity in one board, read from cached snapshots with stale badges and
  per-account / refresh-stale / refresh-all controls that state their quota
  cost. Pin from the lookup page, recent lookups, or any dashboard header.
  Private data only ever appears on the token owner's own card, and only
  while the private toggle is on
- **In-tab failure alerts**: opt-in (Settings or the watchlist) polling of
  watched accounts every 5 minutes while the tab is visible, with a browser
  notification on new workflow failures — or an in-app toast when
  notifications are blocked. Deduplicated by run id, capped per poll, and
  honest about its limit: no backend means alerts only fire while the app
  is open
- **Appearance settings**: density (comfortable/compact), card style
  (flat/elevated/glass), and accent color, applied instantly and remembered
  per browser alongside the theme. KPI tiles carry sparklines and
  vs-previous-period deltas where the data supports them, CI/deploy states
  use one consistent status chip (pulsing dot while in progress), repo
  health is a radial ring, and board tabs + the private toggle stay pinned
  while scrolling

## How the data works

Everything comes from the public GitHub REST API, called directly from the
browser. Unauthenticated limit: **60 requests/hour per IP** — a full sync is
~15 calls (profile + repos + events + workflow runs for the 12 most recently
active repos), and snapshots are cached so repeat views are free. Phase 2
boards load lazily per page (deployments, PR search, repo detail) and cache
the same way; partial data shows warnings instead of failing.

### Optional token

Settings accepts a **read-only fine-grained personal access token**, stored
only in your browser's localStorage and sent only to api.github.com. It raises
the limit to 5,000/hour and unlocks the token power-ups below.

Generate one at GitHub → Settings → Developer settings → Fine-grained
personal access tokens, with read-only permissions:

Actions · Artifact metadata · Contents · Deployments · Environments ·
Issues · Pages · Pull Requests · Dependabot alerts · Metadata (automatic)

Do **not** grant Secrets, Variables, Webhooks, or any write permission — a
dashboard only ever looks. Never paste the token into chat or code.

## Run locally

```bash
cd client
npm install
npm run dev        # http://localhost:5173/gh-nexus/
npm test           # Vitest metric tests
npm run typecheck
npm run build      # production build + dist/404.html SPA fallback copy
npm run preview    # serve the production build
```

## Deploy (GitHub Pages)

1. Repo Settings → Pages → Source: **GitHub Actions**
2. Push/merge to `master` — `.github/workflows/deploy.yml` builds `client/`
   and deploys. CI (`.github/workflows/ci.yml`) runs typecheck, tests, build.
3. Verify cold: open the deployed `/gh-nexus/u/<username>` URL directly
   in a fresh browser and refresh on it (deep links rely on the build-time
   `404.html` copy, not a cached service worker).

## Roadmap

- Phase 4 is in: private-repo toggle, compare mode, share card, year in
  review, repo filter upgrades.
- Phase 5 is in: gists, starred-repo breakdown, people explorer, true
  contribution calendar (GraphQL, token mode), Dependabot security-alert
  counts, release download counts.
- Phase 6 is in: multi-account watchlist and in-tab workflow-failure
  alerts (5-minute visible-tab polling; no backend). That completes the
  planned feature list — an embeddable README badge was considered and
  intentionally skipped, since it would need a server and the app is
  deliberately backend-free.
- Polish round 2 (v0.6.1): appearance settings (density, card style,
  accent), KPI sparklines/deltas, unified status chips, health rings,
  sticky board header, skeleton shimmer, themed heatmap tooltips.

Spec: [SPEC.md](SPEC.md).
