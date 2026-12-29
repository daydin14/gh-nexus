import { useEffect, useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import UserShell from '../components/UserShell';
import { EmptyState } from '../components/placeholders';
import { filterPrItems, privateRepoNames, yearInReview } from '../lib/metrics';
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

function YearBoard({ snap, username, year }: { snap: Snapshot; username: string; year: number }) {
  const { prBundle, loadPrsFor, settings, snapshot } = useStore();

  useEffect(() => {
    void loadPrsFor(username);
  }, [username, loadPrsFor]);

  const prItems = useMemo(() => {
    if (!prBundle || prBundle.username.toLowerCase() !== username.toLowerCase()) return null;
    if (!settings.showPrivate && snapshot) {
      return filterPrItems(prBundle.items, privateRepoNames(snapshot));
    }
    return prBundle.items;
  }, [prBundle, username, settings.showPrivate, snapshot]);

  const stats = useMemo(() => yearInReview(snap, year, prItems), [snap, year, prItems]);
  const maxMonthly = Math.max(1, ...stats.monthly.map((m) => m.runs + m.events));
  const hasData = stats.runs > 0 || stats.reposCreated > 0 || (stats.prsOpened ?? 0) > 0;

  return (
    <>
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-bold">{username} in {year}</h2>
        <span className="ml-auto flex gap-1">
          {[year - 1, year, year + 1]
            .filter((y) => y <= new Date().getFullYear())
            .map((y) => (
              <Link
                key={y}
                to={`/u/${username}/year/${y}`}
                className={`btn btn-xs ${y === year ? 'btn-primary' : 'btn-outline'}`}
              >
                {y}
              </Link>
            ))}
        </span>
      </div>

      {!hasData ? (
        <EmptyState icon="📅" title={`No loaded activity for ${year}`}>
          <p>
            The loaded snapshot has no workflow runs, new repos, or PRs dated
            in {year}. Older years are limited by what the sync loads — see
            the data notes below.
          </p>
        </EmptyState>
      ) : (
        <>
          <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Kpi label="Deploys" value={String(stats.deploys)} sub="successful deploy runs" />
            <Kpi label="Workflow runs" value={String(stats.runs)}
                 sub={stats.ciSuccess === null ? undefined : `${stats.ciSuccess}% CI success`} />
            <Kpi label="Active days" value={String(stats.activeDays)}
                 sub={`longest streak ${stats.longestStreak}d`} />
            <Kpi label="Busiest month" value={stats.busiestMonth?.label ?? '—'}
                 sub={stats.busiestMonth ? `${stats.busiestMonth.activity} runs + events` : undefined} />
            <Kpi label="Repos created" value={String(stats.reposCreated)} />
            <Kpi label="PRs merged" value={stats.prsMerged === null ? '…' : String(stats.prsMerged)}
                 sub={stats.prsOpened === null ? 'loading PR data' : `${stats.prsOpened} opened`} />
          </section>

          {stats.topRepo && (
            <section className="card mt-6 bg-base-200 shadow-sm">
              <div className="card-body p-4">
                <h3 className="card-title text-base">Top repo of {year}</h3>
                <p className="text-sm">
                  <Link to={`/u/${username}/r/${stats.topRepo.repo}`} className="link link-hover font-semibold">
                    {stats.topRepo.repo}
                  </Link>{' '}
                  — {stats.topRepo.deploys} deploys across {stats.topRepo.runs} workflow runs.
                </p>
              </div>
            </section>
          )}

          <section className="mt-6 grid gap-3 lg:grid-cols-2">
            <div className="card bg-base-200 shadow-sm">
              <div className="card-body p-4">
                <h3 className="card-title text-base">Activity by month</h3>
                <div className="flex h-36 items-end gap-1" role="img"
                     aria-label={`Monthly activity in ${year}`}>
                  {stats.monthly.map((m) => (
                    <div key={m.month} className="flex flex-1 flex-col items-center gap-1">
                      <div
                        className="w-full rounded-t bg-primary"
                        style={{ height: `${Math.max(2, ((m.runs + m.events) / maxMonthly) * 110)}px` }}
                        title={`${m.label}: ${m.runs} runs, ${m.deploys} deploys, ${m.events} events`}
                      />
                      <span className="text-[10px] text-base-content/50">{m.label}</span>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-base-content/50">
                  Bars = workflow runs + public events loaded for each month.
                </p>
              </div>
            </div>

            <div className="card bg-base-200 shadow-sm">
              <div className="card-body p-4">
                <h3 className="card-title text-base">Language shift</h3>
                {stats.languageShift.length === 0 ? (
                  <p className="py-6 text-center text-sm text-base-content/60">
                    No language data for repos pushed in {year}.
                  </p>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {stats.languageShift.map((l) => (
                      <li key={l.language} className="flex items-center gap-2">
                        <span className="w-28 shrink-0 truncate font-medium">{l.language}</span>
                        <span className="h-3 rounded bg-base-300" style={{ width: `${Math.max(2, l.beforeShare)}%` }}
                              title={`Before ${year}: ${l.beforeShare}%`} />
                        <span className="h-3 rounded bg-primary" style={{ width: `${Math.max(2, l.yearShare)}%` }}
                              title={`${year}: ${l.yearShare}%`} />
                        <span className="text-base-content/60">
                          {l.beforeShare}% → {l.yearShare}%
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-xs text-base-content/50">
                  Share of repo size by primary language: grey = repos last
                  pushed before {year}, colored = repos pushed during {year}.
                  Approximate — based on current repo sizes.
                </p>
              </div>
            </div>
          </section>
        </>
      )}

      <footer className="mt-8 space-y-1 text-xs text-base-content/50">
        {stats.notes.map((n) => <p key={n}>{n}</p>)}
        <p>
          Share this page:{' '}
          <code className="break-all">
            {`${window.location.origin}/gh-nexus/u/${username}/year/${year}`}
          </code>
        </p>
      </footer>
    </>
  );
}

export default function YearPage() {
  const params = useParams();
  const yearParam = Number(params.year);
  const year = Number.isInteger(yearParam) && yearParam >= 2008 && yearParam <= 2100
    ? yearParam
    : new Date().getFullYear();
  return (
    <UserShell>
      {(snap, username) => <YearBoard snap={snap} username={username} year={year} />}
    </UserShell>
  );
}
