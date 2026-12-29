import type { GhEvent, Repo, Snapshot, WorkflowRun } from './types';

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
  kind: 'failing-ci' | 'stale-issues';
  repo: string;
  detail: string;
  url: string;
}

/** Failing latest CI runs + stale repos (>90d no push) that still have open issues. */
export function needsAttention(snap: Snapshot, now: Date): AttentionItem[] {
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
