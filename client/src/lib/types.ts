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
}
