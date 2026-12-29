import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { DeployChart, Heatmap, LanguageDonut } from '../components/charts';
import {
  activityHeatmap, aggregateTraffic, applyPrivateVisibility, ciSuccessRate,
  deployFrequency, deploysInLastDays, filterDeployments, filterPrItems,
  filterRepos, filterTraffic, healthScore, languageBreakdown, latestRunByRepo,
  medianDurationSec, needsAttention, privateRepoNames, repoFilterOptions,
  shippingStreak, tokenOwnerMatches, totalStars,
  type RepoFilters, type RepoSortKey,
} from '../lib/metrics';
import { UserTabs } from '../components/UserShell';
import { BoardSkeleton, EmptyState } from '../components/placeholders';
import { exportAllJson, exportReposCsv, loadRepoFilters, saveRepoFilters } from '../lib/storage';
import PrivateToggle from '../components/PrivateToggle';
import { downloadShareCard } from '../lib/shareCard';
import type { Repo, WorkflowRun } from '../lib/types';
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

function CiDot({ run }: { run: WorkflowRun | undefined }) {
  if (!run) return <span className="badge badge-ghost badge-sm" title="No workflow runs loaded">no CI data</span>;
  const color =
    run.conclusion === 'success' ? 'badge-success'
    : run.conclusion === 'failure' ? 'badge-error'
    : 'badge-warning';
  return (
    <a href={run.htmlUrl} target="_blank" rel="noreferrer" className={`badge badge-sm ${color}`}
       title={`${run.workflowName} #${run.runNumber}: ${run.conclusion ?? run.status}`}>
      CI {run.conclusion ?? run.status}
    </a>
  );
}

