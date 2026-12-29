import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { LanguageDonut } from '../components/charts';
import UserShell, { fmtAgo } from '../components/UserShell';
import { EmptyState, KpiSkeletonRow, TableSkeleton } from '../components/placeholders';
import { aggregateStarred } from '../lib/metrics';
import { exportStarredCsv } from '../lib/storage';
import type { Snapshot, StarredItem } from '../lib/types';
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

function StarredRow({ item }: { item: StarredItem }) {
  const { repo, starredAt } = item;
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-1 py-1.5">
      <a href={repo.htmlUrl} target="_blank" rel="noreferrer" className="link link-hover break-all font-medium">
        {repo.fullName}
      </a>
      {repo.language && <span className="badge badge-outline badge-sm">{repo.language}</span>}
      <span className="text-sm text-base-content/60">★ {repo.stars.toLocaleString()}</span>
      {repo.description && (
        <span className="w-full truncate text-sm text-base-content/60 sm:w-auto sm:flex-1">
          {repo.description}
        </span>
      )}
      {starredAt && (
        <span className="ml-auto shrink-0 text-xs text-base-content/50" title={new Date(starredAt).toLocaleString()}>
          starred {fmtAgo(starredAt)}
        </span>
      )}
    </li>
  );
}

function StarredBoard({ snap, username }: { snap: Snapshot; username: string }) {
  const { starred, starredLoading, starredError, loadStarredFor } = useStore();
  const [filter, setFilter] = useState('');

  useEffect(() => {
    void loadStarredFor(username);
  }, [username, loadStarredFor]);

  const bundle =
    starred && starred.username.toLowerCase() === username.toLowerCase() ? starred : null;
  const agg = useMemo(() => (bundle ? aggregateStarred(bundle.items) : null), [bundle]);
  const visible = useMemo(() => {
    if (!bundle) return [];
    const text = filter.trim().toLowerCase();
    const sorted = [...bundle.items].sort(
      (a, b) => Date.parse(b.starredAt ?? '1970') - Date.parse(a.starredAt ?? '1970'),
    );
    return text
      ? sorted.filter((i) =>
          `${i.repo.fullName} ${i.repo.description ?? ''} ${i.repo.language ?? ''} ${i.repo.topics.join(' ')}`
            .toLowerCase()
            .includes(text),
        )
      : sorted;
  }, [bundle, filter]);

  return (
    <>
      {starredError && <div className="alert alert-warning mt-4"><span>{starredError}</span></div>}
      {bundle?.warnings.map((w) => (
        <div key={w} className="alert alert-info mt-2 py-2 text-sm"><span>{w}</span></div>
      ))}

      {starredLoading && !bundle ? (
        <>
          <KpiSkeletonRow count={4} />
          <TableSkeleton rows={6} label="Loading starred repositories" />
        </>
      ) : bundle && bundle.items.length === 0 ? (
        <EmptyState icon="⭐" title="No starred repositories">
          <p>
            {username} has not starred any public repositories yet. Starred
            repos and their language/topic breakdown appear here once they do.
          </p>
        </EmptyState>
      ) : !bundle || !agg ? (
        <p className="mt-8 text-base-content/70">
          Starred repositories could not be loaded.
          {snap.authenticated ? '' : ' Without a token the limit is 60 requests/hour — adding one in Settings helps.'}{' '}
          <button className="btn btn-sm btn-outline" onClick={() => void loadStarredFor(username, true)}>
            Retry
          </button>
        </p>
      ) : (
        <>
          <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Starred repos" value={`${agg.total}${bundle.hasMore ? '+' : ''}`}
                 sub={bundle.hasMore ? 'most recent 300 loaded' : 'all loaded'} />
            <Kpi label="Languages" value={String(agg.languages.length)} sub="across starred repos" />
            <Kpi label="Top language" value={agg.languages[0]?.language ?? '—'}
                 sub={agg.languages[0] ? `${agg.languages[0].repos} starred repos` : undefined} />
            <Kpi label="Stars on starred" value={agg.totalStarsOnStarred.toLocaleString()}
                 sub="combined star count" />
          </section>

          <section className="mt-6 grid gap-3 lg:grid-cols-5">
            <div className="card bg-base-200 shadow-sm lg:col-span-2">
              <div className="card-body p-4">
                <h2 className="card-title text-base">Starred languages (by repo size)</h2>
                {agg.languages.length === 0 ? (
                  <p className="py-8 text-center text-sm text-base-content/60">
                    No language data on the starred repos.
                  </p>
                ) : (
                  <LanguageDonut data={agg.languages} />
                )}
              </div>
            </div>
            <div className="card bg-base-200 shadow-sm lg:col-span-3">
              <div className="card-body p-4">
                <h2 className="card-title text-base">Top topics</h2>
                {agg.topics.length === 0 ? (
                  <p className="py-8 text-center text-sm text-base-content/60">
                    None of the starred repos carry topics.
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-sm">
                    {agg.topics.map((t) => (
                      <li key={t.topic} className="flex items-center gap-2">
                        <span className="w-36 shrink-0 truncate font-medium">{t.topic}</span>
                        <progress
                          className="progress progress-primary flex-1"
                          value={t.count}
                          max={agg.topics[0].count}
                        />
                        <span className="w-8 shrink-0 text-right text-base-content/60">{t.count}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-xs text-base-content/50">
                  Topic counts across the {agg.total} loaded starred repos.
                </p>
              </div>
            </div>
          </section>

          <section className="mt-6 grid gap-3 lg:grid-cols-2">
            <div className="card bg-base-200 shadow-sm">
              <div className="card-body p-4">
                <h2 className="card-title text-base">Recently starred</h2>
                <ul className="divide-y divide-base-300">
                  {agg.recentlyStarred.map((item) => (
                    <StarredRow key={item.repo.id} item={item} />
                  ))}
                </ul>
              </div>
            </div>
            <div className="card bg-base-200 shadow-sm">
              <div className="card-body p-4">
                <h2 className="card-title text-base">Biggest repos starred</h2>
                <ul className="divide-y divide-base-300">
                  {agg.topByStars.map((item) => (
                    <StarredRow key={item.repo.id} item={item} />
                  ))}
                </ul>
              </div>
            </div>
          </section>

          <section className="mt-8">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold">All starred</h2>
              <span className="text-sm text-base-content/50">
                {visible.length} of {agg.total}
              </span>
              <input
                className="input input-bordered input-sm w-full min-w-36 flex-1 sm:ml-auto sm:w-52 sm:flex-none"
                placeholder="Filter starred…"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                aria-label="Filter starred repositories"
              />
              <button className="btn btn-sm btn-ghost" onClick={() => exportStarredCsv(bundle)}>
                Export CSV
              </button>
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => void loadStarredFor(username, true)}
                disabled={starredLoading}
              >
                {starredLoading ? <span className="loading loading-spinner loading-xs" /> : 'Refresh'}
              </button>
            </div>
            {visible.length === 0 ? (
              <EmptyState icon="🔍" title="No matches">
                <p>No starred repositories match “{filter}”.</p>
              </EmptyState>
            ) : (
              <div className="card mt-3 bg-base-200 shadow-sm">
                <div className="card-body p-4">
                  <ul className="divide-y divide-base-300">
                    {visible.map((item) => (
                      <StarredRow key={item.repo.id} item={item} />
                    ))}
                  </ul>
                </div>
              </div>
            )}
            <p className="mt-2 text-xs text-base-content/50">
              Starred-at dates come from GitHub's star media type. Own repos
              open in the dashboard from the{' '}
              <Link to={`/u/${username}`} className="link link-hover">overview</Link>.
            </p>
          </section>
        </>
      )}
    </>
  );
}

export default function StarredPage() {
  return <UserShell>{(snap, username) => <StarredBoard snap={snap} username={username} />}</UserShell>;
}
