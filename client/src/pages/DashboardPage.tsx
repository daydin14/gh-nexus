import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ContributionHeatmap, DeployChart, Heatmap, LanguageDonut } from '../components/charts';
import {
  activityHeatmap, aggregateDownloads, aggregateTraffic, applyPrivateVisibility,
  ciRateDelta, ciRateSparkline, ciSuccessRate, deployFrequency, deploySparkline,
  deploysDelta, deploysInLastDays, filterDeployments,
  filterGists, filterPrItems, filterRepoRows, filterRepos, filterTraffic,
  gistLanguage, healthScore, languageBreakdown, latestRunByRepo,
  medianDurationSec, needsAttention, privateRepoNames, repoFilterOptions,
  rollupAlerts, shapeContributionCalendar, shippingStreak, tokenOwnerMatches,
  totalStars, type RepoFilters, type RepoSortKey,
} from '../lib/metrics';
import { UserTabs, fmtAgo } from '../components/UserShell';
import { BoardSkeleton, EmptyState } from '../components/placeholders';
import {
  exportAlertsCsv, exportAllJson, exportReposCsv, loadRepoFilters, saveRepoFilters,
} from '../lib/storage';
import PrivateToggle from '../components/PrivateToggle';
import { CiChip, HealthRing, KpiTile, StatusChip } from '../components/ui';
import { downloadShareCard } from '../lib/shareCard';
import type { Repo, WorkflowRun } from '../lib/types';
import { useStore } from '../stores/store';


