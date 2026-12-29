import type {
  AlertSeverity, BillingSummary, ContributionDay, Deployment, GhEvent,
  GistItem, NotificationItem, Person, PrItem, Repo, RepoAlerts,
  RepoReleases, RepoTraffic, Snapshot, StarredItem, WorkflowRun,
} from './types';

/**
 * Pure metric functions over a Snapshot. Every formula here is shown in the
 * UI (no black boxes) and unit-tested against fixture snapshots.
 */

const DAY = 24 * 60 * 60 * 1000;

export function isDeployRun(run: WorkflowRun): boolean {
  return /deploy|pages/i.test(run.workflowName);
}

export function successfulDeploys(runs: WorkflowRun[]): WorkflowRun[] {
  return runs.filter((r) => r.conclusion === 'success' && isDeployRun(r));
}

export function deploysInLastDays(runs: WorkflowRun[], days: number, now: Date): number {
  const cutoff = now.getTime() - days * DAY;
  return successfulDeploys(runs).filter((r) => Date.parse(r.createdAt) >= cutoff).length;
}

export interface WeekBucket {
  weekStart: string; // ISO date (Monday)
  label: string;
  deploys: number;
  runs: number;
}

/** Deploy + total run counts per week for the last `weeks` weeks (oldest first). */
export function deployFrequency(runs: WorkflowRun[], weeks: number, now: Date): WeekBucket[] {
  const buckets: WeekBucket[] = [];
  const monday = startOfWeek(now);
  for (let i = weeks - 1; i >= 0; i--) {
    const start = new Date(monday.getTime() - i * 7 * DAY);
    buckets.push({
      weekStart: start.toISOString().slice(0, 10),
      label: start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      deploys: 0,
      runs: 0,
    });
  }
  const firstStart = Date.parse(buckets[0].weekStart);
  for (const run of runs) {
    const t = Date.parse(run.createdAt);
    if (t < firstStart) continue;
    const idx = Math.floor((t - firstStart) / (7 * DAY));
    if (idx < 0 || idx >= buckets.length) continue;
    buckets[idx].runs += 1;
    if (run.conclusion === 'success' && isDeployRun(run)) buckets[idx].deploys += 1;
  }
  return buckets;
}

function startOfWeek(d: Date): Date {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = (date.getUTCDay() + 6) % 7; // Monday = 0
  date.setUTCDate(date.getUTCDate() - dow);
  return date;
}

/** Success % over completed runs that passed or failed (cancelled/skipped excluded). */
export function ciSuccessRate(runs: WorkflowRun[]): number | null {
  const decided = runs.filter((r) => r.conclusion === 'success' || r.conclusion === 'failure');
  if (decided.length === 0) return null;
  const ok = decided.filter((r) => r.conclusion === 'success').length;
  return Math.round((ok / decided.length) * 100);
}

export function medianDurationSec(runs: WorkflowRun[]): number | null {
  const ds = runs
    .map((r) => r.durationSec)
    .filter((d): d is number => d !== null && d >= 0)
    .sort((a, b) => a - b);
  if (ds.length === 0) return null;
  const mid = Math.floor(ds.length / 2);
  return ds.length % 2 ? ds[mid] : Math.round((ds[mid - 1] + ds[mid]) / 2);
}

/**
 * Shipping streak: consecutive days with activity (public event or workflow
 * run), counting back from today; if today has none yet, from yesterday.
 */
export function shippingStreak(events: GhEvent[], runs: WorkflowRun[], now: Date): number {
  const days = new Set<string>();
  for (const e of events) days.add(e.createdAt.slice(0, 10));
  for (const r of runs) days.add(r.createdAt.slice(0, 10));
  let cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (!days.has(cursor.toISOString().slice(0, 10))) {
    cursor = new Date(cursor.getTime() - DAY);
    if (!days.has(cursor.toISOString().slice(0, 10))) return 0;
  }
  let streak = 0;
  while (days.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor = new Date(cursor.getTime() - DAY);
  }
  return streak;
}

export interface LanguageSlice {
  language: string;
  repos: number;
  sizeKb: number;
}

/** Language breakdown by primary language: repo count and size-weighted. */
export function languageBreakdown(repos: Repo[]): LanguageSlice[] {
  const map = new Map<string, LanguageSlice>();
  for (const repo of repos) {
    if (repo.fork || repo.archived) continue;
    const lang = repo.language ?? 'Other';
    const slice = map.get(lang) ?? { language: lang, repos: 0, sizeKb: 0 };
    slice.repos += 1;
    slice.sizeKb += repo.sizeKb;
    map.set(lang, slice);
  }
  return [...map.values()].sort((a, b) => b.sizeKb - a.sizeKb || b.repos - a.repos);
}

/** Latest completed run per repo (for CI status dots). */
export function latestRunByRepo(runs: WorkflowRun[]): Map<string, WorkflowRun> {
  const map = new Map<string, WorkflowRun>();
  for (const run of runs) {
    const existing = map.get(run.repo);
    if (!existing || Date.parse(run.createdAt) > Date.parse(existing.createdAt)) {
      map.set(run.repo, run);
    }
  }
  return map;
}

/**
 * Repo health score, 0–100. Formula (also shown in the UI):
 *  - Recent push: 30 pts, decaying linearly to 0 at 180 days
 *  - CI: 25 pts if latest run succeeded, 0 if it failed, 12 if no runs fetched
 *  - Description present: 15 pts
 *  - License present: 10 pts
 *  - Homepage or GitHub Pages: 10 pts
 *  - Issues triaged: 10 pts at 0 open, decaying to 0 at 20+ open
 */
export function healthScore(repo: Repo, latestRun: WorkflowRun | undefined, now: Date): number {
  const daysSincePush = Math.max(0, (now.getTime() - Date.parse(repo.pushedAt)) / DAY);
  const recency = 30 * Math.max(0, 1 - daysSincePush / 180);
  const ci = !latestRun ? 12 : latestRun.conclusion === 'success' ? 25 : latestRun.conclusion === 'failure' ? 0 : 12;
  const description = repo.description ? 15 : 0;
  const license = repo.license ? 10 : 0;
  const site = repo.homepage || repo.hasPages ? 10 : 0;
  const issues = 10 * Math.max(0, 1 - repo.openIssues / 20);
  return Math.round(recency + ci + description + license + site + issues);
}

export interface AttentionItem {
  kind: 'failing-ci' | 'stale-issues' | 'security-alerts';
  repo: string;
  detail: string;
  url: string;
}

/**
 * Failing latest CI runs + stale repos (>90d no push) that still have open
 * issues + repos with open Dependabot alerts (Phase 5, when loaded).
 */
