import type {
  Contributor, Deployment, DeploymentsBundle, GhEvent, PrBundle, PrItem,
  Profile, Quota, Repo, RepoDetail, Snapshot, WorkflowRun,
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
}

async function api<T>(path: string, token: string | null): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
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
  return { data: (await res.json()) as T, quota };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function toProfile(d: any): Profile {
  return {
    login: d.login, name: d.name ?? null, avatarUrl: d.avatar_url, bio: d.bio ?? null,
    htmlUrl: d.html_url, followers: d.followers, following: d.following,
    publicRepos: d.public_repos, createdAt: d.created_at,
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
  return {
    username: snap.username,
    fetchedAt: new Date().toISOString(),
    deployments,
    reposChecked,
    statusesComplete,
    quota,
    warnings,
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

/** Lazy repo detail: languages, contributors, deployments, fresh runs (4 calls). */
export async function fetchRepoDetail(
  username: string,
  repoName: string,
  token: string | null,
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
  ]);

  const [langRes, contribRes, runsRes, depRes] = results;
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
  };
}
