import type {
  AlertsBundle, BillingBundle, ContributionCalendar, DeploymentsBundle,
  GistsBundle, NotificationsBundle, PeopleBundle, PrBundle, ReleasesBundle,
  RepoDetail, Snapshot, StarredBundle, TrafficBundle,
} from './types';
import {
  DEFAULT_REPO_FILTERS, normalizeWatchlist, type RepoFilters,
} from './metrics';

const SETTINGS_KEY = 'gh-nexus:settings';
const RECENTS_KEY = 'gh-nexus:recents';
const WATCHLIST_KEY = 'gh-nexus:watchlist';
const SEEN_FAILURES_KEY = 'gh-nexus:alerts-seen';
const LAST_ALERT_CHECK_KEY = 'gh-nexus:alerts-last-check';
const snapshotKey = (username: string) => `gh-nexus:snapshot:${username.toLowerCase()}`;

export type Density = 'comfortable' | 'compact';
export type CardStyle = 'flat' | 'elevated' | 'glass';

export interface Settings {
  token: string;
  theme: string;
  /** Phase 4: show private repos (token owner only). Default on; off = public view. */
  showPrivate: boolean;
  /** Phase 6: in-tab workflow-failure alerts for the watchlist. Default off (opt-in). */
  failureAlerts: boolean;
  /** Polish 2: layout density. */
  density: Density;
  /** Polish 2: card surface style. */
  cardStyle: CardStyle;
  /** Polish 2: accent hue id (see ACCENTS). */
  accent: string;
}

export const THEMES = [
  'nexus-dark', 'nexus-light', 'dracula', 'synthwave', 'forest', 'retro', 'business', 'cupcake',
] as const;

export const DENSITIES: { id: Density; label: string }[] = [
  { id: 'comfortable', label: 'Comfortable' },
  { id: 'compact', label: 'Compact' },
];

export const CARD_STYLES: { id: CardStyle; label: string }[] = [
  { id: 'flat', label: 'Flat' },
  { id: 'elevated', label: 'Elevated' },
  { id: 'glass', label: 'Glass' },
];

/** Accent hues; hex feeds chart fills, CSS vars (index.css) feed the rest. */
export const ACCENTS = [
  { id: 'blue', label: 'Blue', hex: '#2f81f7' },
  { id: 'violet', label: 'Violet', hex: '#a371f7' },
  { id: 'green', label: 'Green', hex: '#3fb950' },
  { id: 'teal', label: 'Teal', hex: '#39c5cf' },
  { id: 'amber', label: 'Amber', hex: '#d29922' },
  { id: 'rose', label: 'Rose', hex: '#f778ba' },
] as const;

export function accentHex(id: string): string {
  return ACCENTS.find((a) => a.id === id)?.hex ?? ACCENTS[0].hex;
}

const DEFAULT_SETTINGS: Settings = {
  token: '', theme: 'nexus-dark', showPrivate: true, failureAlerts: false,
  density: 'comfortable', cardStyle: 'elevated', accent: 'blue',
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Settings>;
      return {
        token: parsed.token ?? '',
        theme: parsed.theme ?? 'nexus-dark',
        showPrivate: parsed.showPrivate ?? true,
        failureAlerts: parsed.failureAlerts ?? false,
        density: parsed.density === 'compact' ? 'compact' : 'comfortable',
        cardStyle: parsed.cardStyle === 'flat' || parsed.cardStyle === 'glass'
          ? parsed.cardStyle
          : 'elevated',
        accent: ACCENTS.some((a) => a.id === parsed.accent)
          ? (parsed.accent as string)
          : 'blue',
      };
    }
  } catch { /* corrupted storage — fall through to defaults */ }
  return { ...DEFAULT_SETTINGS };
}

/**
 * Reflect appearance settings onto <html> data attributes; index.css keys
 * density/card-style/accent rules off them. index.html does the same inline
 * before first paint to avoid a flash.
 */
