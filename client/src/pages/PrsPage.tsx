import { useEffect, useMemo } from 'react';
import UserShell, { fmtAgo } from '../components/UserShell';
import { EmptyState, KpiSkeletonRow, TableSkeleton } from '../components/placeholders';
import { aggregatePrStats, filterPrItems, privateRepoNames } from '../lib/metrics';
import { exportPrsCsv } from '../lib/storage';
import type { Snapshot } from '../lib/types';
import { useStore } from '../stores/store';

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat rounded-box bg-base-200 shadow-sm">
      <div className="stat-title">{label}</div>
      <div className="stat-value text-2xl sm:text-3xl">{value}</div>
      {sub && <div className="stat-desc">{sub}</div>}
    </div>
  );
}

function fmtHours(h: number | null): string {
  if (h === null) return '—';
  if (h < 1) return `${Math.round(h * 60)} min`;
  if (h < 48) return `${h} h`;
  return `${Math.round((h / 24) * 10) / 10} days`;
}

function PrBoard({ snap, username }: { snap: Snapshot; username: string }) {
  const { prBundle, prLoading, prError, loadPrsFor, settings, snapshot } = useStore();

  useEffect(() => {
    void loadPrsFor(username);
  }, [username, loadPrsFor]);

  const rawBundle =
    prBundle && prBundle.username.toLowerCase() === username.toLowerCase() ? prBundle : null;
  const bundle = rawBundle && !settings.showPrivate && snapshot
    ? { ...rawBundle, items: filterPrItems(rawBundle.items, privateRepoNames(snapshot)) }
    : rawBundle;
  const stats = useMemo(
    () => (bundle ? aggregatePrStats(bundle.items, username) : null),
    [bundle, username],
  );
  const ossItems = useMemo(
    () => bundle?.items.filter(
      (p) => p.repoFullName.split('/')[0].toLowerCase() !== username.toLowerCase(),
    ) ?? [],
    [bundle, username],
  );

  return (
    <>
      {prError && <div className="alert alert-warning mt-4"><span>{prError}</span></div>}
      {bundle?.warnings.map((w) => (
        <div key={w} className="alert alert-info mt-2 py-2 text-sm"><span>{w}</span></div>
      ))}

      {prLoading && !bundle ? (
        <>
          <KpiSkeletonRow count={4} />
          <TableSkeleton rows={6} label="Searching authored pull requests" />
          <p className="mt-3 text-center text-sm text-base-content/60">
            Searching authored pull requests…
          </p>
        </>
      ) : bundle && stats && bundle.totalCount === 0 ? (
        <EmptyState icon="🔀" title="No authored pull requests">
          <p>
            GitHub search found no pull requests authored by {username}.
            PR stats appear here once they open their first one.
          </p>
        </EmptyState>
      ) : !bundle || !stats ? (
        <p className="mt-8 text-base-content/70">
          Pull request stats could not be loaded. The search API allows{' '}
          {snap.authenticated ? '30' : '10'} requests/minute
          {snap.authenticated ? '' : ' without a token — adding one in Settings helps'}; try Refresh in a minute.
        </p>
      ) : (
        <>
          <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Kpi label="Authored PRs" value={String(bundle.totalCount)}
                 sub={bundle.totalCount > stats.total ? `stats from latest ${stats.total}` : undefined} />
            <Kpi label="Merged" value={String(stats.merged)} />
            <Kpi label="Open" value={String(stats.open)} />
            <Kpi label="Merge rate" value={stats.mergeRate === null ? '—' : `${stats.mergeRate}%`}
                 sub="of decided PRs" />
            <Kpi label="Median time to merge" value={fmtHours(stats.medianTimeToMergeHours)} />
            <Kpi label="OSS contributions" value={String(stats.oss)}
                 sub={`${stats.ossMerged} merged in others' repos`} />
          </section>

          <section className="mt-8">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold">Recent authored PRs</h2>
              <span className="text-xs text-base-content/50">
                synced {new Date(bundle.fetchedAt).toLocaleString()} · cached 1h (search limits)
              </span>
              <button className="btn btn-sm btn-ghost ml-auto" onClick={() => exportPrsCsv(bundle)}>
                Export PRs CSV
              </button>
              <button
                className="btn btn-sm btn-outline"
                onClick={() => void loadPrsFor(username, true)}
                disabled={prLoading}
              >
                {prLoading ? <span className="loading loading-spinner loading-xs" /> : 'Refresh'}
              </button>
            </div>
            <div className="mt-3 overflow-x-auto rounded-box bg-base-200 shadow-sm">
              <table className="table table-sm min-w-[640px]">
                <thead>
                  <tr><th>PR</th><th>Repo</th><th>State</th><th>Opened</th><th>Merged</th></tr>
                </thead>
                <tbody>
                  {bundle.items.slice(0, 50).map((p) => (
                    <tr key={p.id}>
                      <td className="max-w-[16rem] break-words sm:max-w-md">
                        <a href={p.htmlUrl} target="_blank" rel="noreferrer" className="link link-hover">
                          #{p.number} {p.title}
                        </a>
                      </td>
                      <td className="whitespace-nowrap">{p.repoFullName}</td>
                      <td>
                        <span className={`badge badge-sm ${
                          p.mergedAt ? 'badge-success' : p.state === 'open' ? 'badge-info' : 'badge-ghost'
                        }`}>
                          {p.mergedAt ? 'merged' : p.state}
                        </span>
                      </td>
                      <td className="whitespace-nowrap">{fmtAgo(p.createdAt)}</td>
                      <td className="whitespace-nowrap">{p.mergedAt ? fmtAgo(p.mergedAt) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {bundle.items.length > 50 && (
              <p className="mt-2 text-xs text-base-content/50">
                Showing 50 of {bundle.items.length} loaded PRs; export CSV for the full list.
              </p>
            )}
          </section>

          {ossItems.length > 0 && (
            <section className="card mt-6 bg-base-200 shadow-sm">
              <div className="card-body p-4">
                <h2 className="card-title text-base">🌍 Open-source contributions</h2>
                <ul className="space-y-1 text-sm">
                  {ossItems.slice(0, 10).map((p) => (
                    <li key={p.id}>
                      <a href={p.htmlUrl} target="_blank" rel="noreferrer" className="link link-hover font-medium">
                        {p.repoFullName}#{p.number}
                      </a>{' '}
                      — {p.title}{' '}
                      <span className={`badge badge-sm ${p.mergedAt ? 'badge-success' : p.state === 'open' ? 'badge-info' : 'badge-ghost'}`}>
                        {p.mergedAt ? 'merged' : p.state}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}

export default function PrsPage() {
  return <UserShell>{(snap, username) => <PrBoard snap={snap} username={username} />}</UserShell>;
}
