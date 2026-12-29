import { describe, expect, it } from 'vitest';
import {
  activityHeatmap,
  applyPrivateVisibility,
  compareStats,
  compareWinner,
  DEFAULT_REPO_FILTERS,
  filterDeployments,
  filterPrItems,
  filterRepos,
  filterTraffic,
  privateRepoNames,
  repoFilterOptions,
  yearInReview,
  aggregatePrStats,
  aggregateTraffic,
  ciSuccessRate,
  currentlyFailing,
  cycleTimeSec,
  deployFrequency,
  deploysInLastDays,
  healthScore,
  languageBreakdown,
  medianCycleTimeSec,
  medianDurationSec,
  mergeRepos,
  needsAttention,
  parseBilling,
  tokenOwnerMatches,
  unreadCount,
  workflowTimingTotals,
  shippingStreak,
  sitesBoard,
  successTrend,
  workflowStats,
  aggregateDownloads,
  aggregateStarred,
  contributionLevel,
  emptySeverityCounts,
  filterGists,
  filterRepoRows,
  gistLanguage,
  normalizeSeverity,
  rollupAlerts,
  shapeContributionCalendar,
  splitPeople,
  worstSeverity,
  addToWatchlist,
  ALERT_POLL_INTERVAL_MS,
  failureAlerts,
  isWatched,
  mergeSeenFailureIds,
  newFailures,
  normalizeWatchlist,
  removeFromWatchlist,
  shouldPoll,
  sortWatchlistRows,
  WATCHLIST_CAP,
  watchlistRow,
  watchlistSummary,
  ciRateDelta,
  ciRateSparkline,
  deploySparkline,
  deploysDelta,
  periodDelta,
  sparklineSegments,
  weeklyCounts,
} from './metrics';
import type {
  Deployment, GhEvent, GistItem, NotificationItem, Person, PrItem, Repo,
  RepoAlerts, RepoReleases, RepoTraffic, Snapshot, StarredItem, WorkflowRun,
} from './types';

const NOW = new Date('2026-12-29T12:00:00Z'); // a Tuesday

function repo(partial: Partial<Repo>): Repo {
  return {
    id: 1, name: 'demo', fullName: 'u/demo', description: 'A demo', language: 'TypeScript',
    stars: 0, forks: 0, watchers: 0, sizeKb: 100, topics: [], license: 'MIT',
    homepage: null, hasPages: false, openIssues: 0, pushedAt: '2026-12-29T00:00:00Z',
    createdAt: '2026-01-01T00:00:00Z', archived: false, fork: false, private: false,
    htmlUrl: 'https://github.com/u/demo', defaultBranch: 'main', ...partial,
  };
}

function run(partial: Partial<WorkflowRun>): WorkflowRun {
  return {
    id: 1, repo: 'demo', workflowName: 'CI', status: 'completed', conclusion: 'success',
    event: 'push', branch: 'main', runNumber: 1, createdAt: '2026-12-29T00:00:00Z',
    updatedAt: '2026-12-29T00:01:00Z', durationSec: 60,
    htmlUrl: 'https://github.com/u/demo/actions/runs/1', ...partial,
  };
}

function event(day: string): GhEvent {
  return { id: day, type: 'PushEvent', repo: 'u/demo', createdAt: `${day}T10:00:00Z` };
}

describe('deployFrequency / deploysInLastDays', () => {
  const runs = [
    run({ workflowName: 'Deploy to GitHub Pages', createdAt: '2026-12-28T10:00:00Z' }),
    run({ workflowName: 'Deploy', createdAt: '2026-12-29T09:00:00Z' }),
    run({ workflowName: 'Deploy', conclusion: 'failure', createdAt: '2026-12-29T10:00:00Z' }),
    run({ workflowName: 'CI', createdAt: '2026-12-29T11:00:00Z' }),
    run({ workflowName: 'Deploy', createdAt: '2026-11-01T10:00:00Z' }), // outside 30d, inside 12w
  ];
  it('counts only successful deploy-named runs in window', () => {
    expect(deploysInLastDays(runs, 30, NOW)).toBe(2);
  });
  it('buckets by week, oldest first', () => {
    const buckets = deployFrequency(runs, 12, NOW);
    expect(buckets).toHaveLength(12);
    const last = buckets[buckets.length - 1];
    expect(last.deploys).toBe(2);
    expect(last.runs).toBe(4);
    expect(buckets.reduce((s, b) => s + b.deploys, 0)).toBe(3);
  });
});

describe('ciSuccessRate / medianDurationSec', () => {
  it('excludes cancelled/skipped', () => {
    const runs = [
      run({ conclusion: 'success' }), run({ conclusion: 'success' }),
      run({ conclusion: 'success' }), run({ conclusion: 'failure' }),
      run({ conclusion: 'cancelled' }), run({ conclusion: 'skipped' }),
    ];
    expect(ciSuccessRate(runs)).toBe(75);
    expect(ciSuccessRate([])).toBeNull();
  });
  it('median of durations', () => {
    expect(medianDurationSec([run({ durationSec: 10 }), run({ durationSec: 30 }), run({ durationSec: 20 })])).toBe(20);
    expect(medianDurationSec([run({ durationSec: null })])).toBeNull();
  });
});

describe('shippingStreak', () => {
  it('counts back from today', () => {
    expect(shippingStreak([event('2026-12-29'), event('2026-12-28'), event('2026-12-27'), event('2026-12-25')], [], NOW)).toBe(3);
  });
  it('counts back from yesterday when today is empty', () => {
    expect(shippingStreak([event('2026-12-28'), event('2026-12-27')], [], NOW)).toBe(2);
  });
  it('zero when neither today nor yesterday', () => {
    expect(shippingStreak([event('2026-12-20')], [], NOW)).toBe(0);
  });
});

describe('languageBreakdown', () => {
  it('groups by primary language, skips forks/archived, sorts by size', () => {
    const slices = languageBreakdown([
      repo({ name: 'a', language: 'TypeScript', sizeKb: 500 }),
      repo({ name: 'b', language: 'TypeScript', sizeKb: 300 }),
      repo({ name: 'c', language: 'C#', sizeKb: 1000 }),
      repo({ name: 'd', language: 'Go', sizeKb: 9999, fork: true }),
      repo({ name: 'e', language: null, sizeKb: 10 }),
    ]);
    expect(slices[0]).toEqual({ language: 'C#', repos: 1, sizeKb: 1000 });
    expect(slices[1]).toEqual({ language: 'TypeScript', repos: 2, sizeKb: 800 });
    expect(slices[2].language).toBe('Other');
    expect(slices).toHaveLength(3);
  });
});