export function applyAppearance(settings: Settings): void {
  const el = document.documentElement;
  el.setAttribute('data-theme', settings.theme);
  el.setAttribute('data-density', settings.density);
  el.setAttribute('data-card-style', settings.cardStyle);
  el.setAttribute('data-accent', settings.accent);
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadSnapshot(username: string): Snapshot | null {
  try {
    const raw = localStorage.getItem(snapshotKey(username));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Snapshot;
    return parsed.version === 1 ? parsed : null;
  } catch {
    return null;
  }
}

export function saveSnapshot(snap: Snapshot): void {
  try {
    localStorage.setItem(snapshotKey(snap.username), JSON.stringify(snap));
  } catch {
    // Storage full (many cached users) — evict other snapshots and retry once.
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith('gh-nexus:snapshot:') && key !== snapshotKey(snap.username)) {
        localStorage.removeItem(key);
      }
    }
    try { localStorage.setItem(snapshotKey(snap.username), JSON.stringify(snap)); } catch { /* give up caching */ }
  }
}

export function cachedUsernames(): string[] {
  const names: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith('gh-nexus:snapshot:')) names.push(key.slice('gh-nexus:snapshot:'.length));
  }
  return names.sort();
}

export function clearSnapshots(): void {
  // Keep settings, recents, the watchlist, and alert bookkeeping (seen
  // failure ids, so clearing caches doesn't re-alert old failures).
  const keep = new Set([
    SETTINGS_KEY, RECENTS_KEY, WATCHLIST_KEY, SEEN_FAILURES_KEY, LAST_ALERT_CHECK_KEY,
  ]);
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key?.startsWith('gh-nexus:') && !keep.has(key)) {
      localStorage.removeItem(key);
    }
  }
}

/* Phase 6: watchlist + failure-alert bookkeeping. */

