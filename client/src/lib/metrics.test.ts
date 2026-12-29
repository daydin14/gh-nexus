import { describe, expect, it } from 'vitest';
import {
  activityHeatmap,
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
} from './metrics';
import type {
  Deployment, GhEvent, NotificationItem, PrItem, Repo, RepoTraffic,
  Snapshot, WorkflowRun,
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