export function needsAttention(snap: Snapshot, now: Date, alerts: RepoAlerts[] = []): AttentionItem[] {
  const items: AttentionItem[] = [];
  const latest = latestRunByRepo(snap.runs);
  for (const repo of snap.repos) {
    if (repo.archived) continue;
    const run = latest.get(repo.name);
    if (run && run.conclusion === 'failure') {
      items.push({
        kind: 'failing-ci',
        repo: repo.name,
        detail: `Latest run failed: ${run.workflowName} #${run.runNumber}`,
        url: run.htmlUrl,
      });
    }
    const days = (now.getTime() - Date.parse(repo.pushedAt)) / DAY;
    if (days > 90 && repo.openIssues > 0) {
      items.push({
        kind: 'stale-issues',
        repo: repo.name,
        detail: `${repo.openIssues} open issue${repo.openIssues === 1 ? '' : 's'}, no push in ${Math.floor(days)} days`,
        url: `${repo.htmlUrl}/issues`,
      });
    }
  }
  for (const repoAlerts of alerts) {
    if (repoAlerts.state !== 'ok' || repoAlerts.total === 0) continue;
    const repo = snap.repos.find((r) => r.name === repoAlerts.repo);
    if (!repo || repo.archived) continue;
    const worst = worstSeverity(repoAlerts.bySeverity);
    items.push({
      kind: 'security-alerts',
      repo: repoAlerts.repo,
      detail: `${repoAlerts.total}${repoAlerts.truncated ? '+' : ''} open Dependabot alert${repoAlerts.total === 1 ? '' : 's'}${worst ? ` (worst: ${worst})` : ''}`,
      url: `${repo.htmlUrl}/security/dependabot`,
    });
  }
  return items;
}

export interface HeatmapCell {
  date: string;
  count: number;
}

/** Events per day for the last `weeks` weeks, oldest first, for the heatmap. */
export function activityHeatmap(events: GhEvent[], weeks: number, now: Date): HeatmapCell[] {
  const counts = new Map<string, number>();
  for (const e of events) {
    const day = e.createdAt.slice(0, 10);
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  const cells: HeatmapCell[] = [];
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = new Date(today.getTime() - (weeks * 7 - 1) * DAY);
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(start.getTime() + i * DAY);
    const key = d.toISOString().slice(0, 10);
    cells.push({ date: key, count: counts.get(key) ?? 0 });
  }
  return cells;
}

export function totalStars(repos: Repo[]): number {
  return repos.reduce((sum, r) => sum + r.stars, 0);
}

/* ---------------- Phase 2: Actions board ---------------- */