describe('healthScore', () => {
  it('perfect repo scores 100', () => {
    const r = repo({ homepage: 'https://example.com' });
    expect(healthScore(r, run({ conclusion: 'success' }), NOW)).toBe(100);
  });
  it('stale, failing, bare repo scores low', () => {
    const r = repo({
      description: null, license: null, homepage: null, hasPages: false,
      openIssues: 20, pushedAt: '2026-01-01T00:00:00Z',
    });
    expect(healthScore(r, run({ conclusion: 'failure' }), NOW)).toBe(0);
  });
  it('no runs fetched gets neutral CI points', () => {
    const r = repo({ homepage: 'https://example.com' });
    expect(healthScore(r, undefined, NOW)).toBe(87); // 30+12+15+10+10+10
  });
});

describe('needsAttention', () => {
  it('flags failing CI and stale repos with open issues', () => {
    const snap = {
      repos: [
        repo({ name: 'broken' }),
        repo({ name: 'stale', openIssues: 3, pushedAt: '2026-08-01T00:00:00Z' }),
        repo({ name: 'fine' }),
      ],
      runs: [run({ repo: 'broken', conclusion: 'failure' }), run({ repo: 'fine' })],
    } as Snapshot;
    const items = needsAttention(snap, NOW);
    expect(items.map((i) => i.kind).sort()).toEqual(['failing-ci', 'stale-issues']);
  });
});

describe('activityHeatmap', () => {
  it('produces weeks*7 cells ending today with counts', () => {
    const cells = activityHeatmap([event('2026-12-29'), event('2026-12-29'), event('2026-12-28')], 4, NOW);
    expect(cells).toHaveLength(28);
    expect(cells[cells.length - 1]).toEqual({ date: '2026-12-29', count: 2 });
    expect(cells[cells.length - 2].count).toBe(1);
  });
});

describe('workflowStats / flaky / currentlyFailing', () => {
  const seq = (repoName: string, workflow: string, conclusions: string[]) =>
    conclusions.map((c, i) => run({
      id: i + 1, repo: repoName, workflowName: workflow, conclusion: c,
      createdAt: `2026-12-${String(20 + i).padStart(2, '0')}T10:00:00Z`,
      durationSec: 60 * (i + 1),
    }));
  const runs = [
    ...seq('alpha', 'CI', ['success', 'failure', 'success', 'failure', 'success']), // 4 flips, flaky
    ...seq('beta', 'CI', ['success', 'success', 'failure']), // latest failing, not flaky
    ...seq('beta', 'Deploy', ['success', 'success']),
  ];
  const stats = workflowStats(runs);

  it('aggregates per repo+workflow with rates and durations', () => {
    const alpha = stats.find((s) => s.repo === 'alpha');
    expect(alpha?.runs).toBe(5);
    expect(alpha?.successRate).toBe(60);
    expect(alpha?.medianDurationSec).toBe(180);
    expect(alpha?.p95DurationSec).toBe(300);
    expect(alpha?.latestConclusion).toBe('success');
  });
  it('flags flaky only with both outcomes, 4+ decided, 3+ flips', () => {
    expect(stats.find((s) => s.repo === 'alpha')?.flaky).toBe(true);
    expect(stats.find((s) => s.repo === 'alpha')?.flips).toBe(4);
    expect(stats.filter((s) => s.flaky)).toHaveLength(1);
  });
  it('currentlyFailing returns workflows whose latest run failed', () => {
    const failing = currentlyFailing(stats);
    expect(failing).toHaveLength(1);
    expect(failing[0].repo).toBe('beta');
    expect(failing[0].workflowName).toBe('CI');
  });
});

describe('successTrend', () => {
  it('buckets decided runs by week with rates', () => {
    const runs = [
      run({ conclusion: 'success', createdAt: '2026-12-29T09:00:00Z' }),
      run({ conclusion: 'failure', createdAt: '2026-12-28T09:00:00Z' }),
      run({ conclusion: 'cancelled', createdAt: '2026-12-28T10:00:00Z' }), // excluded
      run({ conclusion: 'success', createdAt: '2026-12-21T09:00:00Z' }),
    ];
    const trend = successTrend(runs, 2, NOW);
    expect(trend).toHaveLength(2);
    expect(trend[1]).toMatchObject({ successes: 1, failures: 1, rate: 50 });
    expect(trend[0]).toMatchObject({ successes: 1, failures: 0, rate: 100 });
  });
});

function deployment(partial: Partial<Deployment>): Deployment {
  return {
    id: 1, repo: 'demo', environment: 'github-pages', ref: 'master', sha: 'abc123',
    createdAt: '2026-12-29T10:05:00Z', state: 'success', stateAt: '2026-12-29T10:06:00Z',
    environmentUrl: 'https://u.github.io/demo/', htmlUrl: null, ...partial,
  };
}

describe('cycleTimeSec / medianCycleTimeSec', () => {
  const runs = [
    run({
      workflowName: 'Deploy to GitHub Pages', headSha: 'abc123',
      headCommitAt: '2026-12-29T10:00:00Z', createdAt: '2026-12-29T10:01:00Z',
    }),
    run({
      workflowName: 'Deploy', repo: 'other', headSha: 'zzz',
      headCommitAt: '2026-12-29T09:00:00Z', createdAt: '2026-12-29T09:01:00Z',
    }),
  ];
  it('measures head-commit to deployment-success for SHA match', () => {
    expect(cycleTimeSec(deployment({}), runs)).toBe(360);
  });
  it('returns null for non-success or unmatched deployments', () => {
    expect(cycleTimeSec(deployment({ state: 'failure' }), runs)).toBeNull();
    expect(cycleTimeSec(deployment({ repo: 'nope' }), runs)).toBeNull();
  });
  it('median across deployments ignores nulls', () => {
    const deps = [
      deployment({}),
      deployment({ id: 2, repo: 'other', sha: 'zzz', stateAt: '2026-12-29T09:10:00Z', createdAt: '2026-12-29T09:09:00Z' }),
      deployment({ id: 3, state: 'failure' }),
    ];
    // 360s and 600s -> median 480
    expect(medianCycleTimeSec(deps, runs)).toBe(480);
  });
});

