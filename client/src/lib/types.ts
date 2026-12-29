export interface Profile {
  login: string;
  name: string | null;
  avatarUrl: string;
  bio: string | null;
  htmlUrl: string;
  followers: number;
  following: number;
  publicRepos: number;
  createdAt: string;
  company: string | null;
  location: string | null;
}

export interface Repo {
  id: number;
  name: string;
  fullName: string;
  description: string | null;
  language: string | null;
  stars: number;
  forks: number;
  watchers: number;
  sizeKb: number;
  topics: string[];
  license: string | null;
  homepage: string | null;
  hasPages: boolean;
  openIssues: number;
  pushedAt: string;
  createdAt: string;
  archived: boolean;
  fork: boolean;
  private: boolean;
  htmlUrl: string;
  defaultBranch: string;
}

export interface WorkflowRun {
  id: number;
  repo: string;
  workflowName: string;
  status: string; // queued | in_progress | completed
  conclusion: string | null; // success | failure | cancelled | skipped | ...
  event: string;
  branch: string | null;
  runNumber: number;
  createdAt: string;
  updatedAt: string;
  durationSec: number | null;
  htmlUrl: string;
  /** Head commit SHA / timestamp when the API provides them (Phase 2+). */
  headSha?: string | null;
  headCommitAt?: string | null;
}

export interface Deployment {
  id: number;
  repo: string;
  environment: string;
  ref: string;
  sha: string;
  createdAt: string;
  /** Latest deployment status state: success | failure | error | in_progress | queued | pending | inactive | null (unknown). */
  state: string | null;
  /** When the latest status was recorded (deployment "live" time on success). */
  stateAt: string | null;
  /** Live URL from the latest status, when present. */
  environmentUrl: string | null;
  htmlUrl: string | null;
}

export interface DeploymentsBundle {
  username: string;
  fetchedAt: string;
  deployments: Deployment[];
  /** Repos whose deployments were fetched. */
  reposChecked: string[];
  /** True when every deployment's status was fetched (token mode); false = latest-per-environment only. */
  statusesComplete?: boolean;
  quota: Quota | null;
  warnings: string[];
  /** Latest GitHub Pages build per Pages repo (Phase 3, token mode). */
  pagesBuilds?: PagesBuild[];
}

export interface PrItem {
  id: number;
  number: number;
  title: string;
  /** owner/repo the PR targets. */
  repoFullName: string;
  state: 'open' | 'closed';
  createdAt: string;
  closedAt: string | null;
  mergedAt: string | null;
  htmlUrl: string;
}

export interface PrBundle {
  username: string;
  fetchedAt: string;
  /** Total authored PRs per search API (may exceed items.length). */
  totalCount: number;
  items: PrItem[];
  quota: Quota | null;
  warnings: string[];
}

export interface Contributor {
  login: string;
  avatarUrl: string;
  contributions: number;
  htmlUrl: string;
}

export interface RepoDetail {
  username: string;
  repo: string;
  fetchedAt: string;
  /** Language -> bytes of code. */
  languages: Record<string, number>;
  contributors: Contributor[];
  deployments: Deployment[];
  /** True when every deployment's status was fetched (token mode). */
  statusesComplete?: boolean;
  runs: WorkflowRun[];
  quota: Quota | null;
  warnings: string[];
  /** Phase 3, token mode only; null when unavailable/no permission. */
  traffic?: RepoTraffic | null;
  pagesBuild?: PagesBuild | null;
}

export interface GhEvent {
  id: string;
  type: string;
  repo: string;
  createdAt: string;
}

export interface Quota {
  limit: number;
  remaining: number;
  resetAt: string | null; // ISO
}

export interface Snapshot {
  version: 1;
  username: string;
  fetchedAt: string; // ISO
  authenticated: boolean;
  profile: Profile;
  repos: Repo[];
  runs: WorkflowRun[];
  events: GhEvent[];
  quota: Quota | null;
  /** Repos we fetched workflow runs for (subset, to respect rate limits). */
  runRepos: string[];
  warnings: string[];
  /** Phase 3: private repos merged in because the saved token owns this account. */
  includesPrivate?: boolean;
  /** Login of the saved token's owner, when a token was used. */
  tokenOwner?: string | null;
  /** Saved token belongs to a different user than the one looked up. */
  tokenMismatch?: boolean;
}

/* ---------------- Phase 3: token power-ups ---------------- */

export interface TrafficDay {
  date: string; // ISO date
  count: number;
  uniques: number;
}

export interface TrafficSeries {
  count: number;
  uniques: number;
  days: TrafficDay[];
}

export interface Referrer {
  referrer: string;
  count: number;
  uniques: number;
}

export interface PopularPath {
  path: string;
  title: string;
  count: number;
  uniques: number;
}

export interface RepoTraffic {
  repo: string;
  views: TrafficSeries;
  clones: TrafficSeries;
  referrers: Referrer[];
  paths: PopularPath[];
  /** Set when traffic could not be loaded (e.g. no push access). */
  error?: string;
}

export interface TrafficBundle {
  username: string;
  fetchedAt: string;
  repos: RepoTraffic[];
  quota: Quota | null;
  warnings: string[];
}

export interface PagesBuild {
  repo: string;
  /** built | building | errored | null when unknown */
  status: string | null;
  durationSec: number | null;
  error: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  url: string | null;
}

export interface TokenStatus {
  owner: string;
  avatarUrl: string;
  htmlUrl: string;
  /** Classic-token scopes from x-oauth-scopes; null for fine-grained tokens (not exposed). */
  scopes: string[] | null;
  quota: Quota | null;
  checkedAt: string;
}

export interface NotificationItem {
  id: string;
  reason: string;
  unread: boolean;
  updatedAt: string;
  title: string;
  type: string;
  repoFullName: string;
  url: string | null;
}

export interface NotificationsBundle {
  owner: string;
  fetchedAt: string;
  unread: number;
  items: NotificationItem[];
  quota: Quota | null;
  warnings: string[];
}

export interface BillingSummary {
  available: boolean;
  totalMinutesUsed: number | null;
  includedMinutes: number | null;
  totalPaidMinutesUsed: number | null;
  breakdown: { product: string; minutes: number }[];
  note: string;
}

export interface BillingBundle {
  username: string;
  fetchedAt: string;
  summary: BillingSummary;
  quota: Quota | null;
}