export interface WorkflowStat {
  repo: string;
  workflowName: string;
  runs: number;
  decided: number;
  successes: number;
  failures: number;
  /** Success % over decided runs, null if none decided. */
  successRate: number | null;
  medianDurationSec: number | null;
  p95DurationSec: number | null;
  latestConclusion: string | null;
  latestRunAt: string | null;
  latestRunUrl: string | null;
  /** Outcome flips between consecutive decided runs (oldest→newest). */
  flips: number;
  /** Flaky = both outcomes seen, >=4 decided runs, >=3 flips. */
  flaky: boolean;
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

/** Per-workflow aggregates across all repos, most runs first. */
export function workflowStats(runs: WorkflowRun[]): WorkflowStat[] {
  const groups = new Map<string, WorkflowRun[]>();
  for (const run of runs) {
    const key = `${run.repo}\n${run.workflowName}`;
    const list = groups.get(key) ?? [];
    list.push(run);
    groups.set(key, list);
  }
  const stats: WorkflowStat[] = [];
  for (const list of groups.values()) {
    const sorted = [...list].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    const decided = sorted.filter((r) => r.conclusion === 'success' || r.conclusion === 'failure');
    const successes = decided.filter((r) => r.conclusion === 'success').length;
    const failures = decided.length - successes;
    let flips = 0;
    for (let i = 1; i < decided.length; i++) {
      if (decided[i].conclusion !== decided[i - 1].conclusion) flips += 1;
    }
    const durations = sorted
      .map((r) => r.durationSec)
      .filter((d): d is number => d !== null && d >= 0)
      .sort((a, b) => a - b);
    const latest = sorted[sorted.length - 1];
    stats.push({
      repo: latest.repo,
      workflowName: latest.workflowName,
      runs: sorted.length,
      decided: decided.length,
      successes,
      failures,
      successRate: decided.length ? Math.round((successes / decided.length) * 100) : null,
      medianDurationSec: medianDurationSec(sorted),
      p95DurationSec: percentile(durations, 95),
      latestConclusion: latest.conclusion ?? latest.status,
      latestRunAt: latest.createdAt,
      latestRunUrl: latest.htmlUrl,
      flips,
      flaky: successes > 0 && failures > 0 && decided.length >= 4 && flips >= 3,
    });
  }
  return stats.sort((a, b) => b.runs - a.runs || a.repo.localeCompare(b.repo));
}

/** Workflows whose latest decided run failed. */
export function currentlyFailing(stats: WorkflowStat[]): WorkflowStat[] {
  return stats.filter((s) => s.latestConclusion === 'failure');
}

export interface TrendBucket {
  weekStart: string;
  label: string;
  successes: number;
  failures: number;
  /** Success % that week, null if no decided runs. */
  rate: number | null;
}

/** Weekly CI success-rate trend for the last `weeks` weeks (oldest first). */
export function successTrend(runs: WorkflowRun[], weeks: number, now: Date): TrendBucket[] {
  const buckets: TrendBucket[] = [];
  const monday = startOfWeek(now);
  for (let i = weeks - 1; i >= 0; i--) {
    const start = new Date(monday.getTime() - i * 7 * DAY);
    buckets.push({
      weekStart: start.toISOString().slice(0, 10),
      label: start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      successes: 0,
      failures: 0,
      rate: null,
    });
  }
  const firstStart = Date.parse(buckets[0].weekStart);
  for (const run of runs) {
    if (run.conclusion !== 'success' && run.conclusion !== 'failure') continue;
    const t = Date.parse(run.createdAt);
    if (t < firstStart) continue;
    const idx = Math.floor((t - firstStart) / (7 * DAY));
    if (idx < 0 || idx >= buckets.length) continue;
    if (run.conclusion === 'success') buckets[idx].successes += 1;
    else buckets[idx].failures += 1;
  }
  for (const b of buckets) {
    const decided = b.successes + b.failures;
    b.rate = decided ? Math.round((b.successes / decided) * 100) : null;
  }
  return buckets;
}

/* ---------------- Phase 2: Deployments / sites ---------------- */


/**
 * Push-to-live cycle time (seconds) for one successful deployment:
 * head-commit time of the matching deploy run → deployment success time.
 * Falls back to run start when the commit time is unknown. Null when no
 * matching run can be identified.
 */
export function cycleTimeSec(deployment: Deployment, runs: WorkflowRun[]): number | null {
  if (deployment.state !== 'success') return null;
  const liveAt = Date.parse(deployment.stateAt ?? deployment.createdAt);
  const candidates = runs.filter(
    (r) => r.repo === deployment.repo && isDeployRun(r) && Date.parse(r.createdAt) <= liveAt,
  );
  if (candidates.length === 0) return null;
  // Prefer exact SHA match; otherwise the deploy run that started closest
  // before the deployment went live.
  const bySha = deployment.sha
    ? candidates.find((r) => r.headSha && r.headSha === deployment.sha)
    : undefined;
  const run = bySha ?? candidates.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  const startAt = Date.parse(run.headCommitAt ?? run.createdAt);
  const sec = Math.round((liveAt - startAt) / 1000);
  return sec >= 0 ? sec : null;
}

export function medianCycleTimeSec(deployments: Deployment[], runs: WorkflowRun[]): number | null {
  const values = deployments
    .map((d) => cycleTimeSec(d, runs))
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  if (values.length === 0) return null;
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : Math.round((values[mid - 1] + values[mid]) / 2);
}

export interface SiteRow {
  repo: string;
  environment: string;
  liveUrl: string | null;
  lastDeployAt: string | null;
  state: string | null;
  cycleTimeSec: number | null;
  repoUrl: string;
}

/**
 * One row per repo+environment with deployments, plus Pages repos that have
 * a live site but no deployment records. Newest deploy first.
 */
export function sitesBoard(repos: Repo[], deployments: Deployment[], runs: WorkflowRun[]): SiteRow[] {
  const rows: SiteRow[] = [];
  const byKey = new Map<string, Deployment>();
  for (const d of deployments) {
    const key = `${d.repo}\n${d.environment}`;
    const existing = byKey.get(key);
    if (!existing || Date.parse(d.createdAt) > Date.parse(existing.createdAt)) byKey.set(key, d);
  }
  const reposWithDeployments = new Set<string>();
  for (const d of byKey.values()) {
    reposWithDeployments.add(d.repo);
    const repo = repos.find((r) => r.name === d.repo);
    rows.push({
      repo: d.repo,
      environment: d.environment,
      liveUrl: d.environmentUrl ?? repo?.homepage ??
        (repo?.hasPages ? `https://${repo.fullName.split('/')[0]}.github.io/${repo.name}/` : null),
      lastDeployAt: d.stateAt ?? d.createdAt,
      state: d.state,
      cycleTimeSec: cycleTimeSec(d, runs),
      repoUrl: repo?.htmlUrl ?? `https://github.com/${d.repo}`,
    });
  }
  for (const repo of repos) {
    if (repo.archived || reposWithDeployments.has(repo.name)) continue;
    if (!repo.hasPages && !repo.homepage) continue;
    rows.push({
      repo: repo.name,
      environment: repo.hasPages ? 'github-pages' : 'homepage',
      liveUrl: repo.homepage ?? `https://${repo.fullName.split('/')[0]}.github.io/${repo.name}/`,
      lastDeployAt: null,
      state: null,
      cycleTimeSec: null,
      repoUrl: repo.htmlUrl,
    });
  }
  return rows.sort((a, b) => Date.parse(b.lastDeployAt ?? '1970') - Date.parse(a.lastDeployAt ?? '1970'));
}

/* ---------------- Phase 2: PR stats ---------------- */

export interface PrStats {
  total: number;
  merged: number;
  open: number;
  closedUnmerged: number;
  /** Merged / (merged + closed-unmerged), %; null if none decided. */
  mergeRate: number | null;
  medianTimeToMergeHours: number | null;
  /** PRs targeting repos owned by someone else. */
  oss: number;
  ossMerged: number;
  ownRepo: number;
}

export function aggregatePrStats(items: PrItem[], username: string): PrStats {
  const mergedItems = items.filter((p) => p.mergedAt !== null);
  const open = items.filter((p) => p.state === 'open').length;
  const closedUnmerged = items.filter((p) => p.state === 'closed' && p.mergedAt === null).length;
  const decided = mergedItems.length + closedUnmerged;
  const mergeHours = mergedItems
    .map((p) => (Date.parse(p.mergedAt as string) - Date.parse(p.createdAt)) / 3_600_000)
    .filter((h) => h >= 0)
    .sort((a, b) => a - b);
  let medianMerge: number | null = null;
  if (mergeHours.length) {
    const mid = Math.floor(mergeHours.length / 2);
    medianMerge = Math.round(
      (mergeHours.length % 2 ? mergeHours[mid] : (mergeHours[mid - 1] + mergeHours[mid]) / 2) * 10,
    ) / 10;
  }
  const isOss = (p: PrItem) => p.repoFullName.split('/')[0].toLowerCase() !== username.toLowerCase();
  return {
    total: items.length,
    merged: mergedItems.length,
    open,
    closedUnmerged,
    mergeRate: decided ? Math.round((mergedItems.length / decided) * 100) : null,
    medianTimeToMergeHours: medianMerge,
    oss: items.filter(isOss).length,
    ossMerged: mergedItems.filter(isOss).length,
    ownRepo: items.filter((p) => !isOss(p)).length,
  };
}

/* ---------------- Phase 3: token power-ups ---------------- */

/** Case-insensitive token-owner vs looked-up-user match. */
export function tokenOwnerMatches(owner: string | null | undefined, username: string): boolean {
  return Boolean(owner) && (owner as string).toLowerCase() === username.toLowerCase();
}

/**
 * Merge public repos with the token owner's repos (which include private
 * ones). Dedupe by repo id — the owner listing wins, since it carries the
 * private flag and fresher fields. Sorted most-recently-pushed first.
 */
export function mergeRepos(publicRepos: Repo[], ownerRepos: Repo[]): Repo[] {
  const byId = new Map<number, Repo>();
  for (const r of publicRepos) byId.set(r.id, r);
  for (const r of ownerRepos) byId.set(r.id, r);
  return [...byId.values()].sort((a, b) => Date.parse(b.pushedAt) - Date.parse(a.pushedAt));
}

export interface TrafficAggregate {
  totalViews: number;
  totalViewUniques: number;
  totalClones: number;
  totalCloneUniques: number;
  reposWithTraffic: number;
  topByViews: { repo: string; views: number; uniques: number }[];
}

/** Aggregate 14-day traffic across repos (errored repos excluded from totals). */
export function aggregateTraffic(repos: RepoTraffic[], topN = 5): TrafficAggregate {
  const ok = repos.filter((r) => !r.error);
  return {
    totalViews: ok.reduce((s, r) => s + r.views.count, 0),
    totalViewUniques: ok.reduce((s, r) => s + r.views.uniques, 0),
    totalClones: ok.reduce((s, r) => s + r.clones.count, 0),
    totalCloneUniques: ok.reduce((s, r) => s + r.clones.uniques, 0),
    reposWithTraffic: ok.length,
    topByViews: [...ok]
      .sort((a, b) => b.views.count - a.views.count)
      .slice(0, topN)
      .map((r) => ({ repo: r.repo, views: r.views.count, uniques: r.views.uniques })),
  };
}

export interface WorkflowTiming {
  repo: string;
  workflowName: string;
  runs: number;
  totalMinutes: number;
}

/**
 * Fallback Actions-minutes metric from loaded runs: wall-clock run minutes
 * per workflow (not GitHub's billed minutes, which apply OS multipliers —
 * labeled as such in the UI).
 */
export function workflowTimingTotals(runs: WorkflowRun[]): { totalMinutes: number; byWorkflow: WorkflowTiming[] } {
  const map = new Map<string, WorkflowTiming>();
  let totalSec = 0;
  for (const r of runs) {
    if (r.durationSec === null) continue;
    totalSec += r.durationSec;
    const key = `${r.repo}\n${r.workflowName}`;
    const entry = map.get(key) ?? { repo: r.repo, workflowName: r.workflowName, runs: 0, totalMinutes: 0 };
    entry.runs += 1;
    entry.totalMinutes += r.durationSec / 60;
    map.set(key, entry);
  }
  const byWorkflow = [...map.values()]
    .map((e) => ({ ...e, totalMinutes: Math.round(e.totalMinutes * 10) / 10 }))
    .sort((a, b) => b.totalMinutes - a.totalMinutes);
  return { totalMinutes: Math.round((totalSec / 60) * 10) / 10, byWorkflow };
}

/**
 * Parse the Actions billing response; any missing/malformed shape degrades
 * to an unavailable summary instead of throwing (the endpoint 403/404s on
 * many plans and token types).
 */
export function parseBilling(data: unknown): BillingSummary {
  const unavailable = (note: string): BillingSummary => ({
    available: false, totalMinutesUsed: null, includedMinutes: null,
    totalPaidMinutesUsed: null, breakdown: [], note,
  });
  if (!data || typeof data !== 'object') return unavailable('Billing data was not returned by GitHub.');
  const d = data as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const total = num(d.total_minutes_used);
  if (total === null) return unavailable('Billing data was not returned by GitHub for this account/token.');
  const breakdownRaw = (d.minutes_used_breakdown ?? {}) as Record<string, unknown>;
  const breakdown = Object.entries(breakdownRaw)
    .filter(([, v]) => typeof v === 'number')
    .map(([product, minutes]) => ({ product, minutes: minutes as number }))
    .sort((a, b) => b.minutes - a.minutes);
  return {
    available: true,
    totalMinutesUsed: total,
    includedMinutes: num(d.included_minutes),
    totalPaidMinutesUsed: num(d.total_paid_minutes_used),
    breakdown,
    note: 'Current billing period, per GitHub.',
  };
}

export function unreadCount(items: NotificationItem[]): number {
  return items.filter((n) => n.unread).length;
}

/* ---------------- Phase 4: private visibility, compare, year, filters ---------------- */

/** Names (and full names) of private repos in a snapshot. */
export function privateRepoNames(snap: Snapshot): Set<string> {
  const names = new Set<string>();
  for (const r of snap.repos) {
    if (r.private) {
      names.add(r.name.toLowerCase());
      names.add(r.fullName.toLowerCase());
    }
  }
  return names;
}

/**
 * Data-layer private-repo filtering. When `showPrivate` is false, returns a
 * snapshot with private repos, their workflow runs, their events, and their
 * run-repo entries removed, so every chart, KPI, board, and export built on
 * it is public-only. When true, returns the snapshot unchanged.
 */
export function applyPrivateVisibility(snap: Snapshot, showPrivate: boolean): Snapshot {
  if (showPrivate || !snap.repos.some((r) => r.private)) return snap;
  const priv = privateRepoNames(snap);
  const isPrivateRef = (ref: string) => priv.has(ref.toLowerCase());
  return {
    ...snap,
    repos: snap.repos.filter((r) => !r.private),
    runs: snap.runs.filter((r) => !isPrivateRef(r.repo)),
    events: snap.events.filter((e) => !isPrivateRef(e.repo)),
    runRepos: snap.runRepos.filter((name) => !isPrivateRef(name)),
    includesPrivate: false,
  };
}

/** Remove deployments belonging to private repos (public view). */
export function filterDeployments(deployments: Deployment[], priv: Set<string>): Deployment[] {
  if (priv.size === 0) return deployments;
  return deployments.filter((d) => !priv.has(d.repo.toLowerCase()));
}

/** Remove traffic rows belonging to private repos (public view). */
export function filterTraffic(repos: RepoTraffic[], priv: Set<string>): RepoTraffic[] {
  if (priv.size === 0) return repos;
  return repos.filter((r) => !priv.has(r.repo.toLowerCase()));
}

/** Remove PRs targeting private repos owned by `username` (public view). */
export function filterPrItems(items: PrItem[], priv: Set<string>): PrItem[] {
  if (priv.size === 0) return items;
  return items.filter((p) => !priv.has(p.repoFullName.toLowerCase()));
}

export interface CompareStats {
  username: string;
  repos: number;
  stars: number;
  followers: number;
  following: number;
  deploys30: number;
  ciSuccess: number | null;
  streak: number;
  medianRunSec: number | null;
  languages: LanguageSlice[];
  freq: WeekBucket[];
  accountYears: number;
}

/** Headline stats for one side of compare mode, from a (visibility-filtered) snapshot. */
export function compareStats(snap: Snapshot, now: Date): CompareStats {
  return {
    username: snap.username,
    repos: snap.repos.length,
    stars: totalStars(snap.repos),
    followers: snap.profile.followers,
    following: snap.profile.following,
    deploys30: deploysInLastDays(snap.runs, 30, now),
    ciSuccess: ciSuccessRate(snap.runs),
    streak: shippingStreak(snap.events, snap.runs, now),
    medianRunSec: medianDurationSec(snap.runs),
    languages: languageBreakdown(snap.repos),
    freq: deployFrequency(snap.runs, 12, now),
    accountYears: Math.max(
      0,
      Math.floor((now.getTime() - Date.parse(snap.profile.createdAt)) / (365.25 * DAY)),
    ),
  };
}

/** Which side wins a metric: 'a' | 'b' | 'tie' (nulls never win). */
export function compareWinner(
  a: number | null,
  b: number | null,
  higherBetter = true,
): 'a' | 'b' | 'tie' {
  if (a === null && b === null) return 'tie';
  if (a === null) return 'b';
  if (b === null) return 'a';
  if (a === b) return 'tie';
  const aWins = higherBetter ? a > b : a < b;
  return aWins ? 'a' : 'b';
}

export interface YearStats {
  year: number;
  deploys: number;
  runs: number;
  ciSuccess: number | null;
  activeDays: number;
  longestStreak: number;
  busiestMonth: { month: number; label: string; activity: number } | null;
  monthly: { month: number; label: string; deploys: number; runs: number; events: number }[];
  topRepo: { repo: string; deploys: number; runs: number } | null;
  reposCreated: number;
  prsMerged: number | null;
  prsOpened: number | null;
  /** Language share (by repo size) among repos pushed in the year vs before it. */
  languageShift: { language: string; yearShare: number; beforeShare: number }[];
  /** Honest limits of the loaded data window. */
  notes: string[];
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Year-in-review from the loaded snapshot (+ PR bundle when available).
 * Runs/events only cover what the sync loaded (recent runs per repo, ~100
 * public events), so counts are floors, not lifetime totals — notes say so.
 */
export function yearInReview(
  snap: Snapshot,
  year: number,
  prItems: PrItem[] | null,
): YearStats {
  const inYear = (iso: string) => new Date(iso).getUTCFullYear() === year;
  const runs = snap.runs.filter((r) => inYear(r.createdAt));
  const events = snap.events.filter((e) => inYear(e.createdAt));
  const deploys = successfulDeploys(runs).length;

  const monthly = MONTH_LABELS.map((label, month) => ({
    month,
    label,
    deploys: successfulDeploys(runs).filter((r) => new Date(r.createdAt).getUTCMonth() === month).length,
    runs: runs.filter((r) => new Date(r.createdAt).getUTCMonth() === month).length,
    events: events.filter((e) => new Date(e.createdAt).getUTCMonth() === month).length,
  }));
  const busiest = [...monthly].sort(
    (a, b) => b.runs + b.events - (a.runs + a.events),
  )[0];
  const busiestMonth =
    busiest && busiest.runs + busiest.events > 0
      ? { month: busiest.month, label: busiest.label, activity: busiest.runs + busiest.events }
      : null;

  const activeDaySet = new Set<string>();
  for (const r of runs) activeDaySet.add(r.createdAt.slice(0, 10));
  for (const e of events) activeDaySet.add(e.createdAt.slice(0, 10));
  const sortedDays = [...activeDaySet].sort();
  let longestStreak = 0;
  let current = 0;
  let prev: number | null = null;
  for (const day of sortedDays) {
    const t = Date.parse(day);
    current = prev !== null && t - prev === DAY ? current + 1 : 1;
    longestStreak = Math.max(longestStreak, current);
    prev = t;
  }

  const byRepo = new Map<string, { repo: string; deploys: number; runs: number }>();
  for (const r of runs) {
    const entry = byRepo.get(r.repo) ?? { repo: r.repo, deploys: 0, runs: 0 };
    entry.runs += 1;
    if (r.conclusion === 'success' && isDeployRun(r)) entry.deploys += 1;
    byRepo.set(r.repo, entry);
  }
  const topRepo =
    [...byRepo.values()].sort((a, b) => b.deploys - a.deploys || b.runs - a.runs)[0] ?? null;

  const share = (repos: Repo[]) => {
    const slices = languageBreakdown(repos);
    const total = slices.reduce((s, x) => s + x.sizeKb, 0);
    return new Map(slices.map((x) => [x.language, total ? Math.round((x.sizeKb / total) * 100) : 0]));
  };
  const yearShare = share(snap.repos.filter((r) => inYear(r.pushedAt)));
  const beforeShare = share(
    snap.repos.filter((r) => new Date(r.pushedAt).getUTCFullYear() < year),
  );
  const languageShift = [...new Set([...yearShare.keys(), ...beforeShare.keys()])]
    .map((language) => ({
      language,
      yearShare: yearShare.get(language) ?? 0,
      beforeShare: beforeShare.get(language) ?? 0,
    }))
    .sort((a, b) => b.yearShare - a.yearShare)
    .slice(0, 6);

  return {
    year,
    deploys,
    runs: runs.length,
    ciSuccess: ciSuccessRate(runs),
    activeDays: activeDaySet.size,
    longestStreak,
    busiestMonth,
    monthly,
    topRepo,
    reposCreated: snap.repos.filter((r) => inYear(r.createdAt)).length,
    prsMerged: prItems ? prItems.filter((p) => p.mergedAt && inYear(p.mergedAt)).length : null,
    prsOpened: prItems ? prItems.filter((p) => inYear(p.createdAt)).length : null,
    languageShift,
    notes: [
      'Counts come from the loaded snapshot: recent workflow runs per repo and the most recent ~100 public events, so older activity in the year may be missing — treat totals as a floor.',
      prItems
        ? 'PR counts cover the most recent 100 authored PRs from search.'
        : 'PR counts load from the pull-request data when available.',
    ],
  };
}

export type RepoSortKey = 'pushed' | 'stars' | 'health' | 'name' | 'size';

export interface RepoFilters {
  text: string;
  language: string; // '' = all
  topic: string; // '' = all
  visibility: 'all' | 'public' | 'private';
  archived: 'all' | 'active' | 'archived';
  sort: RepoSortKey;
}

export const DEFAULT_REPO_FILTERS: RepoFilters = {
  text: '',
  language: '',
  topic: '',
  visibility: 'all',
  archived: 'all',
  sort: 'pushed',
};

/** Filter + sort repos for the overview grid. Pure; persisted by the caller. */
export function filterRepos(
  repos: Repo[],
  filters: RepoFilters,
  latest: Map<string, WorkflowRun>,
  now: Date,
): Repo[] {
  const text = filters.text.trim().toLowerCase();
  return repos
    .filter((r) => {
      if (text && !`${r.name} ${r.description ?? ''}`.toLowerCase().includes(text)) return false;
      if (filters.language && (r.language ?? 'Other') !== filters.language) return false;
      if (filters.topic && !r.topics.includes(filters.topic)) return false;
      if (filters.visibility === 'public' && r.private) return false;
      if (filters.visibility === 'private' && !r.private) return false;
      if (filters.archived === 'active' && r.archived) return false;
      if (filters.archived === 'archived' && !r.archived) return false;
      return true;
    })
    .sort((a, b) => {
      switch (filters.sort) {
        case 'stars': return b.stars - a.stars || a.name.localeCompare(b.name);
        case 'name': return a.name.localeCompare(b.name);
        case 'size': return b.sizeKb - a.sizeKb || a.name.localeCompare(b.name);
        case 'health':
          return healthScore(b, latest.get(b.name), now) - healthScore(a, latest.get(a.name), now);
        default: return Date.parse(b.pushedAt) - Date.parse(a.pushedAt);
      }
    });
}

/** Distinct languages/topics present, for filter dropdowns. */
export function repoFilterOptions(repos: Repo[]): { languages: string[]; topics: string[] } {
  const languages = new Set<string>();
  const topics = new Set<string>();
  for (const r of repos) {
    languages.add(r.language ?? 'Other');
    for (const t of r.topics) topics.add(t);
  }
  return { languages: [...languages].sort(), topics: [...topics].sort() };
}

/* ---------------- Phase 5: gists, starred, people, calendar, alerts, releases ---------------- */

/** Remove secret gists (public view). */
export function filterGists(gists: GistItem[], showPrivate: boolean): GistItem[] {
  return showPrivate ? gists : gists.filter((g) => g.public);
}

/** Primary language of a gist = language of its first file that has one. */
export function gistLanguage(gist: GistItem): string | null {
  return gist.files.find((f) => f.language)?.language ?? null;
}

export interface StarredAggregate {
  total: number;
  languages: LanguageSlice[];
  topics: { topic: string; count: number }[];
  /** Most-starred repos among the starred set. */
  topByStars: StarredItem[];
  /** Most recently starred first (items without a date go last). */
  recentlyStarred: StarredItem[];
  totalStarsOnStarred: number;
}

export function aggregateStarred(items: StarredItem[], topN = 8): StarredAggregate {
  const topicCounts = new Map<string, number>();
  for (const item of items) {
    for (const t of item.repo.topics) topicCounts.set(t, (topicCounts.get(t) ?? 0) + 1);
  }
  return {
    total: items.length,
    languages: languageBreakdown(items.map((i) => ({ ...i.repo, fork: false, archived: false }))),
    topics: [...topicCounts.entries()]
      .map(([topic, count]) => ({ topic, count }))
      .sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic))
      .slice(0, 12),
    topByStars: [...items].sort((a, b) => b.repo.stars - a.repo.stars).slice(0, topN),
    recentlyStarred: [...items]
      .sort((a, b) => Date.parse(b.starredAt ?? '1970') - Date.parse(a.starredAt ?? '1970'))
      .slice(0, topN),
    totalStarsOnStarred: items.reduce((s, i) => s + i.repo.stars, 0),
  };
}

