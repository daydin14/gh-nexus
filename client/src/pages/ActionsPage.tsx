import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { SuccessTrendChart } from '../components/charts';
import UserShell, { fmtAgo, fmtDuration } from '../components/UserShell';
import { EmptyState } from '../components/placeholders';
import {
  ciRateDelta, ciRateSparkline, ciSuccessRate, currentlyFailing,
  medianDurationSec, successTrend, tokenOwnerMatches, workflowStats,
  workflowTimingTotals, type WorkflowStat,
} from '../lib/metrics';
import { KpiTile, StatusChip } from '../components/ui';
import { useStore } from '../stores/store';
import { exportRunsCsv } from '../lib/storage';
import type { Snapshot } from '../lib/types';

function StatRow({ s, username }: { s: WorkflowStat; username: string }) {
  return (
    <tr>
      <td>
        <Link to={`/u/${username}/r/${s.repo}`} className="link link-hover font-medium">{s.repo}</Link>
        <div className="text-xs text-base-content/60">{s.workflowName}</div>
      </td>
      <td>{s.runs}</td>
      <td>
        {s.successRate === null ? '—' : (
          <span className={s.successRate >= 90 ? 'text-success' : s.successRate >= 70 ? 'text-warning' : 'text-error'}>
            {s.successRate}%
          </span>
        )}
        <div className="text-xs text-base-content/50">{s.successes}✓ / {s.failures}✗</div>
      </td>
      <td>{fmtDuration(s.medianDurationSec)}<div className="text-xs text-base-content/50">p95 {fmtDuration(s.p95DurationSec)}</div></td>
      <td>
        {s.latestConclusion ? (
          <StatusChip
            tone={s.latestConclusion === 'success' ? 'success'
              : s.latestConclusion === 'failure' ? 'error' : 'warning'}
            label={s.latestConclusion}
            meta={fmtDuration(s.medianDurationSec) === '—' ? undefined : `~${fmtDuration(s.medianDurationSec)}`}
            href={s.latestRunUrl ?? undefined}
            title={`Latest run ${fmtAgo(s.latestRunAt)}`}
          />
        ) : '—'}
        <div className="text-xs text-base-content/50">{fmtAgo(s.latestRunAt)}</div>
      </td>
      <td>{s.flaky ? <StatusChip tone="warning" label="flaky" meta={`${s.flips} flips`} title={`${s.flips} outcome flips`} /> : '—'}</td>
    </tr>
  );
}