describe('sitesBoard', () => {
  it('latest deployment per env plus Pages repos without records', () => {
    const repos = [
      repo({ name: 'demo', fullName: 'u/demo', hasPages: true }),
      repo({ name: 'plain', fullName: 'u/plain', hasPages: true }),
      repo({ name: 'hidden', fullName: 'u/hidden' }),
    ];
    const deps = [
      deployment({ id: 1, createdAt: '2026-12-20T10:00:00Z', stateAt: '2026-12-20T10:01:00Z' }),
      deployment({ id: 2 }),
    ];
    const rows = sitesBoard(repos, deps, []);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ repo: 'demo', state: 'success', liveUrl: 'https://u.github.io/demo/' });
    expect(rows[1]).toMatchObject({ repo: 'plain', state: null, liveUrl: 'https://u.github.io/plain/' });
  });
});

describe('aggregatePrStats', () => {
  const pr = (partial: Partial<PrItem>): PrItem => ({
    id: 1, number: 1, title: 'x', repoFullName: 'u/demo', state: 'closed',
    createdAt: '2026-12-01T00:00:00Z', closedAt: '2026-12-03T00:00:00Z',
    mergedAt: '2026-12-03T00:00:00Z', htmlUrl: 'https://github.com/u/demo/pull/1', ...partial,
  });
  const items = [
    pr({ id: 1 }), // merged in 48h, own repo
    pr({ id: 2, createdAt: '2026-12-01T00:00:00Z', mergedAt: '2026-12-02T00:00:00Z', closedAt: '2026-12-02T00:00:00Z' }), // 24h
    pr({ id: 3, mergedAt: null }), // closed unmerged
    pr({ id: 4, state: 'open', mergedAt: null, closedAt: null }),
    pr({ id: 5, repoFullName: 'other/project', mergedAt: '2026-12-04T00:00:00Z', closedAt: '2026-12-04T00:00:00Z' }), // OSS merged 72h
  ];
  it('computes merge rate, median time-to-merge, OSS split', () => {
    const stats = aggregatePrStats(items, 'u');
    expect(stats).toMatchObject({
      total: 5, merged: 3, open: 1, closedUnmerged: 1,
      mergeRate: 75, medianTimeToMergeHours: 48, oss: 1, ossMerged: 1, ownRepo: 4,
    });
  });
  it('handles empty input', () => {
    expect(aggregatePrStats([], 'u')).toMatchObject({ total: 0, mergeRate: null, medianTimeToMergeHours: null });
  });
});

import { deploymentStatusTargets } from './github';

describe('deploymentStatusTargets (token-aware status fetching)', () => {
  const dep = (id: number, environment: string, createdAt: string): Deployment => ({
    id, repo: 'demo', environment, ref: 'main', sha: 'abc', createdAt,
    state: null, stateAt: null, environmentUrl: null, htmlUrl: null,
  });
  const deployments = [
    dep(1, 'github-pages', '2026-12-01T00:00:00Z'),
    dep(2, 'github-pages', '2026-12-03T00:00:00Z'),
    dep(3, 'preview', '2026-12-02T00:00:00Z'),
  ];
  it('without a token, targets only the newest deployment per environment', () => {
    expect(deploymentStatusTargets(deployments, null).map((d) => d.id).sort()).toEqual([2, 3]);
  });
  it('with a token, targets every deployment', () => {
    expect(deploymentStatusTargets(deployments, 'tok')).toHaveLength(3);
  });
  it('handles empty input', () => {
    expect(deploymentStatusTargets([], null)).toEqual([]);
    expect(deploymentStatusTargets([], 'tok')).toEqual([]);
  });
});

describe('Phase 3: tokenOwnerMatches / mergeRepos', () => {
  it('matches case-insensitively, rejects mismatch and null', () => {
    expect(tokenOwnerMatches('OctoCat', 'octocat')).toBe(true);
    expect(tokenOwnerMatches('octocat', 'someone-else')).toBe(false);
    expect(tokenOwnerMatches(null, 'octocat')).toBe(false);
    expect(tokenOwnerMatches(undefined, 'octocat')).toBe(false);
  });
  it('dedupes by id with owner listing winning, sorts by pushed desc', () => {
    const pub = [
      repo({ id: 1, name: 'a', pushedAt: '2026-12-01T00:00:00Z' }),
      repo({ id: 2, name: 'b', pushedAt: '2026-12-03T00:00:00Z', private: false }),
    ];
    const owned = [
      repo({ id: 2, name: 'b', pushedAt: '2026-12-03T00:00:00Z', private: true }),
      repo({ id: 3, name: 'secret', pushedAt: '2026-12-02T00:00:00Z', private: true }),
    ];
    const merged = mergeRepos(pub, owned);
    expect(merged.map((r) => r.name)).toEqual(['b', 'secret', 'a']);
    expect(merged.find((r) => r.id === 2)?.private).toBe(true);
    expect(merged.filter((r) => r.private)).toHaveLength(2);
  });
  it('handles empty owner list', () => {
    expect(mergeRepos([repo({ id: 1 })], [])).toHaveLength(1);
    expect(mergeRepos([], [])).toEqual([]);
  });
});

describe('Phase 3: aggregateTraffic', () => {
  const traffic = (partial: Partial<RepoTraffic>): RepoTraffic => ({
    repo: 'demo',
    views: { count: 0, uniques: 0, days: [] },
    clones: { count: 0, uniques: 0, days: [] },
    referrers: [], paths: [], ...partial,
  });
  it('totals views/clones, ranks top by views, excludes errored repos', () => {
    const agg = aggregateTraffic([
      traffic({ repo: 'a', views: { count: 100, uniques: 40, days: [] }, clones: { count: 10, uniques: 5, days: [] } }),
      traffic({ repo: 'b', views: { count: 250, uniques: 90, days: [] }, clones: { count: 3, uniques: 3, days: [] } }),
      traffic({ repo: 'c', views: { count: 999, uniques: 999, days: [] }, error: 'no push access' }),
    ]);
    expect(agg.totalViews).toBe(350);
    expect(agg.totalViewUniques).toBe(130);
    expect(agg.totalClones).toBe(13);
    expect(agg.reposWithTraffic).toBe(2);
    expect(agg.topByViews.map((t) => t.repo)).toEqual(['b', 'a']);
  });
  it('handles empty input', () => {
    expect(aggregateTraffic([])).toMatchObject({ totalViews: 0, topByViews: [] });
  });
});