export interface PeopleSplit {
  mutuals: Person[];
  followersOnly: Person[];
  followingOnly: Person[];
}

/** Mutuals / one-way follows, case-insensitive on login. Order preserved. */
export function splitPeople(followers: Person[], following: Person[]): PeopleSplit {
  const followingLogins = new Set(following.map((p) => p.login.toLowerCase()));
  const followerLogins = new Set(followers.map((p) => p.login.toLowerCase()));
  return {
    mutuals: followers.filter((p) => followingLogins.has(p.login.toLowerCase())),
    followersOnly: followers.filter((p) => !followingLogins.has(p.login.toLowerCase())),
    followingOnly: following.filter((p) => !followerLogins.has(p.login.toLowerCase())),
  };
}

export const SEVERITY_ORDER: AlertSeverity[] = ['critical', 'high', 'medium', 'low', 'unknown'];

export function emptySeverityCounts(): Record<AlertSeverity, number> {
  return { critical: 0, high: 0, medium: 0, low: 0, unknown: 0 };
}

export function normalizeSeverity(raw: string | null | undefined): AlertSeverity {
  const s = (raw ?? '').toLowerCase();
  return (SEVERITY_ORDER as string[]).includes(s) ? (s as AlertSeverity) : 'unknown';
}

/** Highest severity present in a count map, or null when all zero. */
export function worstSeverity(counts: Record<AlertSeverity, number>): AlertSeverity | null {
  for (const sev of SEVERITY_ORDER) {
    if (counts[sev] > 0) return sev;
  }
  return null;
}