function ActionsBoard({ snap, username }: { snap: Snapshot; username: string }) {
  const { billing, billingLoading, loadBillingFor, settings } = useStore();
  const isTokenOwner = tokenOwnerMatches(snap.tokenOwner, username);
  useEffect(() => {
    if (isTokenOwner && settings.showPrivate) void loadBillingFor(username);
  }, [isTokenOwner, settings.showPrivate, username, loadBillingFor]);
  const timing = useMemo(() => workflowTimingTotals(snap.runs), [snap]);
  const now = useMemo(() => new Date(), [snap.fetchedAt]);
  const stats = useMemo(() => workflowStats(snap.runs), [snap]);
  const failing = currentlyFailing(stats);
  const flaky = stats.filter((s) => s.flaky);
  const slowest = [...stats]
    .filter((s) => s.medianDurationSec !== null)
    .sort((a, b) => (b.medianDurationSec ?? 0) - (a.medianDurationSec ?? 0))
    .slice(0, 5);
  const trend = successTrend(snap.runs, 12, now);
  const rate = ciSuccessRate(snap.runs);

  if (snap.runs.length === 0) {
    return (
      <EmptyState icon="⚙️" title="No workflow runs yet">
        <p>
          No GitHub Actions runs were loaded for {username}. These repos may not
          use Actions, or runs could not be fetched within the rate-limit
          budget — check any warnings above, then try Refresh.
        </p>
      </EmptyState>
    );
  }

  return (
    <>
      <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiTile icon="⚙️" label="Workflows tracked" value={String(stats.length)}
                 sub={`across ${snap.runRepos.length} repos`} />
        <KpiTile icon="✅" label="Overall success" value={rate === null ? '—' : `${rate}%`}
                 sub={`${snap.runs.length} runs loaded`}
                 spark={ciRateSparkline(snap.runs, 12, now)}
                 sparkLabel="CI success % per week, last 12 weeks"
                 delta={(() => {
                   const d = ciRateDelta(snap.runs, 30, now);
                   return d ? {
                     text: `${d.deltaPp >= 0 ? '+' : ''}${d.deltaPp}pp`,
                     direction: d.deltaPp > 0 ? 'up' as const : d.deltaPp < 0 ? 'down' as const : 'flat' as const,
                     title: `vs previous 30 days (${d.previous}% success)`,
                   } : undefined;
                 })()} />
        <KpiTile icon="🔴" label="Currently failing" value={String(failing.length)}
                 valueClassName={failing.length ? 'text-error' : 'text-success'}
                 sub="latest run failed" />
        <KpiTile icon="⏱️" label="Median run" value={fmtDuration(medianDurationSec(snap.runs))}
                 sub={`${flaky.length} flaky workflow${flaky.length === 1 ? '' : 's'}`} />
      </section>

      <section className="card mt-6 bg-base-200 shadow-sm">
        <div className="card-body p-4">
          <h2 className="card-title text-base">Actions minutes</h2>
          {isTokenOwner && settings.showPrivate && billing?.summary.available ? (
            <>
              <p className="text-sm">
                <strong>{billing.summary.totalMinutesUsed?.toLocaleString()}</strong> minutes used
                {billing.summary.includedMinutes !== null &&
                  ` of ${billing.summary.includedMinutes.toLocaleString()} included`}
                {billing.summary.totalPaidMinutesUsed !== null &&
                  billing.summary.totalPaidMinutesUsed > 0 &&
                  ` · ${billing.summary.totalPaidMinutesUsed.toLocaleString()} paid`}
              </p>
              {billing.summary.breakdown.length > 0 && (
                <ul className="mt-1 space-y-1 text-sm">
                  {billing.summary.breakdown.map((b) => (
                    <li key={b.product} className="flex justify-between gap-2">
                      <span>{b.product}</span>
                      <span className="text-base-content/60">{b.minutes.toLocaleString()} min</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-base-content/50">{billing.summary.note}</p>
            </>
          ) : (
            <>
              <p className="text-sm">
                <strong>{timing.totalMinutes.toLocaleString()}</strong> wall-clock run
                minutes across the {snap.runs.length} loaded runs.
              </p>
              <ul className="mt-1 space-y-1 text-sm">
                {timing.byWorkflow.slice(0, 5).map((t) => (
                  <li key={`${t.repo}-${t.workflowName}`} className="flex justify-between gap-2">
                    <span className="min-w-0 truncate">{t.repo} · {t.workflowName}</span>
                    <span className="text-base-content/60">{t.totalMinutes} min · {t.runs} runs</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-base-content/50">
                {isTokenOwner
                  ? billingLoading
                    ? 'Checking GitHub billing…'
                    : billing?.summary.note ??
                      'Billed minutes unavailable; showing run-time totals from loaded runs (not GitHub billed minutes — OS multipliers not applied).'
                  : 'Billed minutes need a saved token for this account; showing run-time totals from loaded runs (not GitHub billed minutes — OS multipliers not applied).'}
              </p>
            </>
          )}
        </div>
      </section>

      <section className="card mt-6 bg-base-200 shadow-sm">
        <div className="card-body p-4">
          <h2 className="card-title text-base">Success-rate trend — last 12 weeks</h2>
          <SuccessTrendChart data={trend} />
          <p className="text-xs text-base-content/50">
            Decided runs only (passed/failed; cancelled and skipped excluded).
          </p>
        </div>
      </section>

      {failing.length > 0 && (
        <section className="card mt-6 bg-base-200 shadow-sm">
          <div className="card-body p-4">
            <h2 className="card-title text-base">🔴 Currently failing</h2>
            <ul className="space-y-1 text-sm">
              {failing.map((s) => (
                <li key={`${s.repo}-${s.workflowName}`} className="flex flex-wrap items-center gap-2">
                  <StatusChip tone="error" label="failure" href={s.latestRunUrl ?? undefined}
                              title="View the failing run" />
                  <Link to={`/u/${username}/r/${s.repo}`} className="link link-hover font-medium">{s.repo}</Link>
                  <span className="min-w-0 text-base-content/70">
                    {s.workflowName}, failed {fmtAgo(s.latestRunAt)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <section className="mt-6 grid gap-3 lg:grid-cols-2">
        <div className="card bg-base-200 shadow-sm">
          <div className="card-body p-4">
            <h2 className="card-title text-base">🐢 Slowest workflows (median)</h2>
            {slowest.length === 0 ? <p className="text-sm text-base-content/60">No durations recorded.</p> : (
              <ul className="space-y-1 text-sm">
                {slowest.map((s) => (
                  <li key={`${s.repo}-${s.workflowName}`} className="flex justify-between gap-2">
                    <span className="min-w-0 truncate">{s.repo} · {s.workflowName}</span>
                    <span className="font-medium">{fmtDuration(s.medianDurationSec)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="card bg-base-200 shadow-sm">
          <div className="card-body p-4">
            <h2 className="card-title text-base">🎲 Flaky workflows</h2>
            {flaky.length === 0 ? (
              <p className="text-sm text-base-content/60">
                None detected. Flaky = both outcomes seen, 4+ decided runs, 3+ outcome flips.
              </p>
            ) : (
              <ul className="space-y-1 text-sm">
                {flaky.map((s) => (
                  <li key={`${s.repo}-${s.workflowName}`} className="flex justify-between gap-2">
                    <span className="min-w-0 truncate">{s.repo} · {s.workflowName}</span>
                    <StatusChip tone="warning" label={`${s.flips} flips`} meta={`${s.successRate}%`} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section className="mt-8">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-bold">All workflows</h2>
          <button className="btn btn-sm btn-ghost ml-auto" onClick={() => exportRunsCsv(snap)}>
            Export runs CSV
          </button>
        </div>
        <div className="mt-3 overflow-x-auto rounded-box bg-base-200 shadow-sm">
          <table className="table table-sm min-w-[640px]">
            <thead>
              <tr><th>Repo / workflow</th><th>Runs</th><th>Success</th><th>Duration</th><th>Latest</th><th>Flaky?</th></tr>
            </thead>
            <tbody>
              {stats.map((s) => <StatRow key={`${s.repo}-${s.workflowName}`} s={s} username={username} />)}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-base-content/50">
          Runs are the most recent 30 per repo for the {snap.runRepos.length} repos loaded in the snapshot.
        </p>
      </section>
    </>
  );
}

export default function ActionsPage() {
  return <UserShell>{(snap, username) => <ActionsBoard snap={snap} username={username} />}</UserShell>;
}
