import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { DeployChart, Heatmap, LanguageDonut } from '../components/charts';
import {
  activityHeatmap, ciSuccessRate, deployFrequency, deploysInLastDays, healthScore,
  languageBreakdown, latestRunByRepo, medianDurationSec, needsAttention,
  shippingStreak, totalStars,
} from '../lib/metrics';
import { UserTabs } from '../components/UserShell';
import { BoardSkeleton, EmptyState } from '../components/placeholders';
import { exportAllJson, exportReposCsv } from '../lib/storage';
import type { Repo, WorkflowRun } from '../lib/types';
import { useStore } from '../stores/store';

type SortKey = 'pushed' | 'stars' | 'health' | 'name';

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
  const { snapshot, loading, error, staleBanner, loadUser, deployments, prBundle } = useStore();
  const [sort, setSort] = useState<SortKey>('pushed');
  const [filter, setFilter] = useState('');
  const now = useMemo(() => new Date(), [snapshot?.fetchedAt]);

  useEffect(() => {
    if (username) void loadUser(username);
  }, [username, loadUser]);

  const snap = snapshot && snapshot.username.toLowerCase() === username.toLowerCase() ? snapshot : null;

  const derived = useMemo(() => {
    if (!snap) return null;
    const latest = latestRunByRepo(snap.runs);
    const repos = snap.repos
      .filter((r) => r.name.toLowerCase().includes(filter.toLowerCase()))
      .sort((a, b) => {
        switch (sort) {
          case 'stars': return b.stars - a.stars;
          case 'name': return a.name.localeCompare(b.name);
          case 'health': return healthScore(b, latest.get(b.name), now) - healthScore(a, latest.get(a.name), now);
          default: return Date.parse(b.pushedAt) - Date.parse(a.pushedAt);
        }
      });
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
  }, [snap, sort, filter, now]);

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
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-sm btn-outline" onClick={() => void loadUser(username, true)} disabled={loading}>
            {loading ? <span className="loading loading-spinner loading-xs" /> : 'Refresh'}
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => exportAllJson(snap, { deployments, prs: prBundle })}>Export JSON</button>
          <button className="btn btn-sm btn-ghost" onClick={() => exportReposCsv(snap)}>Export CSV</button>
        </div>
      </header>
      <UserTabs username={profile.login} />

      <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Repositories" value={String(snap.repos.length)} sub={`${profile.publicRepos} public`} />
        <Kpi label="Total stars" value={String(totalStars(snap.repos))} />
        <Kpi label="Deploys / 30d" value={String(derived.deploys30)} sub="successful deploy runs" />
        <Kpi label="CI success" value={derived.ci === null ? '—' : `${derived.ci}%`}
             sub={derived.medianRun ? `median run ${Math.round(derived.medianRun / 60 * 10) / 10} min` : undefined} />
        <Kpi label="Shipping streak" value={`${derived.streak}d`} sub="consecutive active days" />
        <Kpi label="Followers" value={String(profile.followers)} sub={`following ${profile.following}`} />
      </section>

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
          <input
            className="input input-bordered input-sm w-full min-w-36 flex-1 sm:ml-auto sm:w-44 sm:flex-none"
            placeholder="Filter by name…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label="Filter repositories"
          />
          <select className="select select-bordered select-sm" value={sort}
                  onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort repositories">
            <option value="pushed">Recently pushed</option>
            <option value="stars">Most stars</option>
            <option value="health">Health score</option>
            <option value="name">Name</option>
          </select>
        </div>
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
            <p>No repositories match “{filter}”. Try a shorter filter.</p>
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
        </p>
      </footer>
    </main>
  );
}