export interface AlertsRollup {
  totalOpen: number;
  bySeverity: Record<AlertSeverity, number>;
  reposWithAlerts: number;
  reposChecked: number;
  reposUnavailable: number;
  worst: AlertSeverity | null;
  /** Repos with alerts, worst severity then count first. */
  ranked: RepoAlerts[];
}

export function rollupAlerts(repos: RepoAlerts[]): AlertsRollup {
  const bySeverity = emptySeverityCounts();
  let totalOpen = 0;
  for (const r of repos) {
    if (r.state !== 'ok') continue;
    totalOpen += r.total;
    for (const sev of SEVERITY_ORDER) bySeverity[sev] += r.bySeverity[sev];
  }
  const severityRank = (r: RepoAlerts) => {
    const worst = worstSeverity(r.bySeverity);
    return worst ? SEVERITY_ORDER.indexOf(worst) : SEVERITY_ORDER.length;
  };
  return {
    totalOpen,
    bySeverity,
    reposWithAlerts: repos.filter((r) => r.state === 'ok' && r.total > 0).length,
    reposChecked: repos.length,
    reposUnavailable: repos.filter((r) => r.state !== 'ok').length,
    worst: worstSeverity(bySeverity),
    ranked: repos
      .filter((r) => r.state === 'ok' && r.total > 0)
      .sort((a, b) => severityRank(a) - severityRank(b) || b.total - a.total),
  };
}