describe('Phase 3: workflowTimingTotals / parseBilling / unreadCount', () => {
  it('sums wall-clock minutes per workflow, skipping null durations', () => {
    const timing = workflowTimingTotals([
      run({ repo: 'a', workflowName: 'CI', durationSec: 600 }),
      run({ repo: 'a', workflowName: 'CI', durationSec: 300 }),
      run({ repo: 'b', workflowName: 'Deploy', durationSec: 120 }),
      run({ repo: 'b', workflowName: 'Deploy', durationSec: null }),
    ]);
    expect(timing.totalMinutes).toBe(17);
    expect(timing.byWorkflow[0]).toMatchObject({ repo: 'a', workflowName: 'CI', runs: 2, totalMinutes: 15 });
    expect(workflowTimingTotals([]).totalMinutes).toBe(0);
  });
  it('parses a billing payload with breakdown', () => {
    const summary = parseBilling({
      total_minutes_used: 1234, included_minutes: 2000, total_paid_minutes_used: 0,
      minutes_used_breakdown: { UBUNTU: 1000, MACOS: 234, WINDOWS: 'x' },
    });
    expect(summary.available).toBe(true);
    expect(summary.totalMinutesUsed).toBe(1234);
    expect(summary.breakdown).toEqual([
      { product: 'UBUNTU', minutes: 1000 },
      { product: 'MACOS', minutes: 234 },
    ]);
  });
  it('degrades to unavailable on missing/malformed billing data', () => {
    for (const bad of [null, undefined, {}, { total_minutes_used: 'lots' }, 'nope']) {
      const summary = parseBilling(bad);
      expect(summary.available).toBe(false);
      expect(summary.totalMinutesUsed).toBeNull();
      expect(summary.note.length).toBeGreaterThan(0);
    }
  });
  it('counts unread notifications', () => {
    const item = (unread: boolean): NotificationItem => ({
      id: '1', reason: 'mention', unread, updatedAt: '2026-12-29T00:00:00Z',
      title: 't', type: 'Issue', repoFullName: 'u/demo', url: null,
    });
    expect(unreadCount([item(true), item(false), item(true)])).toBe(2);
    expect(unreadCount([])).toBe(0);
  });
});


/* ---------------- Phase 4 ---------------- */

function snapshot(partial: Partial<Snapshot>): Snapshot {
  return {
    version: 1, username: 'u', fetchedAt: '2026-12-29T00:00:00Z', authenticated: true,
    profile: {
      login: 'u', name: 'U', avatarUrl: '', bio: null, htmlUrl: 'https://github.com/u',
      followers: 10, following: 5, publicRepos: 1, createdAt: '2020-01-01T00:00:00Z',
      company: null, location: null,
    },
    repos: [], runs: [], events: [], quota: null, runRepos: [], warnings: [],
    includesPrivate: true, tokenOwner: 'u', tokenMismatch: false,
    ...partial,
  };
}

describe('applyPrivateVisibility', () => {
  const snap = snapshot({
    repos: [
      repo({ id: 1, name: 'pub', fullName: 'u/pub' }),
      repo({ id: 2, name: 'secret', fullName: 'u/secret', private: true }),
    ],
    runs: [run({ repo: 'pub' }), run({ id: 2, repo: 'secret' })],
    events: [
      { id: '1', type: 'PushEvent', repo: 'u/pub', createdAt: '2026-12-29T00:00:00Z' },
      { id: '2', type: 'PushEvent', repo: 'u/secret', createdAt: '2026-12-29T00:00:00Z' },
    ],
    runRepos: ['pub', 'secret'],
  });

  it('returns snapshot unchanged when private shown', () => {
    expect(applyPrivateVisibility(snap, true)).toBe(snap);
  });

  it('strips private repos, runs, events, runRepos when hidden', () => {
    const visible = applyPrivateVisibility(snap, false);
    expect(visible.repos.map((r) => r.name)).toEqual(['pub']);
    expect(visible.runs.map((r) => r.repo)).toEqual(['pub']);
    expect(visible.events.map((e) => e.repo)).toEqual(['u/pub']);
    expect(visible.runRepos).toEqual(['pub']);
    expect(visible.includesPrivate).toBe(false);
    // original untouched
    expect(snap.repos).toHaveLength(2);
  });

  it('filters deployments, traffic, and PR items by private names', () => {
    const priv = privateRepoNames(snap);
    const dep = (repoName: string): Deployment => ({
      id: 1, repo: repoName, environment: 'github-pages', ref: 'main', sha: 'abc',
      createdAt: '2026-12-29T00:00:00Z', state: 'success', stateAt: null,
      environmentUrl: null, htmlUrl: null,
    });
    expect(filterDeployments([dep('pub'), dep('secret')], priv).map((d) => d.repo)).toEqual(['pub']);
    const traffic = (repoName: string): RepoTraffic => ({
      repo: repoName,
      views: { count: 1, uniques: 1, days: [] },
      clones: { count: 0, uniques: 0, days: [] },
      referrers: [], paths: [],
    });
    expect(filterTraffic([traffic('pub'), traffic('secret')], priv).map((t) => t.repo)).toEqual(['pub']);
    const pr = (full: string): PrItem => ({
      id: 1, number: 1, title: 'x', repoFullName: full, state: 'open',
      createdAt: '2026-12-29T00:00:00Z', closedAt: null, mergedAt: null,
      htmlUrl: 'https://github.com/x',
    });
    expect(filterPrItems([pr('u/pub'), pr('u/secret'), pr('other/secret')], priv)
      .map((p) => p.repoFullName)).toEqual(['u/pub', 'other/secret']);
  });
});

describe('compareStats / compareWinner', () => {
  it('aggregates headline stats', () => {
    const snap = snapshot({
      repos: [repo({ stars: 5 }), repo({ id: 2, name: 'b', fullName: 'u/b', stars: 7 })],
      runs: [
        run({ workflowName: 'Deploy', createdAt: '2026-12-28T00:00:00Z' }),
        run({ id: 2, conclusion: 'failure', createdAt: '2026-12-28T01:00:00Z' }),
      ],
    });
    const stats = compareStats(snap, NOW);
    expect(stats.repos).toBe(2);
    expect(stats.stars).toBe(12);
    expect(stats.deploys30).toBe(1);
    expect(stats.ciSuccess).toBe(50);
    expect(stats.followers).toBe(10);
    expect(stats.accountYears).toBe(6);
  });

  it('picks winners, ties, and null handling', () => {
    expect(compareWinner(5, 3)).toBe('a');
    expect(compareWinner(3, 5)).toBe('b');
    expect(compareWinner(5, 5)).toBe('tie');
    expect(compareWinner(null, 5)).toBe('b');
    expect(compareWinner(5, null)).toBe('a');
    expect(compareWinner(null, null)).toBe('tie');
    expect(compareWinner(2, 5, false)).toBe('a'); // lower is better
  });
});