function RepoCard({ repo, run, now, username }: { repo: Repo; run: WorkflowRun | undefined; now: Date; username: string }) {
  const score = healthScore(repo, run, now);
  const pagesUrl = repo.homepage || (repo.hasPages ? `https://${repo.fullName.split('/')[0]}.github.io/${repo.name}/` : null);
  return (
    <div className="card bg-base-200 shadow-sm">
      <div className="card-body gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <Link to={`/u/${username}/r/${repo.name}`} className="link link-hover font-semibold break-all">
            {repo.name}
          </Link>
          <span className={`badge badge-sm ${score >= 75 ? 'badge-success' : score >= 50 ? 'badge-warning' : 'badge-error'}`}
                title="Health score — formula at the bottom of this page">
            {score}
          </span>
        </div>
        {repo.description && <p className="text-sm text-base-content/70 line-clamp-2">{repo.description}</p>}
        <div className="flex flex-wrap items-center gap-2 text-xs text-base-content/60">
          {repo.language && <span className="badge badge-outline badge-sm">{repo.language}</span>}
          <span>★ {repo.stars}</span>
          <span>⑂ {repo.forks}</span>
          <span>{repo.openIssues} open</span>
          <span>pushed {new Date(repo.pushedAt).toLocaleDateString()}</span>
          {repo.private && <span className="badge badge-neutral badge-sm">private</span>}
          {repo.archived && <span className="badge badge-ghost badge-sm">archived</span>}
          {repo.fork && <span className="badge badge-ghost badge-sm">fork</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CiDot run={run} />
          <Link to={`/u/${username}/r/${repo.name}`} className="btn btn-xs btn-ghost">Details</Link>
          {pagesUrl && (
            <a href={pagesUrl} target="_blank" rel="noreferrer" className="btn btn-xs btn-outline">
              Live site ↗
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const params = useParams();
  const [search] = useSearchParams();
  const username = params.username ?? search.get('user') ?? '';
  const {
    snapshot, loading, error, staleBanner, loadUser, deployments, prBundle,
    traffic, trafficLoading, trafficError, loadTrafficFor,
    notifications, loadNotifications, billing, settings,
  } = useStore();
  const showPrivate = settings.showPrivate;
  const [filters, setFilters] = useState<RepoFilters | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const now = useMemo(() => new Date(), [snapshot?.fetchedAt]);

  useEffect(() => {
    if (username) void loadUser(username);
  }, [username, loadUser]);

  const isTokenOwner = Boolean(
    snapshot && tokenOwnerMatches(snapshot.tokenOwner, username),
  );
  useEffect(() => {
    // Traffic/notifications are token-owner data: public view hides them.
    if (isTokenOwner && showPrivate) {
      void loadTrafficFor(username);
      void loadNotifications();
    }
  }, [isTokenOwner, showPrivate, username, loadTrafficFor, loadNotifications]);

  useEffect(() => {
    if (username) setFilters(loadRepoFilters(username));
  }, [username]);
  const updateFilters = (patch: Partial<RepoFilters>) => {
    setFilters((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      saveRepoFilters(username, next);
      return next;
    });
  };

  const rawSnap = snapshot && snapshot.username.toLowerCase() === username.toLowerCase() ? snapshot : null;
  const snap = rawSnap ? applyPrivateVisibility(rawSnap, showPrivate) : null;
  const hasPrivate = Boolean(rawSnap?.repos.some((r) => r.private));
  const privNames = rawSnap ? privateRepoNames(rawSnap) : new Set<string>();

  const derived = useMemo(() => {
    if (!snap || !filters) return null;
    const latest = latestRunByRepo(snap.runs);
    const repos = filterRepos(snap.repos, filters, latest, now);
    return {
      latest,
      repos,
      ci: ciSuccessRate(snap.runs),
      deploys30: deploysInLastDays(snap.runs, 30, now),
      streak: shippingStreak(snap.events, snap.runs, now),
      medianRun: medianDurationSec(snap.runs),
      attention: needsAttention(snap, now),
      freq: deployFrequency(snap.runs, 12, now),
      langs: languageBreakdown(snap.repos),
      heat: activityHeatmap(snap.events, 26, now),
    };
  }, [snap, filters, now]);

  if (!username) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 text-center">
        <p>No username given.</p>
        <Link to="/" className="btn btn-primary mt-4">Look someone up</Link>
      </main>
    );
  }

  if (error && !snap) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16">
        <div className="alert alert-error"><span>{error}</span></div>
        <Link to="/" className="btn btn-primary mt-4">Try another username</Link>
      </main>
    );
  }

  if (!snap || !derived) {
    return <BoardSkeleton label={`Syncing ${username} from GitHub`} />;
  }

  const { profile, quota } = snap;

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6">
      {staleBanner && <div className="alert alert-warning mb-4"><span>{staleBanner}</span></div>}
      {snap.warnings.map((w) => (
        <div key={w} className="alert alert-info mb-2 py-2 text-sm"><span>{w}</span></div>
      ))}

      <header className="flex flex-wrap items-center gap-4">
        <img src={profile.avatarUrl} alt="" className="h-16 w-16 rounded-full" />
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-2xl font-bold">
            {profile.name ?? profile.login}{' '}
            <a href={profile.htmlUrl} target="_blank" rel="noreferrer" className="link link-hover text-base font-normal text-base-content/60">
              @{profile.login}
            </a>
          </h1>
          {profile.bio && <p className="text-sm text-base-content/70">{profile.bio}</p>}
          <p className="text-xs text-base-content/50">
            On GitHub since {new Date(profile.createdAt).getFullYear()} · synced {new Date(snap.fetchedAt).toLocaleString()}
            {snap.authenticated ? ' · token mode' : ' · public data'}
            {quota && ` · API quota ${quota.remaining}/${quota.limit} left`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PrivateToggle hasPrivate={hasPrivate} />
          <button className="btn btn-sm btn-outline" onClick={() => void loadUser(username, true)} disabled={loading}>
            {loading ? <span className="loading loading-spinner loading-xs" /> : 'Refresh'}
          </button>
          <button
            className="btn btn-sm btn-outline"
            onClick={() => {
              setShareError(null);
              downloadShareCard(snap, hasPrivate && !showPrivate)
                .catch((e: Error) => setShareError(e.message));
            }}
          >
            Share card PNG
          </button>
          <Link to={`/compare/${profile.login}/`} className="btn btn-sm btn-ghost">Compare…</Link>
          <button className="btn btn-sm btn-ghost" onClick={() => exportAllJson(snap, {
            deployments: deployments && !showPrivate
              ? { ...deployments, deployments: filterDeployments(deployments.deployments, privNames) }
              : deployments,
            prs: prBundle && !showPrivate
              ? { ...prBundle, items: filterPrItems(prBundle.items, privNames) }
              : prBundle,
            traffic: traffic && !showPrivate
              ? { ...traffic, repos: filterTraffic(traffic.repos, privNames) }
              : traffic,
            notifications: showPrivate ? notifications : null,
            billing: showPrivate ? billing : null,
          })}>Export JSON</button>
          <button className="btn btn-sm btn-ghost" onClick={() => exportReposCsv(snap)}>Export CSV</button>
        </div>
      </header>
      {shareError && <div className="alert alert-error mt-4"><span>{shareError}</span></div>}
      <UserTabs username={profile.login} />

      <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Repositories" value={String(snap.repos.length)}
             sub={snap.includesPrivate
               ? `${profile.publicRepos} public · ${snap.repos.filter((r) => r.private).length} private (this browser only)`
               : hasPrivate && !showPrivate
                 ? 'public view — private repos hidden'
                 : `${profile.publicRepos} public`} />
        <Kpi label="Total stars" value={String(totalStars(snap.repos))} />
        <Kpi label="Deploys / 30d" value={String(derived.deploys30)} sub="successful deploy runs" />
        <Kpi label="CI success" value={derived.ci === null ? '—' : `${derived.ci}%`}
             sub={derived.medianRun ? `median run ${Math.round(derived.medianRun / 60 * 10) / 10} min` : undefined} />
        <Kpi label="Shipping streak" value={`${derived.streak}d`} sub="consecutive active days" />
        <Kpi label="Followers" value={String(profile.followers)} sub={`following ${profile.following}`} />
      </section>

      {isTokenOwner && showPrivate && (
        <section className="mt-6 grid gap-3 lg:grid-cols-2">
          <div className="card bg-base-200 shadow-sm">
            <div className="card-body p-4">
              <h2 className="card-title text-base">Traffic — last 14 days</h2>
              {trafficError && <p className="text-sm text-warning">{trafficError}</p>}
              {!traffic ? (
                <p className="py-6 text-center text-sm text-base-content/60">
                  {trafficLoading ? 'Loading traffic from GitHub…' : 'Traffic loads with your token.'}
                </p>
              ) : (
                <>
                  <p className="text-sm">
                    <strong>{aggregateTraffic(traffic.repos).totalViews}</strong> views
                    ({aggregateTraffic(traffic.repos).totalViewUniques} unique) ·{' '}
                    <strong>{aggregateTraffic(traffic.repos).totalClones}</strong> clones
                    ({aggregateTraffic(traffic.repos).totalCloneUniques} unique)
                    across {aggregateTraffic(traffic.repos).reposWithTraffic} repos
                  </p>
                  <ul className="mt-2 space-y-1 text-sm">
                    {aggregateTraffic(traffic.repos).topByViews.map((t) => (
                      <li key={t.repo} className="flex justify-between gap-2">
                        <Link to={`/u/${profile.login}/r/${t.repo}`} className="link link-hover font-medium">{t.repo}</Link>
                        <span className="text-base-content/60">{t.views} views · {t.uniques} unique</span>
                      </li>
                    ))}
                  </ul>
                  {traffic.warnings.map((w) => (
                    <p key={w} className="mt-1 text-xs text-base-content/50">{w}</p>
                  ))}
                </>
              )}
              <p className="text-xs text-base-content/50">
                GitHub only reports the last 14 days of traffic, and only to
                accounts with push access. Open a repo for its daily chart,
                referrers, and popular paths.
              </p>
            </div>
          </div>
          <div className="card bg-base-200 shadow-sm">
            <div className="card-body p-4">
              <h2 className="card-title text-base">
                Notifications{' '}
                {notifications && notifications.unread > 0 && (
                  <span className="badge badge-primary badge-sm">{notifications.unread} unread</span>
                )}
              </h2>
              {!notifications ? (
                <p className="py-6 text-center text-sm text-base-content/60">Loading notifications…</p>
              ) : notifications.items.length === 0 ? (
                <p className="py-6 text-center text-sm text-base-content/60">No recent notifications. Inbox zero. 🎉</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {notifications.items.slice(0, 5).map((n) => (
                    <li key={n.id} className="flex items-baseline gap-2">
                      {n.unread && <span className="badge badge-primary badge-xs shrink-0">new</span>}
                      <span className="min-w-0 truncate">
                        <span className="font-medium">{n.repoFullName}</span> — {n.title}
                      </span>
                      <span className="ml-auto shrink-0 text-xs text-base-content/50">{n.reason}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-base-content/50">
                Read-only summary for the token owner; gh-nexus never marks
                notifications as read.
              </p>
            </div>
          </div>
        </section>
      )}

      {derived.attention.length > 0 && (
        <section className="card mt-6 bg-base-200 shadow-sm">
          <div className="card-body p-4">
            <h2 className="card-title text-base">⚠ Needs attention</h2>
            <ul className="space-y-1 text-sm">
              {derived.attention.map((item) => (
                <li key={`${item.kind}-${item.repo}`}>
                  <a href={item.url} target="_blank" rel="noreferrer" className="link link-hover font-medium">{item.repo}</a>
                  {' — '}{item.detail}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <section className="mt-6 grid gap-3 lg:grid-cols-5">
        <div className="card bg-base-200 shadow-sm lg:col-span-3">
          <div className="card-body p-4">
            <h2 className="card-title text-base">Deploy frequency — last 12 weeks</h2>
            {snap.runs.length === 0 ? (
              <p className="py-8 text-center text-sm text-base-content/60">
                No workflow runs loaded — these repos may not use GitHub Actions,
                so there is no deploy history to chart yet.
              </p>
            ) : (
              <DeployChart data={derived.freq} />
            )}
            <p className="text-xs text-base-content/50">
              Deploys = successful workflow runs with “deploy” or “pages” in the name,
              from the {snap.runRepos.length} repos whose runs were loaded.
            </p>
          </div>
        </div>
        <div className="card bg-base-200 shadow-sm lg:col-span-2">
          <div className="card-body p-4">
            <h2 className="card-title text-base">Languages (by repo size)</h2>
            {derived.langs.length === 0 ? (
              <p className="py-8 text-center text-sm text-base-content/60">
                No language data — no repositories with a detected language yet.
              </p>
            ) : (
              <LanguageDonut data={derived.langs} />
            )}
          </div>
        </div>
      </section>

      <section className="card mt-6 bg-base-200 shadow-sm">
        <div className="card-body p-4">
          <h2 className="card-title text-base">Public activity — last 26 weeks</h2>
          {snap.events.length === 0 ? (
            <p className="py-6 text-center text-sm text-base-content/60">
              No recent public activity in GitHub's events feed for this user.
            </p>
          ) : (
            <Heatmap cells={derived.heat} />
          )}
          <p className="text-xs text-base-content/50">
            From GitHub's public events feed (most recent ~100 events; older activity may not appear).
          </p>
        </div>
      </section>

      <section className="mt-8">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-bold">Repositories</h2>
          <span className="text-sm text-base-content/50">
            {derived.repos.length} of {snap.repos.length}
          </span>
          {filters && (
            <>
              <input
                className="input input-bordered input-sm w-full min-w-36 flex-1 sm:ml-auto sm:w-44 sm:flex-none"
                placeholder="Filter by name or description…"
                value={filters.text}
                onChange={(e) => updateFilters({ text: e.target.value })}
                aria-label="Filter repositories"
              />
              <select className="select select-bordered select-sm" value={filters.language}
                      onChange={(e) => updateFilters({ language: e.target.value })} aria-label="Filter by language">
                <option value="">All languages</option>
                {repoFilterOptions(snap.repos).languages.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
              <select className="select select-bordered select-sm" value={filters.topic}
                      onChange={(e) => updateFilters({ topic: e.target.value })} aria-label="Filter by topic">
                <option value="">All topics</option>
                {repoFilterOptions(snap.repos).topics.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
              <select className="select select-bordered select-sm" value={filters.visibility}
                      onChange={(e) => updateFilters({ visibility: e.target.value as RepoFilters['visibility'] })}
                      aria-label="Filter by visibility">
                <option value="all">Public + private</option>
                <option value="public">Public only</option>
                <option value="private">Private only</option>
              </select>
              <select className="select select-bordered select-sm" value={filters.archived}
                      onChange={(e) => updateFilters({ archived: e.target.value as RepoFilters['archived'] })}
                      aria-label="Filter by archived status">
                <option value="all">Active + archived</option>
                <option value="active">Active only</option>
                <option value="archived">Archived only</option>
              </select>
              <select className="select select-bordered select-sm" value={filters.sort}
                      onChange={(e) => updateFilters({ sort: e.target.value as RepoSortKey })} aria-label="Sort repositories">
                <option value="pushed">Recently pushed</option>
                <option value="stars">Most stars</option>
                <option value="health">Health score</option>
                <option value="size">Largest</option>
                <option value="name">Name</option>
              </select>
            </>
          )}
        </div>
        <p className="mt-1 text-xs text-base-content/50">
          Filters are remembered per user in this browser.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {derived.repos.map((repo) => (
            <RepoCard key={repo.id} repo={repo} run={derived.latest.get(repo.name)} now={now} username={profile.login} />
          ))}
        </div>
        {snap.repos.length === 0 ? (
          <EmptyState icon="🗂️" title="No public repositories">
            <p>
              {profile.login} has no public repositories to show.
              {snap.authenticated
                ? ' Private repos appear only if the saved token can access them.'
                : ' Adding a read-only token in Settings can reveal private repos you own.'}
            </p>
          </EmptyState>
        ) : derived.repos.length === 0 ? (
          <EmptyState icon="🔍" title="No matches">
            <p>No repositories match the current filters. Try clearing one.</p>
          </EmptyState>
        ) : null}
      </section>

      <footer className="mt-10 text-xs leading-relaxed text-base-content/50">
        <p>
          <strong>Health score formula (0–100):</strong> recent push up to 30 (decays to 0 at 180 days) ·
          latest CI run 25 if green, 0 if failed, 12 if no runs loaded · description 15 · license 10 ·
          homepage/Pages site 10 · open issues up to 10 (0 at 20+ open).
        </p>
        <p className="mt-1">
          Data: GitHub REST API, cached in your browser. Share this dashboard:{' '}
          <code className="break-all">{`${window.location.origin}/gh-nexus/u/${profile.login}`}</code>
          {snap.includesPrivate &&
            ' Private repos shown here exist only in this browser — anyone opening the shared link sees public data only.'}
        </p>
      </footer>
    </main>
  );
}