/** Remove alert/release rows belonging to private repos (public view). */
export function filterRepoRows<T extends { repo: string }>(rows: T[], priv: Set<string>): T[] {
  if (priv.size === 0) return rows;
  return rows.filter((r) => !priv.has(r.repo.toLowerCase()));
}

export interface DownloadsAggregate {
  totalDownloads: number;
  totalReleases: number;
  reposWithReleases: number;
  byRepo: { repo: string; downloads: number; releases: number }[];
  topAssets: { repo: string; tag: string; asset: string; downloads: number }[];
}

export function aggregateDownloads(repos: RepoReleases[], topN = 8): DownloadsAggregate {
  const ok = repos.filter((r) => !r.error);
  const assets: DownloadsAggregate['topAssets'] = [];
  for (const r of ok) {
    for (const release of r.releases) {
      for (const asset of release.assets) {
        assets.push({ repo: r.repo, tag: release.tag, asset: asset.name, downloads: asset.downloadCount });
      }
    }
  }
  return {
    totalDownloads: ok.reduce((s, r) => s + r.totalDownloads, 0),
    totalReleases: ok.reduce((s, r) => s + r.releases.length, 0),
    reposWithReleases: ok.filter((r) => r.releases.length > 0).length,
    byRepo: ok
      .filter((r) => r.releases.length > 0)
      .map((r) => ({ repo: r.repo, downloads: r.totalDownloads, releases: r.releases.length }))
      .sort((a, b) => b.downloads - a.downloads),
    topAssets: assets.sort((a, b) => b.downloads - a.downloads).slice(0, topN),
  };
}

/**
 * Heat level 0–4 for a contribution count. GitHub's own levels are relative
 * to the user's busiest day; these fixed thresholds are labeled in-app.
 */
export function contributionLevel(count: number): number {
  if (count <= 0) return 0;
  if (count <= 3) return 1;
  if (count <= 6) return 2;
  if (count <= 9) return 3;
  return 4;
}

