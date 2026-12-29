import {
  emptySeverityCounts, mergeRepos, normalizeSeverity, parseBilling,
  SEVERITY_ORDER, tokenOwnerMatches, unreadCount,
} from './metrics';
import type {
  AlertsBundle, BillingBundle, ContributionCalendar, Contributor, Deployment,
  DeploymentsBundle, GhEvent, GistItem, GistsBundle, NotificationItem,
  NotificationsBundle, PagesBuild, PeopleBundle, Person, PrBundle, PrItem,
  Profile, Quota, ReleasesBundle, Repo, RepoAlerts, RepoDetail, RepoRelease,
  RepoReleases, RepoTraffic, Snapshot, StarredBundle, StarredItem, TokenStatus,
  TrafficBundle, TrafficSeries, WorkflowRun,
} from './types';

const API = 'https://api.github.com';

export class GitHubError extends Error {
  kind: 'not-found' | 'rate-limit' | 'bad-token' | 'network' | 'other';
  quota: Quota | null;
  constructor(kind: GitHubError['kind'], message: string, quota: Quota | null = null) {
    super(message);
    this.kind = kind;
    this.quota = quota;
  }
}

function parseQuota(res: Response): Quota | null {
  const limit = res.headers.get('x-ratelimit-limit');
  const remaining = res.headers.get('x-ratelimit-remaining');
  const reset = res.headers.get('x-ratelimit-reset');
  if (limit === null || remaining === null) return null;
  return {
    limit: Number(limit),
    remaining: Number(remaining),
    resetAt: reset ? new Date(Number(reset) * 1000).toISOString() : null,
  };
}

interface ApiResult<T> {
  data: T;
  quota: Quota | null;
  headers: Headers;
}