describe('yearInReview', () => {
  const snap = snapshot({
    repos: [
      repo({ id: 1, name: 'a', fullName: 'u/a', language: 'TypeScript', sizeKb: 300,
             createdAt: '2026-02-01T00:00:00Z', pushedAt: '2026-12-01T00:00:00Z' }),
      repo({ id: 2, name: 'b', fullName: 'u/b', language: 'C#', sizeKb: 100,
             createdAt: '2024-01-01T00:00:00Z', pushedAt: '2025-06-01T00:00:00Z' }),
    ],
    runs: [
      run({ repo: 'a', workflowName: 'Deploy', createdAt: '2026-03-01T10:00:00Z' }),
      run({ id: 2, repo: 'a', workflowName: 'Deploy', createdAt: '2026-03-02T10:00:00Z' }),
      run({ id: 3, repo: 'a', workflowName: 'CI', conclusion: 'failure', createdAt: '2026-03-03T10:00:00Z' }),
      run({ id: 4, repo: 'b', workflowName: 'Deploy', createdAt: '2025-03-01T10:00:00Z' }),
    ],
    events: [
      { id: '1', type: 'PushEvent', repo: 'u/a', createdAt: '2026-03-01T09:00:00Z' },
      { id: '2', type: 'PushEvent', repo: 'u/a', createdAt: '2026-03-02T09:00:00Z' },
    ],
  });
  const prs: PrItem[] = [
    { id: 1, number: 1, title: 'x', repoFullName: 'u/a', state: 'closed',
      createdAt: '2026-04-01T00:00:00Z', closedAt: '2026-04-02T00:00:00Z',
      mergedAt: '2026-04-02T00:00:00Z', htmlUrl: 'https://github.com/x' },
    { id: 2, number: 2, title: 'y', repoFullName: 'u/a', state: 'open',
      createdAt: '2025-04-01T00:00:00Z', closedAt: null, mergedAt: null,
      htmlUrl: 'https://github.com/y' },
  ];

  it('computes year totals, streak, busiest month, top repo, PRs', () => {
    const y = yearInReview(snap, 2026, prs);
    expect(y.deploys).toBe(2);
    expect(y.runs).toBe(3);
    expect(y.ciSuccess).toBe(67);
    expect(y.activeDays).toBe(3);
    expect(y.longestStreak).toBe(3);
    expect(y.busiestMonth).toEqual({ month: 2, label: 'Mar', activity: 5 });
    expect(y.topRepo).toEqual({ repo: 'a', deploys: 2, runs: 3 });
    expect(y.reposCreated).toBe(1);
    expect(y.prsMerged).toBe(1);
    expect(y.prsOpened).toBe(1);
    expect(y.monthly[2].deploys).toBe(2);
    expect(y.notes.length).toBeGreaterThan(0);
  });

  it('language shift compares year vs before', () => {
    const y = yearInReview(snap, 2026, null);
    const ts = y.languageShift.find((l) => l.language === 'TypeScript');
    const cs = y.languageShift.find((l) => l.language === 'C#');
    expect(ts).toEqual({ language: 'TypeScript', yearShare: 100, beforeShare: 0 });
    expect(cs).toEqual({ language: 'C#', yearShare: 0, beforeShare: 100 });
    expect(y.prsMerged).toBeNull();
  });

  it('empty year yields zeros, not crashes', () => {
    const y = yearInReview(snap, 2020, []);
    expect(y.deploys).toBe(0);
    expect(y.busiestMonth).toBeNull();
    expect(y.topRepo).toBeNull();
    expect(y.longestStreak).toBe(0);
  });
});

describe('filterRepos / repoFilterOptions', () => {
  const repos = [
    repo({ id: 1, name: 'alpha', fullName: 'u/alpha', language: 'TypeScript', topics: ['web'],
           stars: 3, sizeKb: 50, pushedAt: '2026-12-20T00:00:00Z' }),
    repo({ id: 2, name: 'beta', fullName: 'u/beta', language: 'Go', topics: ['cli', 'web'],
           stars: 9, sizeKb: 500, private: true, pushedAt: '2026-12-28T00:00:00Z' }),
    repo({ id: 3, name: 'gamma', fullName: 'u/gamma', language: null, topics: [],
           stars: 1, sizeKb: 10, archived: true, pushedAt: '2025-01-01T00:00:00Z',
           description: 'Old thing' }),
  ];
  const latest = new Map<string, WorkflowRun>();

  it('filters by language, topic, visibility, archived, text', () => {
    const f = (patch: Partial<typeof DEFAULT_REPO_FILTERS>) =>
      filterRepos(repos, { ...DEFAULT_REPO_FILTERS, ...patch }, latest, NOW).map((r) => r.name);
    expect(f({ language: 'Go' })).toEqual(['beta']);
    expect(f({ topic: 'web', sort: 'name' })).toEqual(['alpha', 'beta']);
    expect(f({ visibility: 'private' })).toEqual(['beta']);
    expect(f({ visibility: 'public', sort: 'name' })).toEqual(['alpha', 'gamma']);
    expect(f({ archived: 'archived' })).toEqual(['gamma']);
    expect(f({ archived: 'active', sort: 'name' })).toEqual(['alpha', 'beta']);
    expect(f({ text: 'old' })).toEqual(['gamma']); // description match
  });

  it('sorts by stars, size, name, pushed', () => {
    const f = (sort: typeof DEFAULT_REPO_FILTERS.sort) =>
      filterRepos(repos, { ...DEFAULT_REPO_FILTERS, sort }, latest, NOW).map((r) => r.name);
    expect(f('stars')).toEqual(['beta', 'alpha', 'gamma']);
    expect(f('size')).toEqual(['beta', 'alpha', 'gamma']);
    expect(f('name')).toEqual(['alpha', 'beta', 'gamma']);
    expect(f('pushed')).toEqual(['beta', 'alpha', 'gamma']);
  });

  it('collects filter options', () => {
    expect(repoFilterOptions(repos)).toEqual({
      languages: ['Go', 'Other', 'TypeScript'],
      topics: ['cli', 'web'],
    });
  });
});

/* ---------------- Phase 5 ---------------- */

function person(login: string): Person {
  return { login, avatarUrl: '', htmlUrl: `https://github.com/${login}`, type: 'User' };
}