export interface CalendarShape {
  /** Cells oldest-first, padded with nulls so columns align to Sunday-start weeks. */
  cells: (ContributionDay | null)[];
  weeks: number;
  activeDays: number;
  longestStreak: number;
  busiestDay: ContributionDay | null;
}

/** Shape GraphQL contribution weeks into a renderable, Sunday-aligned grid. */
export function shapeContributionCalendar(
  weeks: { contributionDays: { date: string; contributionCount: number }[] }[],
): CalendarShape {
  const days: ContributionDay[] = weeks.flatMap((w) =>
    w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount })),
  );
  days.sort((a, b) => a.date.localeCompare(b.date));
  const pad = days.length ? new Date(`${days[0].date}T00:00:00Z`).getUTCDay() : 0;
  const cells: (ContributionDay | null)[] = [
    ...Array.from({ length: pad }, () => null),
    ...days,
  ];
  let longestStreak = 0;
  let current = 0;
  let busiestDay: ContributionDay | null = null;
  for (const d of days) {
    current = d.count > 0 ? current + 1 : 0;
    longestStreak = Math.max(longestStreak, current);
    if (!busiestDay || d.count > busiestDay.count) busiestDay = d;
  }
  return {
    cells,
    weeks: Math.ceil(cells.length / 7),
    activeDays: days.filter((d) => d.count > 0).length,
    longestStreak,
    busiestDay: busiestDay && busiestDay.count > 0 ? busiestDay : null,
  };
}

/* ---------------- Phase 6: watchlist + in-tab failure alerts ---------------- */

/** Max pinned accounts. Each refresh costs ~15 API calls unauthenticated,
 * so the list stays small enough to refresh inside the 60/hr budget. */
export const WATCHLIST_CAP = 12;

/** Clean a stored watchlist: trim, drop blanks, dedupe case-insensitively, cap. */
export function normalizeWatchlist(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const name = raw.trim().replace(/^@/, '');
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
    if (out.length >= WATCHLIST_CAP) break;
  }
  return out;
}

export type WatchlistAddResult =
  | { status: 'added'; list: string[] }
  | { status: 'already'; list: string[] }
  | { status: 'full'; list: string[] }
  | { status: 'invalid'; list: string[] };

export function addToWatchlist(list: string[], username: string): WatchlistAddResult {
  const name = username.trim().replace(/^@/, '');
  const current = normalizeWatchlist(list);
  if (!name) return { status: 'invalid', list: current };
  if (current.some((u) => u.toLowerCase() === name.toLowerCase())) {
    return { status: 'already', list: current };
  }
  if (current.length >= WATCHLIST_CAP) return { status: 'full', list: current };
  return { status: 'added', list: [...current, name] };
}

export function removeFromWatchlist(list: string[], username: string): string[] {
  return normalizeWatchlist(list).filter(
    (u) => u.toLowerCase() !== username.trim().replace(/^@/, '').toLowerCase(),
  );
}

export function isWatched(list: string[], username: string): boolean {
  return list.some((u) => u.toLowerCase() === username.trim().replace(/^@/, '').toLowerCase());
}

export interface WatchlistRow {
  username: string;
  name: string | null;
  avatarUrl: string;
  fetchedAt: string;
  /** Snapshot older than the 15-minute freshness window. */
  stale: boolean;
  repos: number;
  stars: number;
  followers: number;
  deploys30: number;
  /** Most recent successful deploy runs, newest first (max 3). */
  latestDeploys: WorkflowRun[];
  /** Workflows whose latest decided run failed. */
  failing: WorkflowStat[];
  ciSuccess: number | null;
  /** Latest event / run / repo push, ISO; null when no activity is loaded. */
  lastActivityAt: string | null;
  includesPrivate: boolean;
}

/**
 * One watchlist card's worth of stats from a (visibility-filtered) snapshot.
 * Private data is the caller's responsibility: pass the snapshot through
 * applyPrivateVisibility first so public view stays public here too.
 */
export function watchlistRow(snap: Snapshot, now: Date, freshMs = 15 * 60 * 1000): WatchlistRow {
  const activity = [
    ...snap.events.map((e) => e.createdAt),
    ...snap.runs.map((r) => r.createdAt),
    ...snap.repos.map((r) => r.pushedAt),
  ].filter(Boolean);
  return {
    username: snap.username,
    name: snap.profile.name,
    avatarUrl: snap.profile.avatarUrl,
    fetchedAt: snap.fetchedAt,
    stale: now.getTime() - Date.parse(snap.fetchedAt) >= freshMs,
    repos: snap.repos.length,
    stars: totalStars(snap.repos),
    followers: snap.profile.followers,
    deploys30: deploysInLastDays(snap.runs, 30, now),
    latestDeploys: successfulDeploys(snap.runs)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, 3),
    failing: currentlyFailing(workflowStats(snap.runs)),
    ciSuccess: ciSuccessRate(snap.runs),
    lastActivityAt: activity.length
      ? activity.reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b))
      : null,
    includesPrivate: Boolean(snap.includesPrivate),
  };
}

/** Failing accounts first, then most recent activity. */
export function sortWatchlistRows(rows: WatchlistRow[]): WatchlistRow[] {
  return [...rows].sort((a, b) => {
    if ((b.failing.length > 0) !== (a.failing.length > 0)) {
      return b.failing.length - a.failing.length;
    }
    const at = a.lastActivityAt ? Date.parse(a.lastActivityAt) : 0;
    const bt = b.lastActivityAt ? Date.parse(b.lastActivityAt) : 0;
    return bt - at || a.username.localeCompare(b.username);
  });
}

export interface WatchlistSummary {
  accounts: number;
  accountsFailing: number;
  failingWorkflows: number;
  deploys30: number;
  staleAccounts: number;
}

export function watchlistSummary(rows: WatchlistRow[]): WatchlistSummary {
  return {
    accounts: rows.length,
    accountsFailing: rows.filter((r) => r.failing.length > 0).length,
    failingWorkflows: rows.reduce((s, r) => s + r.failing.length, 0),
    deploys30: rows.reduce((s, r) => s + r.deploys30, 0),
    staleAccounts: rows.filter((r) => r.stale).length,
  };
}

/* ---- In-tab failure alerts ---- */

/** Conservative poll cadence while the tab is visible. */
export const ALERT_POLL_INTERVAL_MS = 5 * 60 * 1000;
/** Never alert on failures older than this, however long the tab was away. */
export const ALERT_RECENCY_MS = 24 * 60 * 60 * 1000;
/** Cap on persisted seen run ids (oldest dropped first). */
export const SEEN_FAILURE_CAP = 500;
/** Max individual alerts per poll; the rest collapse into one summary. */
export const ALERTS_PER_POLL_CAP = 5;

