import { useEffect, useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { RunDurationChart, TrafficChart } from '../components/charts';
import UserShell, { fmtAgo, fmtDuration } from '../components/UserShell';
import { EmptyState, TableSkeleton } from '../components/placeholders';
import { ciSuccessRate, cycleTimeSec, healthScore, medianDurationSec } from '../lib/metrics';
import type { Snapshot } from '../lib/types';
import { useStore } from '../stores/store';

function RepoBoard({ snap, username }: { snap: Snapshot; username: string }) {
  const params = useParams();
  const repoName = params.repo ?? '';
  const { repoDetail, repoDetailLoading, repoDetailError, loadRepoDetailFor, settings, snapshot } = useStore();
  const rawRepo = snapshot?.repos.find((r) => r.name.toLowerCase() === repoName.toLowerCase());
  const hiddenPrivate = Boolean(rawRepo?.private && !settings.showPrivate);

  useEffect(() => {
    if (repoName && !hiddenPrivate) void loadRepoDetailFor(username, repoName);
  }, [username, repoName, hiddenPrivate, loadRepoDetailFor]);

  const repo = snap.repos.find((r) => r.name.toLowerCase() === repoName.toLowerCase());
  const detail =
    repoDetail &&
    repoDetail.username.toLowerCase() === username.toLowerCase() &&
    repoDetail.repo.toLowerCase() === repoName.toLowerCase()
      ? repoDetail
      : null;
  // Prefer fresh detail runs; fall back to snapshot runs while loading.
  const runs = detail?.runs.length ? detail.runs : snap.runs.filter((r) => r.repo === repo?.name);
  const now = useMemo(() => new Date(), [snap.fetchedAt]);
  const latest = runs.length
    ? [...runs].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0]
    : undefined;
  const langEntries = detail
    ? Object.entries(detail.languages).sort((a, b) => b[1] - a[1])
    : [];
  const langTotal = langEntries.reduce((s, [, bytes]) => s + bytes, 0);
  const pagesUrl =
    repo?.homepage ||
    (repo?.hasPages ? `https://${username}.github.io/${repo.name}/` : null);

  if (hiddenPrivate) {
    return (
      <EmptyState icon="🙈" title="Hidden in public view">
        <p>
          “{repoName}” is a private repository and private repos are currently
          hidden. Use the eye toggle in the header (or Settings) to show them.{' '}
          <Link to={`/u/${username}`} className="link link-hover">Back to overview</Link>
        </p>
      </EmptyState>
    );
  }
  if (!repo) {
    return (
      <EmptyState icon="🗂️" title="Repository not found">
        <p>
          “{repoName}” was not found in {username}'s loaded repos. It may be
          private, renamed, or beyond the loaded set.{' '}
          <Link to={`/u/${username}`} className="link link-hover">Back to overview</Link>
        </p>
      </EmptyState>
    );
  }

  return (
    <>
      {repoDetailError && <div className="alert alert-warning mt-4"><span>{repoDetailError}</span></div>}
      {detail?.warnings.map((w) => (
        <div key={w} className="alert alert-info mt-2 py-2 text-sm"><span>{w}</span></div>
      ))}

      <section className="mt-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="break-all text-2xl font-bold">{repo.name}</h2>
          <span className="badge badge-outline" title="Health score — formula on the overview page">
            health {healthScore(repo, latest, now)}
          </span>
          {repo.private && <span className="badge badge-neutral">private</span>}
          {repo.archived && <span className="badge badge-ghost">archived</span>}
          {repo.fork && <span className="badge badge-ghost">fork</span>}
          <span className="flex flex-wrap gap-2 sm:ml-auto">
            {pagesUrl && (
              <a href={pagesUrl} target="_blank" rel="noreferrer" className="btn btn-sm btn-outline">
                Live site ↗
              </a>
            )}
            <a href={repo.htmlUrl} target="_blank" rel="noreferrer" className="btn btn-sm btn-outline">
              GitHub ↗
            </a>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => void loadRepoDetailFor(username, repoName, true)}
              disabled={repoDetailLoading}
            >
              {repoDetailLoading ? <span className="loading loading-spinner loading-xs" /> : 'Refresh detail'}
            </button>
          </span>
        </div>
        {repo.description && <p className="mt-1 text-base-content/70">{repo.description}</p>}
        <p className="mt-1 text-xs text-base-content/50">
          ★ {repo.stars} · ⑂ {repo.forks} · {repo.openIssues} open issues · default branch{' '}
          {repo.defaultBranch} · pushed {fmtAgo(repo.pushedAt)} · created{' '}
          {new Date(repo.createdAt).toLocaleDateString()}
          {repo.license && ` · ${repo.license}`}
          {detail && ` · detail synced ${new Date(detail.fetchedAt).toLocaleString()}`}
        </p>
        {repo.topics.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {repo.topics.map((t) => (
              <span key={t} className="badge badge-ghost badge-sm">{t}</span>
            ))}
          </div>
        )}
      </section>

      <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="stat rounded-box bg-base-200 shadow-sm">
          <div className="stat-title">CI success</div>
          <div className="stat-value text-2xl sm:text-3xl">
            {ciSuccessRate(runs) === null ? '—' : `${ciSuccessRate(runs)}%`}
          </div>
          <div className="stat-desc">{runs.length} runs loaded</div>
        </div>
        <div className="stat rounded-box bg-base-200 shadow-sm">
          <div className="stat-title">Median run</div>
          <div className="stat-value text-2xl sm:text-3xl">{fmtDuration(medianDurationSec(runs))}</div>
        </div>
        <div className="stat rounded-box bg-base-200 shadow-sm">
          <div className="stat-title">Deployments</div>
          <div className="stat-value text-2xl sm:text-3xl">{detail?.deployments.length ?? '…'}</div>
          <div className="stat-desc">loaded records</div>
        </div>
        <div className="stat rounded-box bg-base-200 shadow-sm">
          <div className="stat-title">Contributors</div>
          <div className="stat-value text-2xl sm:text-3xl">{detail?.contributors.length ?? '…'}</div>
          <div className="stat-desc">top contributors shown</div>
        </div>
      </section>

      <section className="card mt-6 bg-base-200 shadow-sm">
        <div className="card-body p-4">
          <h2 className="card-title text-base">Run history — duration &amp; outcome</h2>
          {runs.length === 0 && !repoDetailLoading ? (
            <p className="py-8 text-center text-sm text-base-content/60">
              No workflow runs for this repo — it may not use GitHub Actions.
            </p>
          ) : (
            <RunDurationChart runs={runs} />
          )}
          <p className="text-xs text-base-content/50">
            Most recent 40 completed runs; green passed, red failed.
          </p>
        </div>
      </section>

      <section className="mt-6 grid gap-3 lg:grid-cols-2">
        <div className="card bg-base-200 shadow-sm">
          <div className="card-body p-4">
            <h2 className="card-title text-base">Languages</h2>
            {!detail ? (
              <div className="space-y-3" role="status" aria-label="Loading languages">
                <div className="skeleton h-3 w-full" />
                <div className="skeleton h-3 w-3/4" />
                <div className="skeleton h-3 w-1/2" />
              </div>
            ) : langEntries.length === 0 ? (
              <p className="text-sm text-base-content/60">
                No language data — GitHub has not detected code languages in this repo.
              </p>
            ) : (
              <ul className="space-y-2 text-sm">
                {langEntries.map(([lang, bytes]) => (
                  <li key={lang}>
                    <div className="flex justify-between">
                      <span>{lang}</span>
                      <span className="text-base-content/60">
                        {langTotal ? Math.round((bytes / langTotal) * 1000) / 10 : 0}%
                      </span>
                    </div>
                    <progress
                      className="progress progress-primary w-full"
                      value={bytes}
                      max={langTotal || 1}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="card bg-base-200 shadow-sm">
          <div className="card-body p-4">
            <h2 className="card-title text-base">Contributors</h2>
            {!detail ? (
              <div className="space-y-3" role="status" aria-label="Loading contributors">
                <div className="skeleton h-6 w-2/3" />
                <div className="skeleton h-6 w-1/2" />
                <div className="skeleton h-6 w-3/5" />
              </div>
            ) : detail.contributors.length === 0 ? (
              <p className="text-sm text-base-content/60">
                No contributor data — empty repos and some forks report none.
              </p>
            ) : (
              <ul className="space-y-2 text-sm">
                {detail.contributors.map((c) => (
                  <li key={c.login} className="flex items-center gap-2">
                    <img src={c.avatarUrl} alt="" className="h-6 w-6 rounded-full" />
                    <a href={c.htmlUrl} target="_blank" rel="noreferrer" className="link link-hover font-medium">
                      {c.login}
                    </a>
                    <span className="ml-auto text-base-content/60">{c.contributions} commits</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {detail?.pagesBuild && (
        <section className="card mt-6 bg-base-200 shadow-sm">
          <div className="card-body p-4">
            <h2 className="card-title text-base">GitHub Pages build</h2>
            <p className="text-sm">
              Latest build:{' '}
              <span className={`badge badge-sm ${
                detail.pagesBuild.status === 'built' ? 'badge-success'
                : detail.pagesBuild.status === 'errored' ? 'badge-error'
                : 'badge-warning'
              }`}>{detail.pagesBuild.status ?? 'unknown'}</span>
              {detail.pagesBuild.durationSec !== null && ` · took ${fmtDuration(detail.pagesBuild.durationSec)}`}
              {detail.pagesBuild.updatedAt && ` · ${fmtAgo(detail.pagesBuild.updatedAt)}`}
            </p>
            {detail.pagesBuild.error && (
              <p className="text-sm text-error">{detail.pagesBuild.error}</p>
            )}
          </div>
        </section>
      )}

      {settings.showPrivate && (
      <section className="card mt-6 bg-base-200 shadow-sm">
        <div className="card-body p-4">
          <h2 className="card-title text-base">Traffic — last 14 days</h2>
          {!detail ? (
            <div className="space-y-3" role="status" aria-label="Loading traffic">
              <div className="skeleton h-24 w-full" />
            </div>
          ) : !detail.traffic ? (
            <p className="text-sm text-base-content/60">
              Traffic needs a saved token with push access to this repo —
              add one in Settings. GitHub only reports the last 14 days.
            </p>
          ) : detail.traffic.error ? (
            <p className="text-sm text-base-content/60">{detail.traffic.error}</p>
          ) : (
            <>
              <p className="text-sm">
                <strong>{detail.traffic.views.count}</strong> views
                ({detail.traffic.views.uniques} unique) ·{' '}
                <strong>{detail.traffic.clones.count}</strong> clones
                ({detail.traffic.clones.uniques} unique)
              </p>
              <TrafficChart traffic={detail.traffic} />
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <h3 className="text-sm font-semibold">Top referrers</h3>
                  {detail.traffic.referrers.length === 0 ? (
                    <p className="text-sm text-base-content/60">No referrers recorded.</p>
                  ) : (
                    <ul className="space-y-1 text-sm">
                      {detail.traffic.referrers.slice(0, 5).map((r) => (
                        <li key={r.referrer} className="flex justify-between gap-2">
                          <span className="min-w-0 truncate">{r.referrer}</span>
                          <span className="text-base-content/60">{r.count} · {r.uniques} unique</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h3 className="text-sm font-semibold">Popular paths</h3>
                  {detail.traffic.paths.length === 0 ? (
                    <p className="text-sm text-base-content/60">No popular paths recorded.</p>
                  ) : (
                    <ul className="space-y-1 text-sm">
                      {detail.traffic.paths.slice(0, 5).map((pp) => (
                        <li key={pp.path} className="flex justify-between gap-2">
                          <span className="min-w-0 truncate" title={pp.title}>{pp.path}</span>
                          <span className="text-base-content/60">{pp.count} · {pp.uniques} unique</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </>
          )}
          <p className="text-xs text-base-content/50">
            GitHub's traffic window is 14 days; older data is not available
            through the API.
          </p>
        </div>
      </section>
      )}

      {settings.showPrivate && detail?.alerts && (
        <section className="card mt-6 bg-base-200 shadow-sm">
          <div className="card-body p-4">
            <h2 className="card-title text-base">
              🛡 Security alerts (Dependabot)
              {detail.alerts.state === 'ok' && detail.alerts.total > 0 && (
                <span className="badge badge-error badge-sm">
                  {detail.alerts.total}{detail.alerts.truncated ? '+' : ''} open
                </span>
              )}
              {detail.alerts.state === 'ok' && detail.alerts.total === 0 && (
                <span className="badge badge-success badge-sm">none open</span>
              )}
            </h2>
            {detail.alerts.state !== 'ok' ? (
              <p className="text-sm text-base-content/60">{detail.alerts.note}</p>
            ) : detail.alerts.total === 0 ? (
              <p className="text-sm">No open Dependabot alerts for this repo. 🎉</p>
            ) : (
              <>
                <p className="text-sm">
                  {(['critical', 'high', 'medium', 'low', 'unknown'] as const)
                    .filter((s) => detail.alerts && detail.alerts.bySeverity[s] > 0)
                    .map((s) => `${detail.alerts?.bySeverity[s]} ${s}`)
                    .join(' · ')}
                </p>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {detail.alerts.topAlerts.map((a, i) => (
                    <li key={`${a.packageName}-${i}`} className="flex flex-wrap items-baseline gap-2">
                      <span className={`badge badge-sm ${
                        a.severity === 'critical' || a.severity === 'high' ? 'badge-error'
                        : a.severity === 'medium' ? 'badge-warning' : 'badge-ghost'
                      }`}>{a.severity}</span>
                      <span className="font-medium">{a.packageName}</span>
                      <span className="min-w-0 flex-1 truncate text-base-content/60">{a.summary}</span>
                      {a.htmlUrl && (
                        <a href={a.htmlUrl} target="_blank" rel="noreferrer" className="btn btn-xs btn-ghost">Alert ↗</a>
                      )}
                    </li>
                  ))}
                </ul>
                <a
                  href={`${repo.htmlUrl}/security/dependabot`}
                  target="_blank" rel="noreferrer" className="btn btn-xs btn-outline mt-2 self-start"
                >
                  All alerts on GitHub ↗
                </a>
              </>
            )}
            <p className="text-xs text-base-content/50">
              Open alerts only, worst first (top 5 shown). Hidden in public view.
            </p>
          </div>
        </section>
      )}

      <section className="card mt-6 bg-base-200 shadow-sm">
        <div className="card-body p-4">
          <h2 className="card-title text-base">
            Releases
            {detail?.releases && detail.releases.length > 0 && (
              <span className="badge badge-ghost badge-sm">
                {detail.releases.reduce((s, r) => s + r.totalDownloads, 0).toLocaleString()} asset downloads
              </span>
            )}
          </h2>
          {!detail ? (
            <div className="space-y-3" role="status" aria-label="Loading releases">
              <div className="skeleton h-6 w-2/3" />
              <div className="skeleton h-6 w-1/2" />
            </div>
          ) : !detail.releases || detail.releases.length === 0 ? (
            <p className="text-sm text-base-content/60">
              No releases published for this repo yet. Release asset download
              counts appear here once one is published.
            </p>
          ) : (
            <ul className="space-y-3 text-sm">
              {detail.releases.slice(0, 10).map((r) => (
                <li key={r.id}>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <a href={r.htmlUrl} target="_blank" rel="noreferrer" className="link link-hover font-medium">
                      {r.name || r.tag}
                    </a>
                    <span className="badge badge-outline badge-sm">{r.tag}</span>
                    {r.prerelease && <span className="badge badge-warning badge-sm">pre-release</span>}
                    {r.draft && <span className="badge badge-neutral badge-sm">draft</span>}
                    <span className="text-xs text-base-content/50">
                      {r.publishedAt ? fmtAgo(r.publishedAt) : ''}
                    </span>
                    <span className="ml-auto text-base-content/60">
                      {r.totalDownloads.toLocaleString()} downloads
                    </span>
                  </div>
                  {r.assets.length > 0 && (
                    <ul className="mt-1 space-y-0.5 pl-4 text-xs text-base-content/60">
                      {r.assets.map((a) => (
                        <li key={a.name} className="flex justify-between gap-2">
                          <span className="min-w-0 truncate">{a.name}</span>
                          <span className="shrink-0">
                            {a.downloadCount.toLocaleString()} · {(a.sizeBytes / 1_048_576).toFixed(1)} MB
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-base-content/50">
            Most recent 10 of up to 30 loaded releases. Download counts are
            GitHub's per-asset counters; source-code archives are not counted.
          </p>
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-bold">Deployments timeline</h2>
        {!detail ? (
          <TableSkeleton rows={4} label="Loading deployments" />
        ) : detail.deployments.length === 0 ? (
          <EmptyState icon="🌐" title="No deployments">
            <p>
              No deployment records for this repo. Deployments appear when
              GitHub Pages or another platform publishes from it.
            </p>
          </EmptyState>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-box bg-base-200 shadow-sm">
            <table className="table table-sm min-w-[640px]">
              <thead>
                <tr><th>Environment</th><th>Status</th><th>Ref</th><th>Deployed</th><th>Push-to-live</th><th>Live</th></tr>
              </thead>
              <tbody>
                {[...detail.deployments]
                  .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
                  .map((d) => (
                    <tr key={d.id}>
                      <td><span className="badge badge-outline badge-sm">{d.environment}</span></td>
                      <td>
                        {d.state ? (
                          <span className={`badge badge-sm ${
                            d.state === 'success' ? 'badge-success'
                            : d.state === 'failure' || d.state === 'error' ? 'badge-error'
                            : 'badge-warning'
                          }`}>{d.state}</span>
                        ) : <span className="badge badge-ghost badge-sm">unknown</span>}
                      </td>
                      <td className="whitespace-nowrap">{d.ref}</td>
                      <td className="whitespace-nowrap" title={new Date(d.stateAt ?? d.createdAt).toLocaleString()}>
                        {fmtAgo(d.stateAt ?? d.createdAt)}
                      </td>
                      <td>{fmtDuration(cycleTimeSec(d, runs))}</td>
                      <td>
                        {d.environmentUrl ? (
                          <a href={d.environmentUrl} target="_blank" rel="noreferrer" className="btn btn-xs btn-outline">
                            Visit ↗
                          </a>
                        ) : '—'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-base-content/50">
          {detail?.statusesComplete
            ? 'Token mode: status was fetched for every deployment in this timeline.'
            : 'Status is loaded for the latest deployment per environment; older records show unknown. Save a token in Settings to load every status.'}{' '}
          Push-to-live needs a matching deploy run with commit data.
        </p>
      </section>
    </>
  );
}

export default function RepoPage() {
  return <UserShell>{(snap, username) => <RepoBoard snap={snap} username={username} />}</UserShell>;
}
