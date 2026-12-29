import { describe, expect, it } from 'vitest';
import {
  activityHeatmap,
  ciSuccessRate,
  deployFrequency,
  deploysInLastDays,
  healthScore,
  languageBreakdown,
  medianDurationSec,
  needsAttention,
  shippingStreak,
} from './metrics';
import type { GhEvent, Repo, Snapshot, WorkflowRun } from './types';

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
