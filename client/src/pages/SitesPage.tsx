import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import UserShell, { fmtAgo, fmtDuration } from '../components/UserShell';
import { EmptyState, TableSkeleton } from '../components/placeholders';
import { filterDeployments, medianCycleTimeSec, privateRepoNames, sitesBoard } from '../lib/metrics';
import { exportDeploymentsCsv } from '../lib/storage';
import type { Snapshot } from '../lib/types';
import { useStore } from '../stores/store';

function stateBadge(state: string | null) {
  if (!state) return <span className="badge badge-ghost badge-sm">unknown</span>;
  const color =
    state === 'success' ? 'badge-success'
    : state === 'failure' || state === 'error' ? 'badge-error'
    : 'badge-warning';
  return <span className={`badge badge-sm ${color}`}>{state}</span>;
}

function SitesBoard({ snap, username }: { snap: Snapshot; username: string }) {
  const { deployments, deploymentsLoading, deploymentsError, loadDeploymentsFor, settings, snapshot } = useStore();

  useEffect(() => {
    void loadDeploymentsFor(username);
  }, [username, loadDeploymentsFor, snap.fetchedAt]);

  const rawBundle =
    deployments && deployments.username.toLowerCase() === username.toLowerCase() ? deployments : null;
  const privNames = snapshot ? privateRepoNames(snapshot) : new Set<string>();
  const bundle = rawBundle && !settings.showPrivate
    ? {
        ...rawBundle,
        deployments: filterDeployments(rawBundle.deployments, privNames),
        reposChecked: rawBundle.reposChecked.filter((r) => !privNames.has(r.toLowerCase())),
        pagesBuilds: (rawBundle.pagesBuilds ?? []).filter((b) => !privNames.has(b.repo.toLowerCase())),
      }
    : rawBundle;
  const rows = useMemo(
    () => sitesBoard(snap.repos, bundle?.deployments ?? [], snap.runs),
    [snap, bundle],
  );
  const medianCycle = useMemo(
    () => (bundle ? medianCycleTimeSec(bundle.deployments, snap.runs) : null),
    [bundle, snap],
  );
  const liveCount = rows.filter((r) => r.state === 'success').length;
  const pagesBuildByRepo = useMemo(
    () => new Map((bundle?.pagesBuilds ?? []).map((b) => [b.repo, b])),
    [bundle],
  );

  return (
    <>
      {deploymentsError && <div className="alert alert-warning mt-4"><span>{deploymentsError}</span></div>}
      {bundle?.warnings.map((w) => (
        <div key={w} className="alert alert-info mt-2 py-2 text-sm"><span>{w}</span></div>
      ))}

      <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="stat rounded-box bg-base-200 shadow-sm">
          <div className="stat-title">Sites / environments</div>
          <div className="stat-value text-2xl sm:text-3xl">{rows.length}</div>
          <div className="stat-desc">{liveCount} last deployed successfully</div>
        </div>
        <div className="stat rounded-box bg-base-200 shadow-sm">
          <div className="stat-title">Deployments loaded</div>
          <div className="stat-value text-2xl sm:text-3xl">{bundle?.deployments.length ?? '…'}</div>
          <div className="stat-desc">
            {bundle ? `across ${bundle.reposChecked.length} repos` : 'loading…'}
          </div>
        </div>
        <div className="stat rounded-box bg-base-200 shadow-sm">
          <div className="stat-title">Median push-to-live</div>
          <div className="stat-value text-2xl sm:text-3xl">{fmtDuration(medianCycle)}</div>
          <div className="stat-desc">commit → deployment success</div>
        </div>
        <div className="stat rounded-box bg-base-200 shadow-sm">
          <div className="stat-title">Deployments synced</div>
          <div className="stat-value text-lg sm:text-xl">
            {bundle ? new Date(bundle.fetchedAt).toLocaleTimeString() : '…'}
          </div>
          <div className="stat-desc">
            <button
              className="link link-hover"
              onClick={() => void loadDeploymentsFor(username, true)}
              disabled={deploymentsLoading}
            >
              {deploymentsLoading ? 'loading…' : 'refresh deployments'}
            </button>
          </div>
        </div>
      </section>

      {deploymentsLoading && !bundle ? (
        <>
          <TableSkeleton rows={6} label="Loading deployments from GitHub" />
          <p className="mt-3 text-center text-sm text-base-content/60">
            Loading deployments from GitHub…
          </p>
        </>
      ) : rows.length === 0 ? (
        <EmptyState icon="🌐" title="No sites or deployments">
          <p>
            No GitHub Pages sites, homepages, or deployment records were found
            for {username}. Sites appear here once a repo publishes Pages or
            records a deployment.
          </p>
        </EmptyState>
      ) : (
        <section className="mt-8">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold">Sites &amp; environments</h2>
            {bundle && (
              <button className="btn btn-sm btn-ghost ml-auto" onClick={() => exportDeploymentsCsv(bundle)}>
                Export deployments CSV
              </button>
            )}
          </div>
          <div className="mt-3 overflow-x-auto rounded-box bg-base-200 shadow-sm">
            <table className="table table-sm min-w-[640px]">
              <thead>
                <tr>
                  <th>Repo</th><th>Environment</th><th>Status</th><th>Pages build</th>
                  <th>Last deploy</th><th>Push-to-live</th><th>Live site</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={`${row.repo}-${row.environment}`}>
                    <td>
                      <Link to={`/u/${username}/r/${row.repo}`} className="link link-hover font-medium">
                        {row.repo}
                      </Link>
                    </td>
                    <td><span className="badge badge-outline badge-sm">{row.environment}</span></td>
                    <td>{stateBadge(row.state)}</td>
                    <td>
                      {(() => {
                        const build = pagesBuildByRepo.get(row.repo);
                        if (!build) return <span className="text-base-content/50">—</span>;
                        return (
                          <span
                            className={`badge badge-sm ${
                              build.status === 'built' ? 'badge-success'
                              : build.status === 'errored' ? 'badge-error'
                              : 'badge-warning'
                            }`}
                            title={build.error ?? (build.durationSec !== null ? `built in ${fmtDuration(build.durationSec)}` : '')}
                          >
                            {build.status ?? 'unknown'}
                            {build.durationSec !== null ? ` · ${fmtDuration(build.durationSec)}` : ''}
                          </span>
                        );
                      })()}
                    </td>
                    <td>
                      {row.lastDeployAt ? (
                        <span title={new Date(row.lastDeployAt).toLocaleString()}>{fmtAgo(row.lastDeployAt)}</span>
                      ) : '—'}
                    </td>
                    <td>{fmtDuration(row.cycleTimeSec)}</td>
                    <td>
                      {row.liveUrl ? (
                        <a href={row.liveUrl} target="_blank" rel="noreferrer" className="btn btn-xs btn-outline">
                          Visit ↗
                        </a>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-base-content/50">
            {bundle?.statusesComplete
              ? 'Token mode: status and live URL were fetched for every deployment.'
              : 'Status and live URL come from each environment\'s latest deployment; save a token in Settings to load statuses for every deployment.'}
            Pages build status is loaded in token mode (latest build per Pages repo).
            Push-to-live = head-commit time of the matching deploy run → deployment success
            time; shown only where a matching run was loaded. Repos with a Pages site but no
            deployment records are listed with unknown status.
          </p>
        </section>
      )}
    </>
  );
}

export default function SitesPage() {
  return <UserShell>{(snap, username) => <SitesBoard snap={snap} username={username} />}</UserShell>;
}