describe('splitPeople (mutuals)', () => {
  it('splits mutuals and one-way follows, case-insensitive', () => {
    const split = splitPeople(
      [person('Alice'), person('bob'), person('carol')],
      [person('alice'), person('dave')],
    );
    expect(split.mutuals.map((p) => p.login)).toEqual(['Alice']);
    expect(split.followersOnly.map((p) => p.login)).toEqual(['bob', 'carol']);
    expect(split.followingOnly.map((p) => p.login)).toEqual(['dave']);
  });
  it('handles empty lists', () => {
    expect(splitPeople([], [])).toEqual({ mutuals: [], followersOnly: [], followingOnly: [] });
  });
});

describe('aggregateStarred', () => {
  const items: StarredItem[] = [
    { repo: repo({ id: 1, name: 'a', fullName: 'x/a', language: 'Go', sizeKb: 500, stars: 100, topics: ['cli', 'web'] }), starredAt: '2026-12-01T00:00:00Z' },
    { repo: repo({ id: 2, name: 'b', fullName: 'y/b', language: 'Go', sizeKb: 300, stars: 5000, topics: ['cli'] }), starredAt: '2026-12-20T00:00:00Z' },
    { repo: repo({ id: 3, name: 'c', fullName: 'z/c', language: 'Rust', sizeKb: 900, stars: 50, topics: [] }), starredAt: null },
  ];
  it('aggregates languages, topics, totals', () => {
    const agg = aggregateStarred(items);
    expect(agg.total).toBe(3);
    expect(agg.languages[0]).toEqual({ language: 'Rust', repos: 1, sizeKb: 900 });
    expect(agg.languages.find((l) => l.language === 'Go')?.repos).toBe(2);
    expect(agg.topics).toEqual([
      { topic: 'cli', count: 2 },
      { topic: 'web', count: 1 },
    ]);
    expect(agg.totalStarsOnStarred).toBe(5150);
  });
  it('ranks top-by-stars and recently-starred (null dates last)', () => {
    const agg = aggregateStarred(items);
    expect(agg.topByStars.map((i) => i.repo.name)).toEqual(['b', 'a', 'c']);
    expect(agg.recentlyStarred.map((i) => i.repo.name)).toEqual(['b', 'a', 'c']);
  });
});

function repoAlerts(partial: Partial<RepoAlerts>): RepoAlerts {
  return {
    repo: 'demo', state: 'ok', total: 0, truncated: false,
    bySeverity: emptySeverityCounts(), topAlerts: [], note: null, ...partial,
  };
}

