import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import AlertsToggle from '../components/AlertsToggle';
import { EmptyState } from '../components/placeholders';
import { fmtAgo } from '../components/UserShell';
import {
  addToWatchlist, applyPrivateVisibility, sortWatchlistRows,
  WATCHLIST_CAP, watchlistRow, watchlistSummary,
} from '../lib/metrics';
import { useStore } from '../stores/store';

export default function WatchlistPage() {
  const {
    watchlist, watchSnapshots, watchLoading, watchErrors, settings,
    loadWatchlist, refreshWatchlist, refreshWatched, toggleWatch,
  } = useStore();
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    void loadWatchlist();
  }, [loadWatchlist, watchlist.length]);

  const now = new Date();
  const rows = useMemo(
    () =>
      sortWatchlistRows(
        watchlist
          .map((u) => watchSnapshots[u.toLowerCase()])
          .filter(Boolean)
          .map((snap) =>
            watchlistRow(applyPrivateVisibility(snap, settings.showPrivate), now),
          ),
      ),
    // Recompute when snapshots or visibility change; `now` is render-time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [watchlist, watchSnapshots, settings.showPrivate],
  );
  const summary = watchlistSummary(rows);
  const anyLoading = Object.values(watchLoading).some(Boolean);
  const quota = rows.length
    ? watchlist
        .map((u) => watchSnapshots[u.toLowerCase()]?.quota)
        .filter(Boolean)
        .sort((a, b) => (a!.remaining - b!.remaining))[0]
    : null;

  const add = () => {
    const result = addToWatchlist(watchlist, draft);
    if (result.status === 'added') {
      toggleWatch(draft);
      setDraft('');
      setNote(null);
    } else if (result.status === 'already') {
      setNote(`@${draft.trim().replace(/^@/, '')} is already on the watchlist.`);
    } else if (result.status === 'full') {
      setNote(`Watchlist is full (${WATCHLIST_CAP} accounts max) — remove someone first.`);
    }
  };

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6">
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">Watchlist</h1>
          <p className="mt-1 text-sm text-base-content/60">
            Pinned accounts at a glance — latest deploys, failing workflows, CI
            health. Cards read from cached snapshots; refresh spends API quota
            (~15 calls per account without a token, so a token is recommended
            for a full list).
          </p>
        </div>
        <button
          className="btn btn-sm btn-outline"
          disabled={refreshing || anyLoading || watchlist.length === 0}
          onClick={async () => {
            setRefreshing(true);
            await refreshWatchlist(false);
            setRefreshing(false);
          }}
        >
          {refreshing || anyLoading
            ? <span className="loading loading-spinner loading-xs" />
            : 'Refresh stale'}
        </button>
        <button
          className="btn btn-sm btn-ghost"
          disabled={refreshing || anyLoading || watchlist.length === 0}
          title="Force-refresh every account, fresh or not — spends quota"
          onClick={async () => {
            setRefreshing(true);
            await refreshWatchlist(true);
            setRefreshing(false);
          }}
        >
          Refresh all
        </button>
      </header>

      <form
        className="mt-4 flex max-w-md gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          className="input input-bordered input-sm flex-1"
          placeholder="Add a GitHub username"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
          aria-label="Username to watch"
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={!draft.trim()}>
          ☆ Watch
        </button>
      </form>
      <p className="mt-1 text-xs text-base-content/50">
        {watchlist.length}/{WATCHLIST_CAP} pinned
        {quota && ` · API quota ${quota.remaining.toLocaleString()}/${quota.limit.toLocaleString()} left`}
        {!settings.token && ' · no token saved (60 requests/hour)'}
      </p>
      {note && <p className="mt-1 text-sm text-warning">{note}</p>}

      <section className="card mt-4 bg-base-200 shadow-sm">
        <div className="card-body gap-2 p-4">
          <h2 className="card-title text-base">Workflow failure alerts</h2>
          <AlertsToggle />
        </div>
      </section>

      {watchlist.length === 0 ? (
        <EmptyState icon="📌" title="Nothing pinned yet">
          Add a username above, or use the ☆ Watch button on any dashboard or
          recent lookup. Pinned accounts show their latest deploys and failing
          workflows here, and can alert you in-tab when a workflow breaks.
        </EmptyState>
      ) : (
        <>
          <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ['Accounts', String(summary.accounts),
                summary.staleAccounts ? `${summary.staleAccounts} stale` : 'all fresh'],
              ['Failing workflows', String(summary.failingWorkflows),
                summary.accountsFailing
                  ? `across ${summary.accountsFailing} account${summary.accountsFailing === 1 ? '' : 's'}`
                  : 'everything green'],
              ['Deploys / 30d', String(summary.deploys30), 'successful, all pinned'],
              ['Visibility', settings.showPrivate ? 'Owner view' : 'Public view',
                settings.showPrivate
                  ? 'own private data included'
                  : 'private repos excluded'],
            ].map(([label, value, sub]) => (
              <div key={label} className="rounded-box bg-base-200 p-4 shadow-sm">
                <p className="text-xs uppercase tracking-wide text-base-content/50">{label}</p>
                <p className="mt-1 text-2xl font-bold">{value}</p>
                <p className="text-xs text-base-content/50">{sub}</p>
              </div>
            ))}
          </section>

          <section className="mt-4 grid gap-3 md:grid-cols-2">
            {watchlist.map((username) => {
              const key = username.toLowerCase();
              const row = rows.find((r) => r.username.toLowerCase() === key);
              const loading = watchLoading[key];
              const error = watchErrors[key];
              return (
                <article key={key} className="card bg-base-200 shadow-sm">
                  <div className="card-body gap-2 p-4">
                    <header className="flex items-center gap-3">
                      {row
                        ? <img src={row.avatarUrl} alt="" className="h-10 w-10 rounded-full" />
                        : <div className="skeleton h-10 w-10 rounded-full" aria-hidden="true" />}
                      <div className="min-w-0 flex-1">
                        <h2 className="truncate font-bold">
                          <Link to={`/u/${username}`} className="link link-hover">
                            {row?.name ?? username}
                          </Link>{' '}
                          <span className="text-sm font-normal text-base-content/60">
                            @{username}
                          </span>
                        </h2>
                        <p className="flex flex-wrap items-center gap-1 text-xs text-base-content/50">
                          {row ? (
                            <>
                              <span>
                                synced {new Date(row.fetchedAt).toLocaleString()}
                              </span>
                              {row.stale
                                ? <span className="badge badge-warning badge-xs">stale</span>
                                : <span className="badge badge-success badge-xs">fresh</span>}
                              {row.includesPrivate && settings.showPrivate && (
                                <span className="badge badge-outline badge-xs">incl. private</span>
                              )}
                            </>
                          ) : loading ? 'syncing…' : 'no data yet'}
                        </p>
                      </div>
                      <button
                        className="btn btn-ghost btn-xs"
                        title={`Refresh @${username}`}
                        disabled={loading}
                        onClick={() => void refreshWatched(username)}
                      >
                        {loading
                          ? <span className="loading loading-spinner loading-xs" />
                          : '↻'}
                      </button>
                      <button
                        className="btn btn-ghost btn-xs"
                        title={`Remove @${username} from the watchlist`}
                        onClick={() => toggleWatch(username)}
                      >
                        ✕
                      </button>
                    </header>

                    {error && <p className="text-sm text-warning">{error}</p>}

                    {row && (
                      <>
                        <dl className="grid grid-cols-4 gap-2 text-center text-sm">
                          <div>
                            <dt className="text-xs text-base-content/50">CI success</dt>
                            <dd className="font-bold">
                              {row.ciSuccess === null ? '—' : `${row.ciSuccess}%`}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-base-content/50">Deploys/30d</dt>
                            <dd className="font-bold">{row.deploys30}</dd>
                          </div>
                          <div>
                            <dt className="text-xs text-base-content/50">Repos</dt>
                            <dd className="font-bold">{row.repos}</dd>
                          </div>
                          <div>
                            <dt className="text-xs text-base-content/50">Last activity</dt>
                            <dd className="font-bold">{fmtAgo(row.lastActivityAt)}</dd>
                          </div>
                        </dl>

                        {row.failing.length > 0 ? (
                          <div className="rounded-box bg-error/10 p-2 text-sm">
                            <p className="font-semibold text-error">
                              ❌ {row.failing.length} failing workflow
                              {row.failing.length === 1 ? '' : 's'}
                            </p>
                            <ul className="mt-1 space-y-0.5">
                              {row.failing.slice(0, 4).map((f) => (
                                <li key={`${f.repo}-${f.workflowName}`} className="truncate">
                                  {f.latestRunUrl ? (
                                    <a
                                      href={f.latestRunUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="link link-hover"
                                    >
                                      {f.repo} · {f.workflowName}
                                    </a>
                                  ) : (
                                    `${f.repo} · ${f.workflowName}`
                                  )}
                                  <span className="text-xs text-base-content/50">
                                    {' '}· {fmtAgo(f.latestRunAt)}
                                  </span>
                                </li>
                              ))}
                              {row.failing.length > 4 && (
                                <li className="text-xs text-base-content/50">
                                  +{row.failing.length - 4} more on the Actions board
                                </li>
                              )}
                            </ul>
                          </div>
                        ) : (
                          <p className="text-sm text-success">✅ No failing workflows</p>
                        )}

                        <div className="text-sm">
                          <p className="text-xs font-semibold uppercase tracking-wide text-base-content/50">
                            Latest deploys
                          </p>
                          {row.latestDeploys.length ? (
                            <ul className="mt-1 space-y-0.5">
                              {row.latestDeploys.map((d) => (
                                <li key={d.id} className="truncate">
                                  <a
                                    href={d.htmlUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="link link-hover"
                                  >
                                    {d.repo} · {d.workflowName}
                                  </a>
                                  <span className="text-xs text-base-content/50">
                                    {' '}· {fmtAgo(d.createdAt)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="mt-1 text-base-content/60">
                              No successful deploy runs in the loaded window.
                            </p>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
          <p className="mt-4 text-xs text-base-content/50">
            Failing accounts sort first. Private data only ever appears on the
            token owner's own card and only while the private toggle is on;
            every other account is public data.
          </p>
        </>
      )}
    </main>
  );
}