function RepoCard({ repo, run, now, username }: { repo: Repo; run: WorkflowRun | undefined; now: Date; username: string }) {
  const score = healthScore(repo, run, now);
  const pagesUrl = repo.homepage || (repo.hasPages ? `https://${repo.fullName.split('/')[0]}.github.io/${repo.name}/` : null);
  return (
    <div className="card nx-repo-card bg-base-200 shadow-sm">
      <div className="card-body gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <Link to={`/u/${username}/r/${repo.name}`} className="link link-hover font-semibold break-all">
            {repo.name}
          </Link>
          <HealthRing score={score} />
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
          <CiChip run={run} />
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
    gists, gistsLoading, gistsError, loadGistsFor,
    starred, people,
    calendar, calendarLoading, calendarError, loadCalendarFor,
    alerts, alertsLoading, alertsError, loadAlertsFor,
    releases, releasesLoading, releasesError, loadReleasesFor,
  } = useStore();
  const showPrivate = settings.showPrivate;
  const [filters, setFilters] = useState<RepoFilters | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [calendarYear, setCalendarYear] = useState(() => new Date().getFullYear());
  const now = useMemo(() => new Date(), [snapshot?.fetchedAt]);

  useEffect(() => {
    if (username) void loadUser(username);
  }, [username, loadUser]);

  const isTokenOwner = Boolean(
    snapshot && tokenOwnerMatches(snapshot.tokenOwner, username),
  );
  useEffect(() => {
    // Traffic/notifications/alerts are token-owner data: public view hides them.
    if (isTokenOwner && showPrivate) {
      void loadTrafficFor(username);
      void loadNotifications();
      void loadAlertsFor(username);
    }
  }, [isTokenOwner, showPrivate, username, loadTrafficFor, loadNotifications, loadAlertsFor]);

  useEffect(() => {
    if (username && snapshot) void loadGistsFor(username);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username, Boolean(snapshot), showPrivate, loadGistsFor]);

  const hasToken = Boolean(settings.token);
  useEffect(() => {
    // Contribution calendar is GraphQL (token only) and can include private
    // contribution counts, so public view hides it.
    if (username && hasToken && showPrivate) void loadCalendarFor(username, calendarYear);
  }, [username, hasToken, showPrivate, calendarYear, loadCalendarFor]);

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
  const forUser = <T extends { username: string }>(bundle: T | null): T | null =>
    bundle && bundle.username.toLowerCase() === username.toLowerCase() ? bundle : null;
  const gistsBundle = forUser(gists);
  const alertsBundle = showPrivate ? forUser(alerts) : null;
  const releasesBundleRaw = forUser(releases);
  const releasesBundle = releasesBundleRaw && !showPrivate
    ? { ...releasesBundleRaw, repos: filterRepoRows(releasesBundleRaw.repos, privNames) }
    : releasesBundleRaw;
  const calendarData =
    showPrivate && calendar &&
    calendar.username.toLowerCase() === username.toLowerCase() &&
    calendar.year === calendarYear
      ? calendar
      : null;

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
      attention: needsAttention(snap, now, alertsBundle?.repos ?? []),
      freq: deployFrequency(snap.runs, 12, now),
      langs: languageBreakdown(snap.repos),
      heat: activityHeatmap(snap.events, 26, now),
    };
  }, [snap, filters, now, alertsBundle]);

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
            gists: gistsBundle
              ? { ...gistsBundle, gists: filterGists(gistsBundle.gists, showPrivate) }
              : null,
            starred: forUser(starred),
            people: forUser(people),
            calendar: calendarData,
            alerts: alertsBundle,
            releases: releasesBundle,
          })}>Export JSON</button>
          <button className="btn btn-sm btn-ghost" onClick={() => exportReposCsv(snap)}>Export CSV</button>
        </div>
      </header>
      {shareError && <div className="alert alert-error mt-4"><span>{shareError}</span></div>}
      {/* Sticky: tabs + private toggle + refresh pinned under the navbar. */}
      <div className="nx-board-bar mt-4 flex items-center gap-2">
        <UserTabs username={profile.login} />
        <span className="flex shrink-0 items-center gap-2 py-1">
          <PrivateToggle hasPrivate={hasPrivate} />
          <button className="btn btn-sm btn-outline" onClick={() => void loadUser(username, true)} disabled={loading}>
            {loading ? <span className="loading loading-spinner loading-xs" /> : 'Refresh'}
          </button>
        </span>
      </div>

      <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiTile icon="📦" label="Repositories" value={String(snap.repos.length)}
             sub={snap.includesPrivate
               ? `${profile.publicRepos} public · ${snap.repos.filter((r) => r.private).length} private · this browser`
               : hasPrivate && !showPrivate
                 ? 'public view — private hidden'
                 : `${profile.publicRepos} public`} />
        <KpiTile icon="⭐" label="Total stars" value={String(totalStars(snap.repos))} />
        <KpiTile icon="🚀" label="Deploys / 30d" value={String(derived.deploys30)}
             sub="successful deploy runs"
             spark={deploySparkline(snap.runs, 12, now)} sparkLabel="Deploys per week, last 12 weeks"
             delta={(() => {
               const d = deploysDelta(snap.runs, 30, now);
               return {
                 text: `${d.delta >= 0 ? '+' : ''}${d.delta}`,
                 direction: d.direction,
                 title: `vs previous 30 days (${d.previous} deploys)`,
               };
             })()} />
        <KpiTile icon="✅" label="CI success" value={derived.ci === null ? '—' : `${derived.ci}%`}
             sub={derived.medianRun ? `median run ${Math.round(derived.medianRun / 60 * 10) / 10} min` : undefined}
             spark={ciRateSparkline(snap.runs, 12, now)} sparkLabel="CI success % per week, last 12 weeks"
             delta={(() => {
               const d = ciRateDelta(snap.runs, 30, now);
               return d ? {
                 text: `${d.deltaPp >= 0 ? '+' : ''}${d.deltaPp}pp`,
                 direction: d.deltaPp > 0 ? 'up' as const : d.deltaPp < 0 ? 'down' as const : 'flat' as const,
                 title: `vs previous 30 days (${d.previous}% success)`,
               } : undefined;
             })()} />
        <KpiTile icon="🔥" label="Shipping streak" value={`${derived.streak}d`} sub="consecutive active days" />
        <KpiTile icon="👥" label="Followers" value={String(profile.followers)} sub={`following ${profile.following}`} />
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
                <li key={`${item.kind}-${item.repo}`} className="flex flex-wrap items-center gap-2">
                  <StatusChip
                    tone={item.kind === 'stale-issues' ? 'warning' : 'error'}
                    label={item.kind === 'failing-ci' ? 'CI failing'
                      : item.kind === 'security-alerts' ? 'security' : 'stale'}
                    href={item.url}
                  />
                  <Link to={`/u/${profile.login}/r/${item.repo}`} className="link link-hover font-medium">{item.repo}</Link>
                  <span className="min-w-0 text-base-content/70">{item.detail}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {isTokenOwner && showPrivate && (
        <section className="card mt-6 bg-base-200 shadow-sm">
          <div className="card-body p-4">
            <h2 className="card-title text-base">
              🛡 Security alerts (Dependabot)
              {alertsBundle && rollupAlerts(alertsBundle.repos).totalOpen > 0 && (
                <StatusChip tone="error" label={`${rollupAlerts(alertsBundle.repos).totalOpen} open`} />
              )}
              <span className="ml-auto flex gap-1">
                {alertsBundle && (
                  <button className="btn btn-xs btn-ghost" onClick={() => exportAlertsCsv(alertsBundle)}>
                    Export CSV
                  </button>
                )}
                <button
                  className="btn btn-xs btn-ghost"
                  onClick={() => void loadAlertsFor(username, true)}
                  disabled={alertsLoading}
                >
                  {alertsLoading ? <span className="loading loading-spinner loading-xs" /> : 'Refresh'}
                </button>
              </span>
            </h2>
            {alertsError && <p className="text-sm text-warning">{alertsError}</p>}
            {!alertsBundle ? (
              <p className="py-6 text-center text-sm text-base-content/60">
                {alertsLoading ? 'Checking Dependabot alerts…' : 'Security alerts load with your token.'}
              </p>
            ) : rollupAlerts(alertsBundle.repos).totalOpen === 0 ? (
              <p className="text-sm">
                No open Dependabot alerts across {rollupAlerts(alertsBundle.repos).reposChecked} checked repos.
                {rollupAlerts(alertsBundle.repos).reposUnavailable > 0 &&
                  ` ${rollupAlerts(alertsBundle.repos).reposUnavailable} repo(s) returned no alert data (alerts disabled or token permission missing).`}
              </p>
            ) : (
              <>
                <p className="text-sm">
                  <strong>{rollupAlerts(alertsBundle.repos).totalOpen}</strong> open alerts in{' '}
                  {rollupAlerts(alertsBundle.repos).reposWithAlerts} of{' '}
                  {rollupAlerts(alertsBundle.repos).reposChecked} checked repos —{' '}
                  {(['critical', 'high', 'medium', 'low'] as const)
                    .filter((s) => rollupAlerts(alertsBundle.repos).bySeverity[s] > 0)
                    .map((s) => `${rollupAlerts(alertsBundle.repos).bySeverity[s]} ${s}`)
                    .join(' · ')}
                </p>
                <ul className="mt-2 space-y-1 text-sm">
                  {rollupAlerts(alertsBundle.repos).ranked.slice(0, 6).map((r) => (
                    <li key={r.repo} className="flex flex-wrap items-baseline gap-2">
                      <Link to={`/u/${profile.login}/r/${r.repo}`} className="link link-hover font-medium">{r.repo}</Link>
                      <StatusChip tone="error" label={`${r.total}${r.truncated ? '+' : ''} open`} />
                      <span className="min-w-0 truncate text-base-content/60">
                        {r.topAlerts[0] ? `${r.topAlerts[0].packageName}: ${r.topAlerts[0].summary}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {alertsBundle?.warnings.map((w) => (
              <p key={w} className="text-xs text-base-content/50">{w}</p>
            ))}
            <p className="text-xs text-base-content/50">
              Open Dependabot alerts only; needs the Dependabot alerts read
              permission on your token. Hidden in public view.
            </p>
          </div>
        </section>
      )}

      <section className="mt-6 grid gap-3 lg:grid-cols-2">
        <div className="card bg-base-200 shadow-sm">
          <div className="card-body p-4">
            <h2 className="card-title text-base">
              Gists
              <span className="badge badge-ghost badge-sm">
                {profile.publicGists ?? 0} public
                {gistsBundle?.includesSecret && showPrivate
                  ? ` · ${gistsBundle.gists.filter((g) => !g.public).length} secret shown`
                  : ''}
              </span>
            </h2>
            {gistsError && <p className="text-sm text-warning">{gistsError}</p>}
            {!gistsBundle ? (
              <p className="py-6 text-center text-sm text-base-content/60">
                {gistsLoading ? 'Loading gists…' : 'Gists could not be loaded.'}
              </p>
            ) : filterGists(gistsBundle.gists, showPrivate).length === 0 ? (
              <p className="py-6 text-center text-sm text-base-content/60">
                No {showPrivate ? '' : 'public '}gists yet.
              </p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {filterGists(gistsBundle.gists, showPrivate).slice(0, 6).map((g) => (
                  <li key={g.id} className="flex flex-wrap items-baseline gap-2">
                    <a href={g.htmlUrl} target="_blank" rel="noreferrer" className="link link-hover min-w-0 flex-1 truncate font-medium">
                      {g.description || g.files[0]?.filename || 'Untitled gist'}
                    </a>
                    {gistLanguage(g) && <span className="badge badge-outline badge-sm">{gistLanguage(g)}</span>}
                    {!g.public && <span className="badge badge-neutral badge-sm">secret</span>}
                    <span className="shrink-0 text-xs text-base-content/50">
                      {g.files.length} file{g.files.length === 1 ? '' : 's'} · updated {fmtAgo(g.updatedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {gistsBundle?.warnings.map((w) => (
              <p key={w} className="text-xs text-base-content/50">{w}</p>
            ))}
            <p className="text-xs text-base-content/50">
              Most recently updated first. Secret gists appear only for the
              token owner with private visibility on.
            </p>
          </div>
        </div>
        <div className="card bg-base-200 shadow-sm">
          <div className="card-body p-4">
            <h2 className="card-title text-base">Release downloads</h2>
            {releasesError && <p className="text-sm text-warning">{releasesError}</p>}
            {!releasesBundle ? (
              <>
                <p className="text-sm text-base-content/70">
                  Total asset downloads across this account's releases. This
                  checks each repo (1 API call per repo), so it loads on demand.
                </p>
                <button
                  className="btn btn-sm btn-outline mt-2 self-start"
                  onClick={() => void loadReleasesFor(username)}
                  disabled={releasesLoading}
                >
                  {releasesLoading
                    ? <><span className="loading loading-spinner loading-xs" /> Checking releases…</>
                    : 'Load release downloads'}
                </button>
              </>
            ) : aggregateDownloads(releasesBundle.repos).totalReleases === 0 ? (
              <p className="py-6 text-center text-sm text-base-content/60">
                No releases found in the {releasesBundle.repos.length} checked repos.
              </p>
            ) : (
              <>
                <p className="text-sm">
                  <strong>{aggregateDownloads(releasesBundle.repos).totalDownloads.toLocaleString()}</strong>{' '}
                  asset downloads · {aggregateDownloads(releasesBundle.repos).totalReleases} releases in{' '}
                  {aggregateDownloads(releasesBundle.repos).reposWithReleases} repos
                </p>
                <ul className="mt-2 space-y-1 text-sm">
                  {aggregateDownloads(releasesBundle.repos).byRepo.slice(0, 5).map((r) => (
                    <li key={r.repo} className="flex justify-between gap-2">
                      <Link to={`/u/${profile.login}/r/${r.repo}`} className="link link-hover font-medium">{r.repo}</Link>
                      <span className="text-base-content/60">
                        {r.downloads.toLocaleString()} downloads · {r.releases} release{r.releases === 1 ? '' : 's'}
                      </span>
                    </li>
                  ))}
                </ul>
                <button
                  className="btn btn-xs btn-ghost mt-1 self-start"
                  onClick={() => void loadReleasesFor(username, true)}
                  disabled={releasesLoading}
                >
                  {releasesLoading ? <span className="loading loading-spinner loading-xs" /> : 'Refresh'}
                </button>
              </>
            )}
            {releasesBundle?.warnings.map((w) => (
              <p key={w} className="text-xs text-base-content/50">{w}</p>
            ))}
            <p className="text-xs text-base-content/50">
              Counts are GitHub's per-asset download counters (source-code
              archives are not counted by GitHub).
            </p>
          </div>
        </div>
      </section>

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
          <h2 className="card-title text-base">
            {calendarData ? `Contribution calendar — ${calendarYear}` : 'Public activity — last 26 weeks'}
            {hasToken && showPrivate && (
              <select
                className="select select-bordered select-xs ml-auto"
                value={calendarYear}
                onChange={(e) => setCalendarYear(Number(e.target.value))}
                aria-label="Contribution calendar year"
              >
                {Array.from(
                  { length: new Date().getFullYear() - new Date(profile.createdAt).getFullYear() + 1 },
                  (_, i) => new Date().getFullYear() - i,
                ).map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            )}
          </h2>
          {calendarData ? (
            <>
              <ContributionHeatmap days={calendarData.days} year={calendarYear} />
              <p className="text-sm">
                <strong>{calendarData.totalContributions.toLocaleString()}</strong> contributions in {calendarYear}
                {' · '}{shapeContributionCalendar([{ contributionDays: calendarData.days.map((d) => ({ date: d.date, contributionCount: d.count })) }]).activeDays} active days
                {' · '}longest streak {shapeContributionCalendar([{ contributionDays: calendarData.days.map((d) => ({ date: d.date, contributionCount: d.count })) }]).longestStreak}d
                {calendarData.restrictedContributions > 0 &&
                  ` · includes ${calendarData.restrictedContributions} private contributions GitHub counts but does not detail`}
              </p>
              <p className="text-xs text-base-content/50">
                GitHub's true contribution calendar (GraphQL, token mode).
                Counts can include private contributions depending on the
                account's sharing settings, so the calendar is hidden in
                public view. Heat levels use fixed thresholds
                (1–3 / 4–6 / 7–9 / 10+ per day).
              </p>
            </>
          ) : (
            <>
              {snap.events.length === 0 ? (
                <p className="py-6 text-center text-sm text-base-content/60">
                  No recent public activity in GitHub's events feed for this user.
                </p>
              ) : (
                <Heatmap cells={derived.heat} />
              )}
              <p className="text-xs text-base-content/50">
                From GitHub's public events feed (most recent ~100 events; older activity may not appear).
                {hasToken && !showPrivate
                  ? ' The true contribution calendar is hidden in public view because it can include private contribution counts.'
                  : hasToken
                    ? calendarLoading
                      ? ' Loading the true contribution calendar…'
                      : calendarError
                        ? ` Contribution calendar unavailable: ${calendarError}`
                        : ''
                    : ' Save a token in Settings to see the true contribution calendar (GitHub GraphQL requires auth).'}
              </p>
            </>
          )}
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