describe('alerts severity rollup', () => {
  it('normalizes and ranks severities', () => {
    expect(normalizeSeverity('HIGH')).toBe('high');
    expect(normalizeSeverity('moderate')).toBe('unknown');
    expect(normalizeSeverity(null)).toBe('unknown');
    expect(worstSeverity({ ...emptySeverityCounts(), low: 2, high: 1 })).toBe('high');
    expect(worstSeverity(emptySeverityCounts())).toBeNull();
  });
  it('rolls up across repos, skipping unavailable, ranking worst first', () => {
    const rollup = rollupAlerts([
      repoAlerts({ repo: 'a', total: 3, bySeverity: { ...emptySeverityCounts(), medium: 3 } }),
      repoAlerts({ repo: 'b', total: 1, bySeverity: { ...emptySeverityCounts(), critical: 1 } }),
      repoAlerts({ repo: 'c', state: 'unavailable' }),
      repoAlerts({ repo: 'd', total: 0 }),
    ]);
    expect(rollup.totalOpen).toBe(4);
    expect(rollup.bySeverity.critical).toBe(1);
    expect(rollup.bySeverity.medium).toBe(3);
    expect(rollup.reposWithAlerts).toBe(2);
    expect(rollup.reposChecked).toBe(4);
    expect(rollup.reposUnavailable).toBe(1);
    expect(rollup.worst).toBe('critical');
    expect(rollup.ranked.map((r) => r.repo)).toEqual(['b', 'a']);
  });
  it('needsAttention surfaces security alerts', () => {
    const snap = {
      repos: [repo({ name: 'a', htmlUrl: 'https://github.com/u/a' })],
      runs: [],
    } as unknown as Snapshot;
    const items = needsAttention(snap, NOW, [
      repoAlerts({ repo: 'a', total: 2, bySeverity: { ...emptySeverityCounts(), high: 2 } }),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe('security-alerts');
    expect(items[0].detail).toContain('2 open Dependabot alerts (worst: high)');
    expect(items[0].url).toBe('https://github.com/u/a/security/dependabot');
  });
});

describe('aggregateDownloads', () => {
  const repos: RepoReleases[] = [
    {
      repo: 'a', totalDownloads: 150,
      releases: [
        { id: 1, tag: 'v1', name: null, publishedAt: null, htmlUrl: '', prerelease: false, draft: false, totalDownloads: 100,
          assets: [{ name: 'a.zip', downloadCount: 100, sizeBytes: 10 }] },
        { id: 2, tag: 'v2', name: null, publishedAt: null, htmlUrl: '', prerelease: false, draft: false, totalDownloads: 50,
          assets: [{ name: 'a2.zip', downloadCount: 50, sizeBytes: 10 }] },
      ],
    },
    { repo: 'b', totalDownloads: 0, releases: [] },
    { repo: 'c', totalDownloads: 999, releases: [], error: 'boom' },
  ];
  it('totals downloads/releases, excludes errored repos, ranks assets', () => {
    const agg = aggregateDownloads(repos);
    expect(agg.totalDownloads).toBe(150);
    expect(agg.totalReleases).toBe(2);
    expect(agg.reposWithReleases).toBe(1);
    expect(agg.byRepo).toEqual([{ repo: 'a', downloads: 150, releases: 2 }]);
    expect(agg.topAssets[0]).toEqual({ repo: 'a', tag: 'v1', asset: 'a.zip', downloads: 100 });
  });
});

describe('contribution calendar shaping', () => {
  it('levels use fixed thresholds', () => {
    expect([0, 1, 3, 4, 6, 7, 9, 10, 50].map(contributionLevel))
      .toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
  it('pads to Sunday alignment and computes streak/active/busiest', () => {
    // 2026-12-29 is a Tuesday; week starting Sunday 2026-12-27.
    const shape = shapeContributionCalendar([
      { contributionDays: [
        { date: '2026-12-29', contributionCount: 2 },
        { date: '2026-12-30', contributionCount: 5 },
        { date: '2026-12-31', contributionCount: 0 },
      ] },
      { contributionDays: [
        { date: '2027-01-01', contributionCount: 1 },
        { date: '2027-01-02', contributionCount: 1 },
      ] },
    ]);
    expect(shape.cells.slice(0, 2)).toEqual([null, null]); // Sun + Mon pad
    expect(shape.cells[2]).toEqual({ date: '2026-12-29', count: 2 });
    expect(shape.activeDays).toBe(4);
    expect(shape.longestStreak).toBe(2);
    expect(shape.busiestDay).toEqual({ date: '2026-12-30', count: 5 });
    expect(shape.weeks).toBe(1); // Tue-Sat all in one Sunday-start week
  });
  it('handles an empty calendar', () => {
    const shape = shapeContributionCalendar([]);
    expect(shape.cells).toEqual([]);
    expect(shape.busiestDay).toBeNull();
    expect(shape.longestStreak).toBe(0);
  });
});

describe('gists + private filtering', () => {
  const gists: GistItem[] = [
    { id: '1', description: 'pub', htmlUrl: '', createdAt: '', updatedAt: '', comments: 0,
      files: [{ filename: 'a.ts', language: 'TypeScript' }], public: true },
    { id: '2', description: 'secret', htmlUrl: '', createdAt: '', updatedAt: '', comments: 0,
      files: [{ filename: 'b.md', language: null }, { filename: 'c.py', language: 'Python' }], public: false },
  ];
  it('filters secret gists in public view', () => {
    expect(filterGists(gists, true)).toHaveLength(2);
    expect(filterGists(gists, false).map((g) => g.id)).toEqual(['1']);
  });
  it('gist language is first file with a language', () => {
    expect(gistLanguage(gists[0])).toBe('TypeScript');
    expect(gistLanguage(gists[1])).toBe('Python');
  });
  it('filterRepoRows removes private repo rows', () => {
    const rows = [{ repo: 'a' }, { repo: 'Secret' }];
    expect(filterRepoRows(rows, new Set(['secret']))).toEqual([{ repo: 'a' }]);
    expect(filterRepoRows(rows, new Set())).toEqual(rows);
  });
});

/* ---------------- Phase 6: watchlist + failure alerts ---------------- */

describe('watchlist list management', () => {
  it('normalizes: trims, strips @, dedupes case-insensitively, caps', () => {
    expect(normalizeWatchlist([' @Octocat ', 'octocat', '', 'hubot']))
      .toEqual(['Octocat', 'hubot']);
    const many = Array.from({ length: WATCHLIST_CAP + 5 }, (_, i) => `user${i}`);
    expect(normalizeWatchlist(many)).toHaveLength(WATCHLIST_CAP);
  });
  it('adds, rejects duplicates and overflow', () => {
    expect(addToWatchlist([], 'octocat')).toEqual({ status: 'added', list: ['octocat'] });
    expect(addToWatchlist(['octocat'], '@OCTOCAT').status).toBe('already');
    expect(addToWatchlist([], '  ').status).toBe('invalid');
    const full = Array.from({ length: WATCHLIST_CAP }, (_, i) => `user${i}`);
    expect(addToWatchlist(full, 'onemore').status).toBe('full');
  });
  it('removes and checks membership case-insensitively', () => {
    expect(removeFromWatchlist(['Octocat', 'hubot'], '@octocat')).toEqual(['hubot']);
    expect(isWatched(['Octocat'], 'octocat')).toBe(true);
    expect(isWatched(['Octocat'], 'hubot')).toBe(false);
  });
});

describe('watchlistRow / summary / sort', () => {
  const failingSnap = snapshot({
    username: 'alice',
    fetchedAt: '2026-12-29T11:50:00Z', // 10 min before NOW: fresh
    repos: [repo({ name: 'site', stars: 5, pushedAt: '2026-12-28T00:00:00Z' })],
    runs: [
      run({ id: 1, repo: 'site', workflowName: 'Deploy', createdAt: '2026-12-29T09:00:00Z' }),
      run({ id: 2, repo: 'site', workflowName: 'Deploy', createdAt: '2026-12-27T09:00:00Z' }),
      run({ id: 3, repo: 'site', workflowName: 'CI', conclusion: 'failure', createdAt: '2026-12-29T10:00:00Z' }),
      run({ id: 4, repo: 'site', workflowName: 'CI', createdAt: '2026-12-26T10:00:00Z' }),
    ],
    events: [{ id: 'e1', type: 'PushEvent', repo: 'alice/site', createdAt: '2026-12-29T10:30:00Z' }],
  });
  const quietSnap = snapshot({
    username: 'bob',
    fetchedAt: '2026-12-29T10:00:00Z', // 2h before NOW: stale
    repos: [repo({ name: 'lib', pushedAt: '2026-12-20T00:00:00Z' })],
    runs: [run({ id: 9, repo: 'lib', workflowName: 'CI', createdAt: '2026-12-20T10:00:00Z' })],
    events: [],
  });

  it('aggregates deploys, failing workflows, CI, activity, staleness', () => {
    const row = watchlistRow(failingSnap, NOW);
    expect(row.stale).toBe(false);
    expect(row.deploys30).toBe(2);
    expect(row.latestDeploys.map((d) => d.id)).toEqual([1, 2]);
    expect(row.failing.map((f) => f.workflowName)).toEqual(['CI']);
    expect(row.ciSuccess).toBe(75);
    expect(row.lastActivityAt).toBe('2026-12-29T10:30:00Z');
    expect(watchlistRow(quietSnap, NOW).stale).toBe(true);
    expect(watchlistRow(quietSnap, NOW).failing).toEqual([]);
  });
  it('sorts failing accounts first and summarizes', () => {
    const rows = sortWatchlistRows([
      watchlistRow(quietSnap, NOW),
      watchlistRow(failingSnap, NOW),
    ]);
    expect(rows.map((r) => r.username)).toEqual(['alice', 'bob']);
    expect(watchlistSummary(rows)).toEqual({
      accounts: 2, accountsFailing: 1, failingWorkflows: 1, deploys30: 2, staleAccounts: 1,
    });
  });
  it('respects public view when the snapshot is visibility-filtered first', () => {
    const snap = snapshot({
      username: 'alice',
      repos: [
        repo({ id: 1, name: 'pub', fullName: 'alice/pub' }),
        repo({ id: 2, name: 'secret', fullName: 'alice/secret', private: true }),
      ],
      runs: [
        run({ id: 1, repo: 'secret', workflowName: 'CI', conclusion: 'failure' }),
        run({ id: 2, repo: 'pub', workflowName: 'Deploy' }),
      ],
    });
    const publicRow = watchlistRow(applyPrivateVisibility(snap, false), NOW);
    expect(publicRow.repos).toBe(1);
    expect(publicRow.failing).toEqual([]);
    expect(publicRow.includesPrivate).toBe(false);
    const ownerRow = watchlistRow(applyPrivateVisibility(snap, true), NOW);
    expect(ownerRow.failing).toHaveLength(1);
  });
});

describe('failure alerts: dedupe + recency', () => {
  const snapA = snapshot({
    username: 'alice',
    runs: [
      run({ id: 101, repo: 'site', workflowName: 'CI', conclusion: 'failure', createdAt: '2026-12-29T11:30:00Z' }),
      run({ id: 102, repo: 'site', workflowName: 'CI', conclusion: 'failure', createdAt: '2026-12-29T08:00:00Z' }),
      run({ id: 103, repo: 'site', workflowName: 'CI', createdAt: '2026-12-29T11:45:00Z' }),
    ],
  });
  const snapB = snapshot({
    username: 'bob',
    runs: [
      run({ id: 201, repo: 'lib', workflowName: 'Tests', conclusion: 'failure', createdAt: '2026-12-20T10:00:00Z' }),
    ],
  });

  it('collects failures across accounts, newest first', () => {
    expect(failureAlerts([snapA, snapB]).map((a) => a.runId)).toEqual([101, 102, 201]);
  });
  it('alerts only on unseen failures since the last check', () => {
    const since = Date.parse('2026-12-29T11:00:00Z');
    expect(newFailures([snapA, snapB], [], since, NOW).map((a) => a.runId)).toEqual([101]);
    expect(newFailures([snapA, snapB], [101], since, NOW)).toEqual([]);
  });
  it('never alerts on failures older than the 24h recency window', () => {
    // Last check was long ago (tab closed for days): only recent failures alert.
    const since = Date.parse('2026-12-01T00:00:00Z');
    expect(newFailures([snapA, snapB], [], since, NOW).map((a) => a.runId))
      .toEqual([101, 102]);
  });
  it('merges seen ids without duplicates and caps the list', () => {
    expect(mergeSeenFailureIds([1, 2], [2, 3, 3])).toEqual([1, 2, 3]);
    expect(mergeSeenFailureIds([1, 2, 3], [4], 3)).toEqual([2, 3, 4]);
  });
});

describe('shouldPoll gating', () => {
  const base = {
    enabled: true,
    documentHidden: false,
    watchlistCount: 2,
    lastCheckedMs: NOW.getTime() - ALERT_POLL_INTERVAL_MS,
    nowMs: NOW.getTime(),
  };
  it('polls when enabled, visible, watching, and interval elapsed', () => {
    expect(shouldPoll(base)).toBe(true);
    expect(shouldPoll({ ...base, lastCheckedMs: null })).toBe(true);
  });
  it('pauses when disabled, hidden, empty, busy, or too soon', () => {
    expect(shouldPoll({ ...base, enabled: false })).toBe(false);
    expect(shouldPoll({ ...base, documentHidden: true })).toBe(false);
    expect(shouldPoll({ ...base, watchlistCount: 0 })).toBe(false);
    expect(shouldPoll({ ...base, busy: true })).toBe(false);
    expect(shouldPoll({ ...base, lastCheckedMs: NOW.getTime() - 60_000 })).toBe(false);
  });
});

describe('Polish 2: sparklines + period deltas', () => {
  const deploy = (iso: string) => run({ workflowName: 'Deploy', createdAt: iso });

  it('deploySparkline buckets successful deploys by week', () => {
    const runs = [
      deploy('2026-12-29T09:00:00Z'),
      deploy('2026-12-28T09:00:00Z'),
      deploy('2026-12-21T09:00:00Z'),
      run({ workflowName: 'Deploy', conclusion: 'failure', createdAt: '2026-12-29T10:00:00Z' }),
      run({ workflowName: 'CI', createdAt: '2026-12-29T11:00:00Z' }),
    ];
    expect(deploySparkline(runs, 3, NOW)).toEqual([0, 1, 2]);
  });

  it('ciRateSparkline keeps null for weeks with no decided runs', () => {
    const runs = [
      run({ createdAt: '2026-12-29T09:00:00Z' }),
      run({ conclusion: 'failure', createdAt: '2026-12-28T09:00:00Z' }),
    ];
    expect(ciRateSparkline(runs, 3, NOW)).toEqual([null, null, 50]);
  });

  it('weeklyCounts ignores nulls, invalid, and out-of-window dates', () => {
    const dates = [
      '2026-12-29T09:00:00Z', null, 'not-a-date',
      '2026-12-22T09:00:00Z', '2026-01-01T09:00:00Z',
    ];
    expect(weeklyCounts(dates, 2, NOW)).toEqual([1, 1]);
  });

  it('periodDelta computes delta, pct, and direction (no baseline = null pct)', () => {
    expect(periodDelta(15, 10)).toEqual({
      current: 15, previous: 10, delta: 5, pct: 50, direction: 'up',
    });
    expect(periodDelta(5, 10).direction).toBe('down');
    expect(periodDelta(5, 5)).toMatchObject({ delta: 0, pct: 0, direction: 'flat' });
    expect(periodDelta(5, 0).pct).toBeNull();
  });

  it('deploysDelta compares the last window with the one before it', () => {
    const runs = [
      deploy('2026-12-20T09:00:00Z'), deploy('2026-12-25T09:00:00Z'),
      deploy('2026-11-20T09:00:00Z'),
    ];
    const d = deploysDelta(runs, 30, NOW);
    expect(d.current).toBe(2);
    expect(d.previous).toBe(1);
    expect(d.delta).toBe(1);
  });

  it('ciRateDelta returns percentage points, null without a baseline', () => {
    const runs = [
      run({ createdAt: '2026-12-28T09:00:00Z' }),
      run({ createdAt: '2026-12-27T09:00:00Z' }),
      run({ conclusion: 'failure', createdAt: '2026-11-20T09:00:00Z' }),
      run({ createdAt: '2026-11-19T09:00:00Z' }),
    ];
    expect(ciRateDelta(runs, 30, NOW)).toEqual({ current: 100, previous: 50, deltaPp: 50 });
    expect(ciRateDelta(runs.slice(0, 2), 30, NOW)).toBeNull();
  });

  it('sparklineSegments scales points and breaks on nulls', () => {
    const segs = sparklineSegments([0, 10, null, 5, 5], 72, 24, 2);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toBe('2,22 19,2');
    expect(segs[1].split(' ')).toHaveLength(2);
    expect(sparklineSegments([null, 1, null])).toEqual([]);
    expect(sparklineSegments([])).toEqual([]);
    // Flat series must not divide by zero.
    expect(sparklineSegments([3, 3, 3])).toHaveLength(1);
  });
});
