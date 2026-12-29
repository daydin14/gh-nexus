# GitHub Nexus Dashboard — Spec v0.1 (draft for David's decisions)

A dev dashboard ("nexus") for any GitHub user: type a username, get charts and
metrics across their repositories, GitHub Pages sites, Actions runs, and
deployments. No login, no backend. Optional personal access token unlocks
private repos, traffic, and a 5,000/hr rate limit.

Status: Phases 1–6 + polish merged + live 2026-12-29
(https://daydin14.github.io/gh-nexus/, v0.6.0). Polish round 2 v0.6.1
built locally 2026-12-29 — awaiting branch/PR + deploy: appearance
settings (density/card style/accent, persisted, instant preview), KPI
sparklines + period deltas, unified CI/deploy status chips, health-score
rings, sticky board header, skeleton shimmer, focus/reduced-motion
polish, themed heatmap tooltips, and a stat sub-line overflow fix. That
completes the planned feature list (13 of 14 proposed features; an
embeddable README badge was intentionally skipped to keep the app
backend-free).
Decisions locked by David 2026-12-29: name **gh-nexus**, repo
https://github.com/daydin14/gh-nexus (created by David), username-first with
optional token field in Phase 1, **Recharts**, **PWA**, **blank lookup**
landing, Phase 1 scope as specced. David generated a read-only fine-grained
PAT (Actions, Artifact metadata, Contents, Deployments, Environments, Issues,
Pages, Pull Requests, Dependabot alerts, Metadata — all Read;
Secrets/Variables/Webhooks/Workflows write removed at Muse's suggestion).
Token lives only in his browser localStorage.
Workflow: spec → decisions → phased branch + PR per phase, David reviews/merges,
manual-upload files zipped, live smoke test after deploy.

## Hard constraints

- **$0 running cost, no backend.** Static GitHub Pages hosting.
- **Username-first.** Text field is the front door; public data needs no auth.
  Shareable URLs (/?user=daydin14) so a recruiter can deep-link a dashboard.
- **Optional token, bring-your-own-key.** Fine-grained PAT pasted in Settings,
  stored in localStorage only, never in code/chat/server. Read-only scopes
  recommended in-app (Contents/Metadata/Actions read).
- **Rate-limit honesty.** Unauthenticated = 60 req/hr per IP. The app shows
  remaining quota, caches snapshots in localStorage with timestamps, and
  degrades gracefully (stale snapshot + banner) instead of erroring blank.
- **Export from day one.** JSON/CSV export of snapshot + computed metrics.

## GitHub API probe (done 2026-12-29, spec phase)

Unauthenticated calls from the build VM:
- `GET /users/daydin14` → 200. 15 public repos, 38 followers, account since 2016.
- `GET /users/daydin14/repos?per_page=100` → 200, all 15 repos in one call.
  Recent: daydin14.github.io, power-panel, flow-chat, terminal, chalkboard-games,
  file-converter, password-generator, JokerBlazor — most with `has_pages: true`.
- **Rate limit confirmed live:** `X-RateLimit-Limit: 60`, and the shared VM IP
  had already used 48/60 before our two calls. This is the strongest argument
  for aggressive caching + the optional token, and for batching: prefer
  list endpoints (1 call per repo-list, 1 per repo for runs) and lazy-load
  per-repo detail only when a repo card is opened.
- CORS: api.github.com allows browser calls. Authenticated limit 5,000/hr.

Call budget estimate for a full sync of a 15-repo account, unauthenticated:
profile 1 + repos 1 + languages ~15 (or skip: primary language is in repo list)
+ Actions runs for repos with workflows ~8 + deployments ~8 + events 1-3
≈ 25–40 calls. Fits in 60/hr for one lookup; caching makes repeats free.
Token mode: same sync is noise against 5,000/hr.

## Data model

Snapshot per username (localStorage, timestamped, exportable):

- **Profile**: login, name, avatar, bio, followers/following, created, orgs
- **Repo**: name, description, language, stars, forks, watchers, size, topics,
  license, homepage, has_pages, open_issues, pushed_at, created_at, archived
- **WorkflowRun**: repo, workflow name, status, conclusion, created/updated,
  duration (derived), event, branch, run_number, html_url
- **Deployment**: repo, environment, status (latest), created_at, ref
- **Event**: type (Push/PR/Issues/Release/Review...), repo, created_at
  (public events feed, ~300 events / 90 days max — GitHub's window)
- **PR stats** (Phase 2, search API): authored PRs merged/open, time-to-merge
- **Traffic** (Phase 3, token + push access): views/clones/referrers, 14-day

Derived metrics (pure functions, unit-tested on fixture snapshots):

- Deploy frequency (per week, per repo + total), shipping streak
- Actions success rate, median/p95 run duration, flaky workflow flags
- Push-to-live cycle time (commit → successful deploy run) where data allows
- Language breakdown (repo count + size-weighted), language over time
- Commit/activity heatmap (from events; labeled as public-events window)
- Repo health score: recent push + CI green + README/description + license
  + issues triaged — formula shown in-app, no black box
- Needs-attention board: failing workflows, stale repos with open issues,
  Pages sites whose last deploy failed

## Screens

1. **Landing / lookup** — big username field, recent lookups, example chips
   (daydin14 prefilled as the demo). Validates user exists before syncing.
2. **Overview** — profile header, KPI tiles (repos, stars, deploys/30d,
   CI success %, shipping streak, followers), deploy-frequency chart,
   language donut, activity heatmap, needs-attention strip.
3. **Repositories** — sortable/filterable cards or table: language, stars,
   last push, health score, Pages link, CI status dot. Click → repo detail.
4. **Repo detail** — runs history chart (duration + pass/fail), deployments
   timeline, languages, contributors (token/lazy), traffic (Phase 3).
5. **Actions** — cross-repo workflow board: currently failing, success-rate
   trend, slowest workflows, flaky list.
6. **Deployments / Sites** — every Pages site + environment: live URL,
   last deploy, status, cycle time.
7. **Settings** — optional token (with read-only scope instructions),
   cache management, export JSON/CSV, theme.

## Stack

Same as Power Panel: React 19 + Vite + TypeScript, Tailwind v4 + DaisyUI v5,
React Router (clean URLs + 404.html fallback shipped Phase 1 — Power Panel
lesson), Zustand, Vitest. Charts: Recharts, lazy-loaded with the board routes so the lookup landing
loads without the charting library. PWA installable with auto-update.
Repo: new GitHub repo created by David; Pages deploy via Actions.

## Phases

- **Phase 1 — Lookup + Overview + Repos.** Username lookup with shareable URL,
  snapshot cache + quota display, profile/KPI tiles, deploy-frequency and
  language charts, activity heatmap, repo cards with health score + CI dots,
  needs-attention strip, export, themes, deploy. Fixture-tested metrics;
  live-verified against daydin14 (public data, no token needed).
- **Phase 2 — Actions + Deployments depth.** Cross-repo Actions board,
  flaky/slow workflow detection, deployments/sites board with cycle time,
  repo detail pages, PR stats (merge rate, time-to-merge, OSS contributions).
- **Phase 3 — Token power-ups.** Private repos merged only when the saved
  token's owner matches the looked-up user (mismatch = public data + note);
  14-day traffic per repo + overview aggregate; Pages build status on sites
  board + repo detail; Actions billed minutes with run-time-totals fallback;
  read-only notifications summary; Settings token-status panel, token
  removal, clear-all-local-data. Exports include traffic/notifications/
  billing when loaded and never include the token.
- **Phase 4 — Visibility, compare, share, year, filters.** Private-repo
  toggle (Settings switch + header eye button, persisted, default on;
  off = public view with private repos removed at the data layer from all
  charts/KPIs/boards/exports, traffic/notifications/billing hidden);
  compare mode `/compare/:a/:b` with per-metric winners (private data only
  on the token owner's side, toggle permitting); client-side canvas PNG
  share card (avatar with initials fallback, respects public view);
  year-in-review `/u/:username/year/:year` with data-window limits stated
  in-app; repo filters (language/topic/visibility/archived/text) and sorts
  (pushed/stars/health/size/name) persisted per user.
- **Phase 5 — Gists, starred, people, calendar, alerts, releases.**
  Recent gists on overview (secret gists token-owner only, hidden in
  public view); starred board `/u/:username/starred` (starred-at dates,
  language/topic breakdown, caps noted); people explorer
  `/u/:username/people` (mutuals/one-way within loaded lists, 300 caps);
  true contribution calendar via GraphQL with year selector (token mode;
  hidden in public view because counts can include private
  contributions); Dependabot open-alert counts by severity (token owner,
  needs-attention integration, repo detail section, labeled
  disabled/no-permission states, hidden in public view); release asset
  download counts on repo detail + on-demand aggregate on overview.
- **Phase 6 — Watchlist + in-tab failure alerts.** Pin up to 12 usernames
  (persisted; add/remove from Lookup, dashboard headers, and the
  `/watchlist` board); cards show latest deploys, currently failing
  workflows, CI success, and last activity from cached snapshots, with
  stale badges, per-account refresh, refresh-stale, and refresh-all, all
  labeled with their quota cost. Private toggle respected (own private
  data only, toggle permitting; others always public). Opt-in failure
  alerts: 5-minute polling only while the tab is visible (paused when
  hidden, immediate check on return if due), Notification API permission
  requested only on the opt-in click, in-app toast fallback, dedupe by
  run id with persisted seen ids, first-enable seeding so old failures
  never flood, 24-hour recency cap, per-poll alert cap with summary,
  interval + last-checked shown. Labeled honestly: no backend and no
  service-worker push, so alerts only fire while the app is open.

## Verification plan

- Metric functions unit-tested against fixture snapshots with known answers.
- Live smoke against real public accounts (daydin14 + one large account to
  stress pagination) — possible here because no credentials are needed.
- Rate-limit path tested by simulating 403 + quota headers: app must show
  cached snapshot + clear banner, never a blank screen.
- Token mode verified by David in his browser (token never leaves it).

## Decisions (answered by David, 2026-12-29)

1. **Name** — gh-nexus. Repo: https://github.com/daydin14/gh-nexus
2. **Token UI timing** — Phase 1.
3. **Charts** — Recharts.
4. **PWA** — yes, installable with auto-update.
5. **Default landing** — blank lookup (no preloaded user).
6. **Phase 1 scope** — as specced.