async function api<T>(
  path: string,
  token: string | null,
  opts: { accept?: string; method?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method: opts.method ?? 'GET',
      headers: {
        Accept: opts.accept ?? 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
  } catch {
    throw new GitHubError('network', 'Could not reach api.github.com — check your connection and try again.');
  }
  const quota = parseQuota(res);
  if (res.status === 404) {
    throw new GitHubError('not-found', 'GitHub returned 404 — that user or resource does not exist (or is private).', quota);
  }
  if (res.status === 401) {
    throw new GitHubError('bad-token', 'GitHub rejected the token in Settings (401). Check it has not expired, or remove it to browse public data.', quota);
  }
  if ((res.status === 403 || res.status === 429) && quota && quota.remaining === 0) {
    const reset = quota.resetAt ? new Date(quota.resetAt).toLocaleTimeString() : 'soon';
    throw new GitHubError(
      'rate-limit',
      `GitHub API rate limit reached (${quota.limit}/hour ${token ? 'with token' : 'without a token'}). Quota resets at ${reset}.${token ? '' : ' Adding a read-only token in Settings raises the limit to 5,000/hour.'}`,
      quota,
    );
  }
  if (!res.ok) {
    throw new GitHubError('other', `GitHub API error ${res.status} on ${path}. Try again in a moment.`, quota);
  }
  return { data: (await res.json()) as T, quota, headers: res.headers };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function toProfile(d: any): Profile {
  return {
    login: d.login, name: d.name ?? null, avatarUrl: d.avatar_url, bio: d.bio ?? null,
    htmlUrl: d.html_url, followers: d.followers, following: d.following,
    publicRepos: d.public_repos, publicGists: d.public_gists ?? 0, createdAt: d.created_at,
    company: d.company ?? null, location: d.location ?? null,
  };
}

function toRepo(d: any): Repo {
  return {
    id: d.id, name: d.name, fullName: d.full_name, description: d.description ?? null,
    language: d.language ?? null, stars: d.stargazers_count, forks: d.forks_count,
    watchers: d.watchers_count, sizeKb: d.size, topics: d.topics ?? [],
    license: d.license?.spdx_id ?? null, homepage: d.homepage || null,
    hasPages: Boolean(d.has_pages), openIssues: d.open_issues_count,
    pushedAt: d.pushed_at, createdAt: d.created_at, archived: Boolean(d.archived),
    fork: Boolean(d.fork), private: Boolean(d.private), htmlUrl: d.html_url,
    defaultBranch: d.default_branch,
  };
}

function toRun(repo: string, d: any): WorkflowRun {
  const created = Date.parse(d.created_at);
  const updated = Date.parse(d.updated_at);
  return {
    id: d.id, repo, workflowName: d.name ?? 'Workflow', status: d.status,
    conclusion: d.conclusion ?? null, event: d.event, branch: d.head_branch ?? null,
    runNumber: d.run_number, createdAt: d.created_at, updatedAt: d.updated_at,
    durationSec: d.status === 'completed' ? Math.max(0, Math.round((updated - created) / 1000)) : null,
    htmlUrl: d.html_url,
    headSha: d.head_sha ?? null,
    headCommitAt: d.head_commit?.timestamp ?? null,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Full dashboard sync. Call budget (unauthenticated, 60/hr ceiling):
 * profile 1 + repos 1 (per_page=100) + events 1 + runs for up to 12 likely
 * repos = ~15 calls. With a token the run cap rises to 30 repos.
 * Per-repo run failures are warnings, not fatal — except rate-limit, which
 * stops further calls and returns what we have.
 */
export async function fetchSnapshot(username: string, token: string | null): Promise<Snapshot> {
  const warnings: string[] = [];
  let quota: Quota | null = null;

  const profileRes = await api<unknown>(`/users/${encodeURIComponent(username)}`, token);
  quota = profileRes.quota;
  const profile = toProfile(profileRes.data);

  // Phase 3: identify the token owner. Private repos are merged in only
  // when the token belongs to the user being looked up; a token for someone
  // else still raises the rate limit but sees public data only.
  let tokenOwner: string | null = null;
  let tokenMismatch = false;
  if (token) {
    try {
      const me = await api<{ login: string }>('/user', token);
      quota = me.quota ?? quota;
      tokenOwner = me.data.login;
      tokenMismatch = !tokenOwnerMatches(tokenOwner, profile.login);
      if (tokenMismatch) {
        warnings.push(
          `The saved token belongs to @${tokenOwner}, not @${profile.login} — showing public data only (the token still raises the rate limit).`,
        );
      }
    } catch (err) {
      if (err instanceof GitHubError && (err.kind === 'rate-limit' || err.kind === 'bad-token')) throw err;
      warnings.push('Could not verify the saved token owner — showing public data only.');
    }
  }

  // Repos: one page of 100 covers almost everyone; follow up to 3 pages.
  const repos: Repo[] = [];
  for (let page = 1; page <= 3; page++) {
    const res = await api<unknown[]>(
      `/users/${encodeURIComponent(username)}/repos?per_page=100&page=${page}&sort=pushed`,
      token,
    );
    quota = res.quota ?? quota;
    repos.push(...res.data.map(toRepo));
    if (res.data.length < 100) break;
    if (page === 3) warnings.push('Showing the 300 most recently pushed repos.');
  }

  // Private repos: owner listing includes them; merge + dedupe by id.
  let includesPrivate = false;
  if (token && tokenOwner && !tokenMismatch) {
    try {
      const owned: Repo[] = [];
      for (let page = 1; page <= 3; page++) {
        const res = await api<unknown[]>(
          `/user/repos?affiliation=owner&per_page=100&page=${page}&sort=pushed`,
          token,
        );
        quota = res.quota ?? quota;
        owned.push(
          ...res.data.map(toRepo).filter((r) => tokenOwnerMatches(r.fullName.split('/')[0], profile.login)),
        );
        if (res.data.length < 100) break;
      }
      const merged = mergeRepos(repos, owned);
      includesPrivate = merged.some((r) => r.private);
      repos.length = 0;
      repos.push(...merged);
      if (includesPrivate) {
        warnings.push(
          'Private repositories are included because the saved token owns this account. They are visible only in this browser — private data is never uploaded or shared by gh-nexus.',
        );
      }
    } catch (err) {
      if (err instanceof GitHubError && err.kind === 'rate-limit') throw err;
      warnings.push('Could not load private repositories with the saved token — showing public repos only.');
    }
  }

  // Public events (activity heatmap + streak). One page of 100.
  let events: GhEvent[] = [];
  try {
    const res = await api<unknown[]>(`/users/${encodeURIComponent(username)}/events/public?per_page=100`, token);
    quota = res.quota ?? quota;
    events = (res.data as { id: string; type: string; repo: { name: string }; created_at: string }[]).map((e) => ({
      id: e.id, type: e.type, repo: e.repo.name, createdAt: e.created_at,
    }));
  } catch (err) {
    if (err instanceof GitHubError && err.kind === 'rate-limit') throw err;
    warnings.push('Could not load public activity events.');
  }

  // Workflow runs: only for repos likely to have Actions, most recent first.
  const cap = token ? 30 : 12;
  const sixMonthsAgo = Date.now() - 180 * 24 * 60 * 60 * 1000;
  const candidates = repos
    .filter((r) => !r.archived && (r.hasPages || Date.parse(r.pushedAt) > sixMonthsAgo))
    .slice(0, cap);
  if (repos.length > candidates.length) {
    warnings.push(
      `Workflow runs loaded for ${candidates.length} of ${repos.length} repos (most recently active first) to respect GitHub rate limits.`,
    );
  }

  const runs: WorkflowRun[] = [];
  const runRepos: string[] = [];
  let rateLimited = false;
  for (let i = 0; i < candidates.length && !rateLimited; i += 4) {
    const batch = candidates.slice(i, i + 4);
    const results = await Promise.allSettled(
      batch.map((repo) =>
        api<{ workflow_runs: unknown[] }>(
          `/repos/${encodeURIComponent(username)}/${encodeURIComponent(repo.name)}/actions/runs?per_page=30`,
          token,
        ),
      ),
    );
    results.forEach((result, j) => {
      const repo = batch[j];
      if (result.status === 'fulfilled') {
        quota = result.value.quota ?? quota;
        runRepos.push(repo.name);
        runs.push(...result.value.data.workflow_runs.map((d) => toRun(repo.name, d)));
      } else if (result.reason instanceof GitHubError && result.reason.kind === 'rate-limit') {
        rateLimited = true;
        quota = result.reason.quota ?? quota;
      } else {
        warnings.push(`Could not load workflow runs for ${repo.name}.`);
      }
    });
  }
  if (rateLimited) {
    warnings.push('Hit the GitHub rate limit while loading workflow runs — showing partial CI data. Add a token in Settings for a 5,000/hour limit.');
  }

  return {
    version: 1,
    username: profile.login,
    fetchedAt: new Date().toISOString(),
    authenticated: Boolean(token),
    profile,
    repos,
    runs,
    events,
    quota,
    runRepos,
    warnings,
    includesPrivate,
    tokenOwner,
    tokenMismatch,
  };
}

/* ---------------- Phase 2: lazy per-page fetches ---------------- */

async function batched<T>(
  items: T[],
  size: number,
  fn: (item: T) => Promise<void>,
): Promise<boolean> {
  let rateLimited = false;
  for (let i = 0; i < items.length && !rateLimited; i += size) {
    const results = await Promise.allSettled(items.slice(i, i + size).map(fn));
    for (const r of results) {
      if (r.status === 'rejected' && r.reason instanceof GitHubError && r.reason.kind === 'rate-limit') {
        rateLimited = true;
      }
    }
  }
  return rateLimited;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Deployment statuses cost one API call each. Without a token (60/hr) only
 * the newest deployment per environment gets a status; with a token
 * (5,000/hr) every deployment in the timeline does.
 */
export function deploymentStatusTargets(
  deployments: Deployment[],
  token: string | null,
): Deployment[] {
  if (token) return deployments;
  const latestByEnv = new Map<string, Deployment>();
  for (const d of deployments) {
    const existing = latestByEnv.get(d.environment);
    if (!existing || Date.parse(d.createdAt) > Date.parse(existing.createdAt)) {
      latestByEnv.set(d.environment, d);
    }
  }
  return [...latestByEnv.values()];
}

async function fetchRepoDeployments(
  username: string,
  repoName: string,
  token: string | null,
  withStatuses: boolean,
): Promise<{ deployments: Deployment[]; quota: Quota | null; statusesComplete: boolean }> {
  const res = await api<any[]>(
    `/repos/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}/deployments?per_page=20`,
    token,
  );
  const deployments: Deployment[] = res.data.map((d) => ({
    id: d.id,
    repo: repoName,
    environment: d.environment ?? 'production',
    ref: d.ref ?? '',
    sha: d.sha ?? '',
    createdAt: d.created_at,
    state: null,
    stateAt: null,
    environmentUrl: null,
    htmlUrl: d.html_url ?? null,
  }));
  let quota = res.quota;
  if (withStatuses && deployments.length) {
    await batched(deploymentStatusTargets(deployments, token), 4, async (dep) => {
      try {
        const sres = await api<any[]>(
          `/repos/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}/deployments/${dep.id}/statuses?per_page=1`,
          token,
        );
        quota = sres.quota ?? quota;
        const latest = sres.data[0];
        if (latest) {
          dep.state = latest.state ?? null;
          dep.stateAt = latest.created_at ?? null;
          dep.environmentUrl = latest.environment_url || null;
        }
      } catch (err) {
        if (err instanceof GitHubError && err.kind === 'rate-limit') throw err;
        // Status unknown is fine — deployment still listed.
      }
    });
  }
  return { deployments, quota, statusesComplete: Boolean(token) };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Deployments for repos with Pages or loaded workflow runs. Lazy: only
 * fetched when the Sites board (or a repo page) is opened.
 */
export async function fetchDeploymentsBundle(
  snap: Snapshot,
  token: string | null,
): Promise<DeploymentsBundle> {
  const warnings: string[] = [];
  let quota: Quota | null = snap.quota;
  const cap = token ? 30 : 12;
  const candidates = snap.repos
    .filter((r) => !r.archived && (r.hasPages || snap.runRepos.includes(r.name)))
    .slice(0, cap);
  const deployments: Deployment[] = [];
  const reposChecked: string[] = [];
  let statusesComplete = Boolean(token);
  const rateLimited = await batched(candidates, 4, async (repo) => {
    try {
      const result = await fetchRepoDeployments(snap.username, repo.name, token, true);
      statusesComplete = statusesComplete && result.statusesComplete;
      quota = result.quota ?? quota;
      reposChecked.push(repo.name);
      deployments.push(...result.deployments);
    } catch (err) {
      if (err instanceof GitHubError && err.kind === 'rate-limit') throw err;
      warnings.push(`Could not load deployments for ${repo.name}.`);
    }
  });
  if (rateLimited) {
    warnings.push('Hit the GitHub rate limit while loading deployments — showing partial data. Add a token in Settings for a 5,000/hour limit.');
  }
  if (snap.repos.length > candidates.length) {
    warnings.push(`Deployments checked for ${candidates.length} of ${snap.repos.length} repos (Pages/active first) to respect rate limits.`);
  }
  let pagesBuilds: PagesBuild[] = [];
  if (token) {
    try {
      const pb = await fetchPagesBuilds(snap, token);
      pagesBuilds = pb.builds;
      quota = pb.quota ?? quota;
      warnings.push(...pb.warnings);
    } catch (err) {
      if (err instanceof GitHubError && err.kind === 'rate-limit') {
        warnings.push('Hit the GitHub rate limit while loading Pages build status.');
      }
    }
  }
  return {
    username: snap.username,
    fetchedAt: new Date().toISOString(),
    deployments,
    reposChecked,
    statusesComplete,
    quota,
    warnings,
    pagesBuilds,
  };
}

/**
 * Authored PRs via the search API (1 call, most recent 100). Search has its
 * own limit (10/min unauthenticated, 30/min with token) — callers cache
 * aggressively and surface errors readably.
 */
export async function fetchPrBundle(username: string, token: string | null): Promise<PrBundle> {
  const q = encodeURIComponent(`author:${username} type:pr`);
  let res;
  try {
    res = await api<{ total_count: number; items: unknown[] }>(
      `/search/issues?q=${q}&per_page=100&sort=created&order=desc`,
      token,
    );
  } catch (err) {
    if (err instanceof GitHubError && err.kind === 'rate-limit') {
      throw new GitHubError(
        'rate-limit',
        `GitHub search rate limit reached (${token ? '30' : '10'}/minute ${token ? 'with token' : 'without a token'}). Wait a minute and retry${token ? '' : ', or add a read-only token in Settings'}.`,
        err.quota,
      );
    }
    throw err;
  }
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const items: PrItem[] = (res.data.items as any[]).map((d) => ({
    id: d.id,
    number: d.number,
    title: d.title,
    repoFullName: String(d.repository_url ?? '').replace('https://api.github.com/repos/', ''),
    state: d.state === 'open' ? 'open' : 'closed',
    createdAt: d.created_at,
    closedAt: d.closed_at ?? null,
    mergedAt: d.pull_request?.merged_at ?? null,
    htmlUrl: d.html_url,
  }));
  /* eslint-enable @typescript-eslint/no-explicit-any */
  const warnings: string[] = [];
  if (res.data.total_count > items.length) {
    warnings.push(`Showing the ${items.length} most recent of ${res.data.total_count} authored PRs.`);
  }
  return {
    username,
    fetchedAt: new Date().toISOString(),
    totalCount: res.data.total_count,
    items,
    quota: res.quota,
    warnings,
  };
}

/**
 * Lazy repo detail: languages, contributors, deployments, fresh runs,
 * releases, plus token-mode traffic/Pages build and (token owner only)
 * Dependabot alerts.
 */
export async function fetchRepoDetail(
  username: string,
  repoName: string,
  token: string | null,
  opts: { includeAlerts?: boolean } = {},
): Promise<RepoDetail> {
  const warnings: string[] = [];
  let quota: Quota | null = null;
  const enc = encodeURIComponent;
  const base = `/repos/${enc(username)}/${enc(repoName)}`;

  let languages: Record<string, number> = {};
  let contributors: Contributor[] = [];
  let runs: WorkflowRun[] = [];
  let deployments: Deployment[] = [];
  let statusesComplete = false;

  const results = await Promise.allSettled([
    api<Record<string, number>>(`${base}/languages`, token),
    api<unknown[]>(`${base}/contributors?per_page=12`, token),
    api<{ workflow_runs: unknown[] }>(`${base}/actions/runs?per_page=50`, token),
    fetchRepoDeployments(username, repoName, token, true),
    token ? fetchRepoTraffic(username, repoName, token) : Promise.resolve(null),
    token ? fetchPagesBuild(username, repoName, token) : Promise.resolve(null),
    fetchRepoReleases(username, repoName, token),
    token && opts.includeAlerts
      ? fetchRepoAlerts(username, repoName, token)
      : Promise.resolve(null),
  ]);

  const [langRes, contribRes, runsRes, depRes, trafficRes, pagesRes, releasesRes, alertsRes] = results;
  if (langRes.status === 'fulfilled') {
    languages = langRes.value.data;
    quota = langRes.value.quota ?? quota;
  } else if (langRes.reason instanceof GitHubError && langRes.reason.kind === 'rate-limit') {
    throw langRes.reason;
  } else warnings.push('Could not load language breakdown.');

  if (contribRes.status === 'fulfilled') {
    quota = contribRes.value.quota ?? quota;
    /* eslint-disable @typescript-eslint/no-explicit-any */
    contributors = (contribRes.value.data as any[]).map((d) => ({
      login: d.login, avatarUrl: d.avatar_url, contributions: d.contributions, htmlUrl: d.html_url,
    }));
    /* eslint-enable @typescript-eslint/no-explicit-any */
  } else warnings.push('Could not load contributors.');

  if (runsRes.status === 'fulfilled') {
    quota = runsRes.value.quota ?? quota;
    runs = runsRes.value.data.workflow_runs.map((d) => toRun(repoName, d));
  } else warnings.push('Could not load workflow runs for this repo.');

  if (depRes.status === 'fulfilled') {
    deployments = depRes.value.deployments;
    statusesComplete = depRes.value.statusesComplete;
    quota = depRes.value.quota ?? quota;
  } else warnings.push('Could not load deployments for this repo.');

  let traffic: RepoTraffic | null = null;
  if (trafficRes.status === 'fulfilled' && trafficRes.value) {
    traffic = trafficRes.value.traffic;
    quota = trafficRes.value.quota ?? quota;
  } else if (trafficRes.status === 'rejected') {
    warnings.push('Could not load traffic for this repo.');
  }
  let pagesBuild: PagesBuild | null = null;
  if (pagesRes.status === 'fulfilled' && pagesRes.value) {
    pagesBuild = pagesRes.value.build;
    quota = pagesRes.value.quota ?? quota;
  }
  let releases: RepoRelease[] | null = null;
  if (releasesRes.status === 'fulfilled') {
    releases = releasesRes.value.releases;
    quota = releasesRes.value.quota ?? quota;
    if (releasesRes.value.error) warnings.push(releasesRes.value.error);
  } else warnings.push('Could not load releases for this repo.');
  let alerts: RepoAlerts | null = null;
  if (alertsRes.status === 'fulfilled' && alertsRes.value) {
    alerts = alertsRes.value.alerts;
    quota = alertsRes.value.quota ?? quota;
  }

  return {
    username,
    repo: repoName,
    fetchedAt: new Date().toISOString(),
    languages,
    contributors,
    deployments,
    statusesComplete,
    runs,
    quota,
    warnings,
    traffic,
    pagesBuild,
    releases,
    alerts,
  };
}

/* ---------------- Phase 3: token power-ups ---------------- */

/** Who the saved token belongs to + remaining quota. /rate_limit is free. */
export async function fetchTokenStatus(token: string): Promise<TokenStatus> {
  const me = await api<{ login: string; avatar_url: string; html_url: string }>('/user', token);
  const scopesHeader = me.headers.get('x-oauth-scopes');
  const scopes = scopesHeader
    ? scopesHeader.split(',').map((s) => s.trim()).filter(Boolean)
    : null;
  let quota = me.quota;
  try {
    const rl = await api<{ rate: { limit: number; remaining: number; reset: number } }>('/rate_limit', token);
    quota = {
      limit: rl.data.rate.limit,
      remaining: rl.data.rate.remaining,
      resetAt: new Date(rl.data.rate.reset * 1000).toISOString(),
    };
  } catch { /* quota from /user headers is enough */ }
  return {
    owner: me.data.login,
    avatarUrl: me.data.avatar_url,
    htmlUrl: me.data.html_url,
    scopes: scopes && scopes.length ? scopes : null,
    quota,
    checkedAt: new Date().toISOString(),
  };
}

const emptySeries = (): TrafficSeries => ({ count: 0, uniques: 0, days: [] });

/* eslint-disable @typescript-eslint/no-explicit-any */
function toSeries(d: any, key: 'views' | 'clones'): TrafficSeries {
  return {
    count: d?.count ?? 0,
    uniques: d?.uniques ?? 0,
    days: ((d?.[key] ?? []) as any[]).map((day) => ({
      date: String(day.timestamp).slice(0, 10),
      count: day.count ?? 0,
      uniques: day.uniques ?? 0,
    })),
  };
}

/**
 * 14-day traffic for one repo (4 calls). Needs push access — permission
 * failures come back as RepoTraffic.error, never a throw (except rate limit).
 */
export async function fetchRepoTraffic(
  username: string,
  repoName: string,
  token: string,
): Promise<{ traffic: RepoTraffic; quota: Quota | null }> {
  const base = `/repos/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}/traffic`;
  let quota: Quota | null = null;
  try {
    const [views, clones, referrers, paths] = await Promise.all([
      api<any>(`${base}/views`, token),
      api<any>(`${base}/clones`, token),
      api<any[]>(`${base}/popular/referrers`, token),
      api<any[]>(`${base}/popular/paths`, token),
    ]);
    quota = paths.quota ?? referrers.quota ?? clones.quota ?? views.quota;
    return {
      quota,
      traffic: {
        repo: repoName,
        views: toSeries(views.data, 'views'),
        clones: toSeries(clones.data, 'clones'),
        referrers: referrers.data.map((r) => ({
          referrer: r.referrer, count: r.count ?? 0, uniques: r.uniques ?? 0,
        })),
        paths: paths.data.map((r) => ({
          path: r.path, title: r.title ?? r.path, count: r.count ?? 0, uniques: r.uniques ?? 0,
        })),
      },
    };
  } catch (err) {
    if (err instanceof GitHubError && err.kind === 'rate-limit') throw err;
    return {
      quota: err instanceof GitHubError ? err.quota : null,
      traffic: {
        repo: repoName,
        views: emptySeries(), clones: emptySeries(), referrers: [], paths: [],
        error: 'Traffic unavailable — GitHub only shares it with accounts that have push access to this repo.',
      },
    };
  }
}

/**
 * Traffic for the most recently pushed repos (token owner only — callers
 * check tokenOwnerMatches first). 4 calls/repo, capped at 15 repos.
 */
export async function fetchTrafficBundle(snap: Snapshot, token: string): Promise<TrafficBundle> {
  const warnings: string[] = [];
  let quota: Quota | null = snap.quota;
  const candidates = snap.repos.filter((r) => !r.archived).slice(0, 15);
  if (snap.repos.length > candidates.length) {
    warnings.push(`Traffic loaded for the ${candidates.length} most recently pushed repos.`);
  }
  const repos: RepoTraffic[] = [];
  const rateLimited = await batched(candidates, 3, async (repo) => {
    const result = await fetchRepoTraffic(snap.username, repo.name, token);
    quota = result.quota ?? quota;
    repos.push(result.traffic);
  });
  if (rateLimited) warnings.push('Hit the GitHub rate limit while loading traffic — showing partial data.');
  return { username: snap.username, fetchedAt: new Date().toISOString(), repos, quota, warnings };
}

/** Latest GitHub Pages build for one repo; null when no Pages/no permission. */
export async function fetchPagesBuild(
  username: string,
  repoName: string,
  token: string,
): Promise<{ build: PagesBuild | null; quota: Quota | null }> {
  try {
    const res = await api<any>(
      `/repos/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}/pages/builds/latest`,
      token,
    );
    const d = res.data;
    return {
      quota: res.quota,
      build: {
        repo: repoName,
        status: d.status ?? null,
        durationSec: typeof d.duration === 'number' ? Math.round(d.duration / 1000) : null,
        error: d.error?.message ?? null,
        createdAt: d.created_at ?? null,
        updatedAt: d.updated_at ?? null,
        url: d.url ?? null,
      },
    };
  } catch (err) {
    if (err instanceof GitHubError && err.kind === 'rate-limit') throw err;
    return { build: null, quota: err instanceof GitHubError ? err.quota : null };
  }
}

/** Pages builds for every Pages repo in the snapshot (token mode). */
export async function fetchPagesBuilds(
  snap: Snapshot,
  token: string,
): Promise<{ builds: PagesBuild[]; quota: Quota | null; warnings: string[] }> {
  const warnings: string[] = [];
  let quota: Quota | null = snap.quota;
  const candidates = snap.repos.filter((r) => r.hasPages && !r.archived).slice(0, 30);
  const builds: PagesBuild[] = [];
  const rateLimited = await batched(candidates, 4, async (repo) => {
    const result = await fetchPagesBuild(snap.username, repo.name, token);
    quota = result.quota ?? quota;
    if (result.build) builds.push(result.build);
  });
  if (rateLimited) warnings.push('Hit the GitHub rate limit while loading Pages build status.');
  return { builds, quota, warnings };
}

/**
 * Actions billing minutes for the token owner. The endpoint 403/404s on
 * many plans/token types — that degrades to an unavailable summary with a
 * labeled note, never a hard failure.
 */
export async function fetchBilling(username: string, token: string): Promise<BillingBundle> {
  try {
    const res = await api<unknown>(
      `/users/${encodeURIComponent(username)}/settings/billing/actions`,
      token,
    );
    return {
      username, fetchedAt: new Date().toISOString(),
      summary: parseBilling(res.data), quota: res.quota,
    };
  } catch (err) {
    if (err instanceof GitHubError && err.kind === 'rate-limit') throw err;
    return {
      username,
      fetchedAt: new Date().toISOString(),
      summary: {
        available: false, totalMinutesUsed: null, includedMinutes: null,
        totalPaidMinutesUsed: null, breakdown: [],
        note: 'GitHub did not return Actions billing for this account/token (common on free plans and fine-grained tokens). Showing run-time totals from loaded runs instead.',
      },
      quota: err instanceof GitHubError ? err.quota : null,
    };
  }
}

/** Recent notifications for the token owner. Read-only — no mark-read writes. */
export async function fetchNotifications(token: string): Promise<NotificationsBundle> {
  const res = await api<any[]>('/notifications?per_page=50', token);
  const items: NotificationItem[] = res.data.map((d) => ({
    id: String(d.id),
    reason: d.reason ?? '',
    unread: Boolean(d.unread),
    updatedAt: d.updated_at,
    title: d.subject?.title ?? '(no title)',
    type: d.subject?.type ?? '',
    repoFullName: d.repository?.full_name ?? '',
    url: d.repository?.html_url ?? null,
  }));
  // Owner login for labeling; notifications are always the token owner's.
  let owner = '';
  try {
    const me = await api<{ login: string }>('/user', token);
    owner = me.data.login;
  } catch { /* label stays blank */ }
  return {
    owner,
    fetchedAt: new Date().toISOString(),
    unread: unreadCount(items),
    items,
    quota: res.quota,
    warnings: items.length >= 50 ? ['Showing the 50 most recent notifications.'] : [],
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/* ---------------- Phase 5: gists, starred, people, calendar, alerts, releases ---------------- */

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Recent gists (1 call). Public endpoint by default; when the saved token
 * owns the account and private visibility is on, /gists also returns
 * secret gists (marked as such; filtered out again in public view).
 */
export async function fetchGists(
  username: string,
  token: string | null,
  includeSecret: boolean,
): Promise<GistsBundle> {
  const path = includeSecret && token
    ? '/gists?per_page=30'
    : `/users/${encodeURIComponent(username)}/gists?per_page=30`;
  const res = await api<any[]>(path, token);
  const gists: GistItem[] = res.data.map((d) => ({
    id: String(d.id),
    description: d.description || null,
    htmlUrl: d.html_url,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
    comments: d.comments ?? 0,
    files: Object.values(d.files ?? {}).map((f: any) => ({
      filename: f.filename, language: f.language ?? null,
    })),
    public: Boolean(d.public),
  }));
  return {
    username,
    fetchedAt: new Date().toISOString(),
    gists,
    includesSecret: includeSecret && Boolean(token),
    quota: res.quota,
    warnings: gists.length >= 30 ? ['Showing the 30 most recently updated gists.'] : [],
  };
}

/**
 * Starred repos with starred-at dates (star+json media type), up to 3
 * pages of 100. hasMore flags when the cap cut the list short.
 */
export async function fetchStarred(username: string, token: string | null): Promise<StarredBundle> {
  const items: StarredItem[] = [];
  let quota: Quota | null = null;
  let hasMore = false;
  for (let page = 1; page <= 3; page++) {
    const res = await api<any[]>(
      `/users/${encodeURIComponent(username)}/starred?per_page=100&page=${page}`,
      token,
      { accept: 'application/vnd.github.star+json' },
    );
    quota = res.quota ?? quota;
    for (const d of res.data) {
      // With the star media type each entry wraps the repo; tolerate both.
      const repoData = d.repo ?? d;
      items.push({ repo: toRepo(repoData), starredAt: d.starred_at ?? null });
    }
    if (res.data.length < 100) break;
    if (page === 3) hasMore = true;
  }
  return {
    username,
    fetchedAt: new Date().toISOString(),
    items,
    hasMore,
    quota,
    warnings: hasMore ? ['Showing the 300 most recently starred repos.'] : [],
  };
}

function toPerson(d: any): Person {
  return { login: d.login, avatarUrl: d.avatar_url, htmlUrl: d.html_url, type: d.type ?? 'User' };
}

async function fetchPeopleList(
  username: string,
  kind: 'followers' | 'following',
  token: string | null,
): Promise<{ people: Person[]; quota: Quota | null; capped: boolean }> {
  const people: Person[] = [];
  let quota: Quota | null = null;
  let capped = false;
  for (let page = 1; page <= 3; page++) {
    const res = await api<any[]>(
      `/users/${encodeURIComponent(username)}/${kind}?per_page=100&page=${page}`,
      token,
    );
    quota = res.quota ?? quota;
    people.push(...res.data.map(toPerson));
    if (res.data.length < 100) break;
    if (page === 3) capped = true;
  }
  return { people, quota, capped };
}

/** Followers + following (up to 300 each) for the people explorer. */
export async function fetchPeople(username: string, token: string | null): Promise<PeopleBundle> {
  const [followers, following] = await Promise.all([
    fetchPeopleList(username, 'followers', token),
    fetchPeopleList(username, 'following', token),
  ]);
  const warnings: string[] = [];
  if (followers.capped) warnings.push('Showing the first 300 followers; mutuals are computed within the loaded lists.');
  if (following.capped) warnings.push('Showing the first 300 accounts followed; mutuals are computed within the loaded lists.');
  return {
    username,
    fetchedAt: new Date().toISOString(),
    followers: followers.people,
    following: following.people,
    quota: following.quota ?? followers.quota,
    warnings,
  };
}

const CALENDAR_QUERY = `
query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    contributionsCollection(from: $from, to: $to) {
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

/**
 * True contribution calendar via GraphQL (token required — GraphQL has no
 * unauthenticated access). Counts include private contributions when the
 * account shares them; restrictedContributions is reported separately.
 */
export async function fetchContributionCalendar(
  username: string,
  year: number,
  token: string,
): Promise<ContributionCalendar> {
  const res = await api<any>('/graphql', token, {
    method: 'POST',
    body: {
      query: CALENDAR_QUERY,
      variables: {
        login: username,
        from: `${year}-01-01T00:00:00Z`,
        to: `${year}-12-31T23:59:59Z`,
      },
    },
  });
  if (Array.isArray(res.data?.errors) && res.data.errors.length) {
    throw new GitHubError(
      'other',
      `GitHub GraphQL error: ${res.data.errors[0]?.message ?? 'unknown error'}`,
      res.quota,
    );
  }
  const collection = res.data?.data?.user?.contributionsCollection;
  if (!collection?.contributionCalendar) {
    throw new GitHubError('not-found', 'GitHub returned no contribution data for that user/year.', res.quota);
  }
  const days = (collection.contributionCalendar.weeks ?? []).flatMap((w: any) =>
    (w.contributionDays ?? []).map((d: any) => ({ date: d.date, count: d.contributionCount ?? 0 })),
  );
  days.sort((a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date));
  return {
    username,
    year,
    fetchedAt: new Date().toISOString(),
    totalContributions: collection.contributionCalendar.totalContributions ?? 0,
    restrictedContributions: collection.restrictedContributionsCount ?? 0,
    days,
    quota: res.quota,
    warnings: [],
  };
}

/**
 * Open Dependabot alerts for one repo (1 call, up to 100). Disabled alerts
 * or a token without the Dependabot-alerts read permission degrade to a
 * labeled unavailable state — never a throw (except rate limit).
 */
export async function fetchRepoAlerts(
  username: string,
  repoName: string,
  token: string,
): Promise<{ alerts: RepoAlerts; quota: Quota | null }> {
  const unavailable = (note: string, quota: Quota | null): { alerts: RepoAlerts; quota: Quota | null } => ({
    quota,
    alerts: {
      repo: repoName, state: 'unavailable', total: 0, truncated: false,
      bySeverity: emptySeverityCounts(), topAlerts: [], note,
    },
  });
  try {
    const res = await api<any[]>(
      `/repos/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}/dependabot/alerts?state=open&per_page=100`,
      token,
    );
    const bySeverity = emptySeverityCounts();
    const items = res.data.map((d) => {
      const severity = normalizeSeverity(
        d.security_advisory?.severity ?? d.security_vulnerability?.severity,
      );
      bySeverity[severity] += 1;
      return {
        packageName: d.dependency?.package?.name ?? 'unknown package',
        severity,
        summary: d.security_advisory?.summary ?? '',
        htmlUrl: d.html_url ?? null,
      };
    });
    items.sort(
      (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity),
    );
    return {
      quota: res.quota,
      alerts: {
        repo: repoName,
        state: 'ok',
        total: items.length,
        truncated: items.length >= 100,
        bySeverity,
        topAlerts: items.slice(0, 5),
        note: items.length >= 100 ? 'Showing the first 100 open alerts.' : null,
      },
    };
  } catch (err) {
    if (err instanceof GitHubError && err.kind === 'rate-limit') throw err;
    if (err instanceof GitHubError && (err.kind === 'not-found' || err.kind === 'other')) {
      return unavailable(
        'Alerts unavailable — Dependabot alerts may be disabled for this repo, or the saved token lacks the Dependabot alerts read permission.',
        err.quota,
      );
    }
    return {
      quota: err instanceof GitHubError ? err.quota : null,
      alerts: {
        repo: repoName, state: 'error', total: 0, truncated: false,
        bySeverity: emptySeverityCounts(), topAlerts: [],
        note: 'Could not load Dependabot alerts for this repo.',
      },
    };
  }
}

/**
 * Dependabot alerts across the most recently pushed repos (token owner
 * only — callers check tokenOwnerMatches). 1 call/repo, capped at 30.
 */
export async function fetchAlertsBundle(snap: Snapshot, token: string): Promise<AlertsBundle> {
  const warnings: string[] = [];
  let quota: Quota | null = snap.quota;
  const candidates = snap.repos.filter((r) => !r.archived).slice(0, 30);
  if (snap.repos.length > candidates.length) {
    warnings.push(`Security alerts checked for the ${candidates.length} most recently pushed repos.`);
  }
  const repos: RepoAlerts[] = [];
  const rateLimited = await batched(candidates, 4, async (repo) => {
    const result = await fetchRepoAlerts(snap.username, repo.name, token);
    quota = result.quota ?? quota;
    repos.push(result.alerts);
  });
  if (rateLimited) warnings.push('Hit the GitHub rate limit while loading security alerts — showing partial data.');
  return { username: snap.username, fetchedAt: new Date().toISOString(), repos, quota, warnings };
}

function toRelease(d: any): RepoRelease {
  const assets = (d.assets ?? []).map((a: any) => ({
    name: a.name, downloadCount: a.download_count ?? 0, sizeBytes: a.size ?? 0,
  }));
  return {
    id: d.id,
    tag: d.tag_name ?? '',
    name: d.name || null,
    publishedAt: d.published_at ?? d.created_at ?? null,
    htmlUrl: d.html_url,
    prerelease: Boolean(d.prerelease),
    draft: Boolean(d.draft),
    assets,
    totalDownloads: assets.reduce((s: number, a: { downloadCount: number }) => s + a.downloadCount, 0),
  };
}

/** Releases for one repo with asset download counts (1 call, up to 30). */
export async function fetchRepoReleases(
  username: string,
  repoName: string,
  token: string | null,
): Promise<{ releases: RepoRelease[]; quota: Quota | null; error?: string }> {
  try {
    const res = await api<any[]>(
      `/repos/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}/releases?per_page=30`,
      token,
    );
    return { releases: res.data.map(toRelease), quota: res.quota };
  } catch (err) {
    if (err instanceof GitHubError && err.kind === 'rate-limit') throw err;
    return {
      releases: [],
      quota: err instanceof GitHubError ? err.quota : null,
      error: `Could not load releases for ${repoName}.`,
    };
  }
}

/**
 * Releases across repos for the aggregate downloads tile. Lazy/on-demand:
 * 1 call/repo, capped at 12 without a token, 30 with one.
 */
export async function fetchReleasesBundle(
  snap: Snapshot,
  token: string | null,
): Promise<ReleasesBundle> {
  const warnings: string[] = [];
  let quota: Quota | null = snap.quota;
  const cap = token ? 30 : 12;
  const candidates = snap.repos.filter((r) => !r.archived).slice(0, cap);
  if (snap.repos.length > candidates.length) {
    warnings.push(`Releases checked for the ${candidates.length} most recently pushed repos.`);
  }
  const repos: RepoReleases[] = [];
  const rateLimited = await batched(candidates, 4, async (repo) => {
    const result = await fetchRepoReleases(snap.username, repo.name, token);
    quota = result.quota ?? quota;
    repos.push({
      repo: repo.name,
      releases: result.releases,
      totalDownloads: result.releases.reduce((s, r) => s + r.totalDownloads, 0),
      ...(result.error ? { error: result.error } : {}),
    });
  });
  if (rateLimited) warnings.push('Hit the GitHub rate limit while loading releases — showing partial data.');
  return { username: snap.username, fetchedAt: new Date().toISOString(), repos, quota, warnings };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