export interface FailureAlert {
  runId: number;
  username: string;
  repo: string;
  workflowName: string;
  createdAt: string;
  htmlUrl: string;
}

/** All failed runs across snapshots, newest first. Snapshots must already
 * be visibility-filtered so private failures never alert in public view. */
export function failureAlerts(snapshots: Snapshot[]): FailureAlert[] {
  const out: FailureAlert[] = [];
  for (const snap of snapshots) {
    for (const run of snap.runs) {
      if (run.conclusion !== 'failure') continue;
      out.push({
        runId: run.id,
        username: snap.username,
        repo: run.repo,
        workflowName: run.workflowName,
        createdAt: run.createdAt,
        htmlUrl: run.htmlUrl,
      });
    }
  }
  return out.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/**
 * Failures worth alerting on: not seen before, and created at/after
 * `sinceMs` (the last check, minus a small grace the caller adds) and
 * within the recency window. Dedupe is by run id — GitHub run ids are
 * globally unique, so accounts can't collide.
 */
export function newFailures(
  snapshots: Snapshot[],
  seenIds: Iterable<number>,
  sinceMs: number,
  now: Date,
): FailureAlert[] {
  const seen = new Set(seenIds);
  const floor = Math.max(sinceMs, now.getTime() - ALERT_RECENCY_MS);
  return failureAlerts(snapshots).filter(
    (a) => !seen.has(a.runId) && Date.parse(a.createdAt) >= floor,
  );
}

/** Merge newly observed failure ids into the seen list, capped. */
export function mergeSeenFailureIds(
  seenIds: number[],
  observedIds: Iterable<number>,
  cap = SEEN_FAILURE_CAP,
): number[] {
  const merged = [...seenIds];
  const have = new Set(merged);
  for (const id of observedIds) {
    if (!have.has(id)) {
      have.add(id);
      merged.push(id);
    }
  }
  return merged.length > cap ? merged.slice(merged.length - cap) : merged;
}

export interface PollGate {
  enabled: boolean;
  documentHidden: boolean;
  watchlistCount: number;
  /** Epoch ms of the last completed check; null = never checked. */
  lastCheckedMs: number | null;
  nowMs: number;
  intervalMs?: number;
  /** A poll/refresh is already in flight. */
  busy?: boolean;
}

/**
 * Poll gating: alerts only fire while the app is open and visible, at most
 * once per interval, and only when there is something to watch. A tab that
 * was hidden simply checks on return if the interval has elapsed.
 */
export function shouldPoll(gate: PollGate): boolean {
  if (!gate.enabled || gate.documentHidden || gate.busy) return false;
  if (gate.watchlistCount <= 0) return false;
  if (gate.lastCheckedMs === null) return true;
  const interval = gate.intervalMs ?? ALERT_POLL_INTERVAL_MS;
  return gate.nowMs - gate.lastCheckedMs >= interval;
}

/* ---------------- Polish 2: KPI sparklines + period deltas ---------------- */

/** Successful deploys per week (oldest first) — KPI sparkline series. */
export function deploySparkline(runs: WorkflowRun[], weeks: number, now: Date): number[] {
  return deployFrequency(runs, weeks, now).map((b) => b.deploys);
}

/** Weekly CI success % (oldest first); null weeks had no decided runs. */
export function ciRateSparkline(runs: WorkflowRun[], weeks: number, now: Date): (number | null)[] {
  return successTrend(runs, weeks, now).map((b) => b.rate);
}

/** Count of ISO dates per week for the last `weeks` weeks (oldest first). */
export function weeklyCounts(isoDates: (string | null)[], weeks: number, now: Date): number[] {
  const counts = new Array<number>(weeks).fill(0);
  const monday = startOfWeek(now);
  const firstStart = monday.getTime() - (weeks - 1) * 7 * DAY;
  for (const iso of isoDates) {
    if (!iso) continue;
    const t = Date.parse(iso);
    if (Number.isNaN(t) || t < firstStart) continue;
    const idx = Math.floor((t - firstStart) / (7 * DAY));
    if (idx >= 0 && idx < weeks) counts[idx] += 1;
  }
  return counts;
}

export interface PeriodDelta {
  current: number;
  previous: number;
  /** current - previous. */
  delta: number;
  /** Percent change vs previous; null when previous is 0 (no baseline). */
  pct: number | null;
  direction: 'up' | 'down' | 'flat';
}

export function periodDelta(current: number, previous: number): PeriodDelta {
  const delta = current - previous;
  return {
    current,
    previous,
    delta,
    pct: previous === 0 ? null : Math.round((delta / previous) * 100),
    direction: delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat',
  };
}

/** Deploys in the last `days` vs the `days` before that. */
export function deploysDelta(runs: WorkflowRun[], days: number, now: Date): PeriodDelta {
  const current = deploysInLastDays(runs, days, now);
  // Previous window is (now-2*days, now-days] — deploysInLastDays has no
  // upper bound, so count it explicitly.
  const prevEnd = now.getTime() - days * DAY;
  const previous = successfulDeploys(runs).filter((r) => {
    const t = Date.parse(r.createdAt);
    return t > prevEnd - days * DAY && t <= prevEnd;
  }).length;
  return periodDelta(current, previous);
}

/**
 * CI success % in the last `days` vs the `days` before that, in percentage
 * points. Null when either window has no decided runs (no honest delta).
 */
export function ciRateDelta(
  runs: WorkflowRun[], days: number, now: Date,
): { current: number; previous: number; deltaPp: number } | null {
  const inWindow = (endMs: number) =>
    runs.filter((r) => {
      const t = Date.parse(r.createdAt);
      return t > endMs - days * DAY && t <= endMs;
    });
  const current = ciSuccessRate(inWindow(now.getTime()));
  const previous = ciSuccessRate(inWindow(now.getTime() - days * DAY));
  if (current === null || previous === null) return null;
  return { current, previous, deltaPp: current - previous };
}

/**
 * SVG polyline point strings for a sparkline. Null values break the line
 * into segments (a gap is honest; interpolating would invent data).
 * Returns [] when fewer than two non-null points exist.
 */
export function sparklineSegments(
  values: (number | null)[],
  width = 72,
  height = 24,
  pad = 2,
): string[] {
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length < 2 || values.length < 2) return [];
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const x = (i: number) => pad + (i / (values.length - 1)) * (width - pad * 2);
  const y = (v: number) => height - pad - ((v - min) / span) * (height - pad * 2);
  const segments: string[] = [];
  let current: string[] = [];
  values.forEach((v, i) => {
    if (v === null) {
      if (current.length > 1) segments.push(current.join(' '));
      current = [];
    } else {
      current.push(`${Math.round(x(i) * 10) / 10},${Math.round(y(v) * 10) / 10}`);
    }
  });
  if (current.length > 1) segments.push(current.join(' '));
  return segments;
}