export function loadWatchlist(): string[] {
  try {
    const raw = localStorage.getItem(WATCHLIST_KEY);
    return raw ? normalizeWatchlist(JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function saveWatchlist(list: string[]): void {
  try { localStorage.setItem(WATCHLIST_KEY, JSON.stringify(normalizeWatchlist(list))); } catch { /* best-effort */ }
}

export function loadSeenFailureIds(): number[] {
  try {
    const raw = localStorage.getItem(SEEN_FAILURES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
      : [];
  } catch {
    return [];
  }
}

export function saveSeenFailureIds(ids: number[]): void {
  try { localStorage.setItem(SEEN_FAILURES_KEY, JSON.stringify(ids)); } catch { /* best-effort */ }
}

export function loadLastAlertCheck(): string | null {
  try {
    const raw = localStorage.getItem(LAST_ALERT_CHECK_KEY);
    return raw && !Number.isNaN(Date.parse(raw)) ? raw : null;
  } catch {
    return null;
  }
}

export function saveLastAlertCheck(iso: string): void {
  try { localStorage.setItem(LAST_ALERT_CHECK_KEY, iso); } catch { /* best-effort */ }
}

/* Phase 2 lazy bundles, cached alongside the snapshot. */

const bundleKey = (kind: string, username: string) =>
  `gh-nexus:${kind}:${username.toLowerCase()}`;
const repoDetailKey = (username: string, repo: string) =>
  `gh-nexus:repo:${username.toLowerCase()}/${repo.toLowerCase()}`;

function loadBundle<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function saveBundle(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* cache is best-effort */ }
}

export const loadDeployments = (u: string) => loadBundle<DeploymentsBundle>(bundleKey('deployments', u));
export const saveDeployments = (b: DeploymentsBundle) => saveBundle(bundleKey('deployments', b.username), b);
export const loadPrBundle = (u: string) => loadBundle<PrBundle>(bundleKey('prs', u));
export const savePrBundle = (b: PrBundle) => saveBundle(bundleKey('prs', b.username), b);
export const loadRepoDetail = (u: string, r: string) => loadBundle<RepoDetail>(repoDetailKey(u, r));
export const saveRepoDetail = (d: RepoDetail) => saveBundle(repoDetailKey(d.username, d.repo), d);

/* Phase 3 lazy bundles. */
export const loadTraffic = (u: string) => loadBundle<TrafficBundle>(bundleKey('traffic', u));
export const saveTraffic = (b: TrafficBundle) => saveBundle(bundleKey('traffic', b.username), b);
export const loadNotifications = () => loadBundle<NotificationsBundle>('gh-nexus:notifications');
export const saveNotifications = (b: NotificationsBundle) => saveBundle('gh-nexus:notifications', b);
export const loadBilling = (u: string) => loadBundle<BillingBundle>(bundleKey('billing', u));
export const saveBilling = (b: BillingBundle) => saveBundle(bundleKey('billing', b.username), b);

/* Phase 5 lazy bundles. */
export const loadGists = (u: string) => loadBundle<GistsBundle>(bundleKey('gists', u));
export const saveGists = (b: GistsBundle) => saveBundle(bundleKey('gists', b.username), b);
export const loadStarred = (u: string) => loadBundle<StarredBundle>(bundleKey('starred', u));
export const saveStarred = (b: StarredBundle) => saveBundle(bundleKey('starred', b.username), b);
export const loadPeople = (u: string) => loadBundle<PeopleBundle>(bundleKey('people', u));
export const savePeople = (b: PeopleBundle) => saveBundle(bundleKey('people', b.username), b);
const calendarKey = (u: string, year: number) => `gh-nexus:calendar:${u.toLowerCase()}:${year}`;
export const loadCalendar = (u: string, year: number) =>
  loadBundle<ContributionCalendar>(calendarKey(u, year));
export const saveCalendar = (c: ContributionCalendar) => saveBundle(calendarKey(c.username, c.year), c);
export const loadAlerts = (u: string) => loadBundle<AlertsBundle>(bundleKey('alerts', u));
export const saveAlerts = (b: AlertsBundle) => saveBundle(bundleKey('alerts', b.username), b);
export const loadReleases = (u: string) => loadBundle<ReleasesBundle>(bundleKey('releases', u));
export const saveReleases = (b: ReleasesBundle) => saveBundle(bundleKey('releases', b.username), b);

/** Remove everything gh-nexus stored: token, theme, recents, all caches. */
export function clearAllLocalData(): void {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key?.startsWith('gh-nexus:')) localStorage.removeItem(key);
  }
}

export function loadRecents(): string[] {
  try {
    const raw = localStorage.getItem(RECENTS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function pushRecent(username: string): string[] {
  const recents = [username, ...loadRecents().filter((u) => u.toLowerCase() !== username.toLowerCase())].slice(0, 6);
  localStorage.setItem(RECENTS_KEY, JSON.stringify(recents));
  return recents;
}

function download(filename: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportSnapshotJson(snap: Snapshot): void {
  download(`gh-nexus-${snap.username}.json`, JSON.stringify(snap, null, 2), 'application/json');
}

export function exportReposCsv(snap: Snapshot): void {
  const esc = (v: string | number | boolean | null) => {
    const s = v === null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = 'name,language,stars,forks,open_issues,has_pages,homepage,license,pushed_at,created_at,archived,private,url';
  const rows = snap.repos.map((r) =>
    [r.name, r.language, r.stars, r.forks, r.openIssues, r.hasPages, r.homepage, r.license, r.pushedAt, r.createdAt, r.archived, r.private, r.htmlUrl]
      .map(esc).join(','),
  );
  download(`gh-nexus-${snap.username}-repos.csv`, [header, ...rows].join('\n'), 'text/csv');
}

const csvEsc = (v: string | number | boolean | null) => {
  const s = v === null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function exportRunsCsv(snap: Snapshot): void {
  const header = 'repo,workflow,run_number,status,conclusion,event,branch,created_at,duration_sec,url';
  const rows = snap.runs.map((r) =>
    [r.repo, r.workflowName, r.runNumber, r.status, r.conclusion, r.event, r.branch, r.createdAt, r.durationSec, r.htmlUrl]
      .map(csvEsc).join(','),
  );
  download(`gh-nexus-${snap.username}-runs.csv`, [header, ...rows].join('\n'), 'text/csv');
}

export function exportDeploymentsCsv(bundle: DeploymentsBundle): void {
  const header = 'repo,environment,ref,sha,created_at,state,state_at,live_url';
  const rows = bundle.deployments.map((d) =>
    [d.repo, d.environment, d.ref, d.sha, d.createdAt, d.state, d.stateAt, d.environmentUrl]
      .map(csvEsc).join(','),
  );
  download(`gh-nexus-${bundle.username}-deployments.csv`, [header, ...rows].join('\n'), 'text/csv');
}

export function exportPrsCsv(bundle: PrBundle): void {
  const header = 'repo,number,title,state,created_at,closed_at,merged_at,url';
  const rows = bundle.items.map((p) =>
    [p.repoFullName, p.number, p.title, p.state, p.createdAt, p.closedAt, p.mergedAt, p.htmlUrl]
      .map(csvEsc).join(','),
  );
  download(`gh-nexus-${bundle.username}-prs.csv`, [header, ...rows].join('\n'), 'text/csv');
}

/**
 * Full export: snapshot plus any lazy bundles already loaded.
 * The saved token is never part of any bundle and is never exported —
 * bundles are built field-by-field in the API layer, settings stay out.
 */
export function exportAllJson(
  snap: Snapshot,
  extras: {
    deployments?: DeploymentsBundle | null;
    prs?: PrBundle | null;
    traffic?: TrafficBundle | null;
    notifications?: NotificationsBundle | null;
    billing?: BillingBundle | null;
    gists?: GistsBundle | null;
    starred?: StarredBundle | null;
    people?: PeopleBundle | null;
    calendar?: ContributionCalendar | null;
    alerts?: AlertsBundle | null;
    releases?: ReleasesBundle | null;
  },
): void {
  download(
    `gh-nexus-${snap.username}.json`,
    JSON.stringify(
      {
        snapshot: snap,
        deployments: extras.deployments ?? null,
        pullRequests: extras.prs ?? null,
        traffic: extras.traffic ?? null,
        notifications: extras.notifications ?? null,
        billing: extras.billing ?? null,
        gists: extras.gists ?? null,
        starred: extras.starred ?? null,
        people: extras.people ?? null,
        contributionCalendar: extras.calendar ?? null,
        securityAlerts: extras.alerts ?? null,
        releases: extras.releases ?? null,
      },
      null,
      2,
    ),
    'application/json',
  );
}

export function exportStarredCsv(bundle: StarredBundle): void {
  const header = 'repo,language,stars,forks,starred_at,pushed_at,url';
  const rows = bundle.items.map((i) =>
    [i.repo.fullName, i.repo.language, i.repo.stars, i.repo.forks, i.starredAt, i.repo.pushedAt, i.repo.htmlUrl]
      .map(csvEsc).join(','),
  );
  download(`gh-nexus-${bundle.username}-starred.csv`, [header, ...rows].join('\n'), 'text/csv');
}

export function exportAlertsCsv(bundle: AlertsBundle): void {
  const header = 'repo,state,open_alerts,critical,high,medium,low,unknown';
  const rows = bundle.repos.map((r) =>
    [r.repo, r.state, r.total, r.bySeverity.critical, r.bySeverity.high, r.bySeverity.medium, r.bySeverity.low, r.bySeverity.unknown]
      .map(csvEsc).join(','),
  );
  download(`gh-nexus-${bundle.username}-security-alerts.csv`, [header, ...rows].join('\n'), 'text/csv');
}

/* Phase 4: per-user repo filter persistence. */

const repoFiltersKey = (username: string) =>
  `gh-nexus:repo-filters:${username.toLowerCase()}`;

export function loadRepoFilters(username: string): RepoFilters {
  try {
    const raw = localStorage.getItem(repoFiltersKey(username));
    if (raw) return { ...DEFAULT_REPO_FILTERS, ...(JSON.parse(raw) as Partial<RepoFilters>) };
  } catch { /* fall through to defaults */ }
  return { ...DEFAULT_REPO_FILTERS };
}

export function saveRepoFilters(username: string, filters: RepoFilters): void {
  try { localStorage.setItem(repoFiltersKey(username), JSON.stringify(filters)); } catch { /* best-effort */ }
}
