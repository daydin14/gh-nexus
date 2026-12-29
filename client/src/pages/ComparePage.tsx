import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DeployChart, LanguageDonut } from '../components/charts';
import { BoardSkeleton, EmptyState } from '../components/placeholders';
import PrivateToggle from '../components/PrivateToggle';
import {
  applyPrivateVisibility, compareStats, compareWinner, type CompareStats,
} from '../lib/metrics';
import type { Snapshot } from '../lib/types';
import { useStore } from '../stores/store';

function SideHeader({ snap, publicView }: { snap: Snapshot; publicView: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <img src={snap.profile.avatarUrl} alt="" className="h-14 w-14 rounded-full" />
      <div className="min-w-0">
        <Link to={`/u/${snap.username}`} className="link link-hover break-words text-xl font-bold">
          {snap.profile.name ?? snap.profile.login}
        </Link>
        <p className="text-sm text-base-content/60">
          @{snap.profile.login}
          {snap.includesPrivate && !publicView ? ' · incl. private repos (this browser only)' : ''}
          {publicView ? ' · public view' : ''}
        </p>
      </div>
    </div>
  );
}

interface Row {
  label: string;
  a: number | null;
  b: number | null;
  format: (v: number | null) => string;
  higherBetter?: boolean;
}

function CompareTable({ a, b }: { a: CompareStats; b: CompareStats }) {
  const num = (v: number | null) => (v === null ? '—' : v.toLocaleString());
  const rows: Row[] = [
    { label: 'Repositories', a: a.repos, b: b.repos, format: num },
    { label: 'Total stars', a: a.stars, b: b.stars, format: num },
    { label: 'Followers', a: a.followers, b: b.followers, format: num },
    { label: 'Deploys / 30d', a: a.deploys30, b: b.deploys30, format: num },
    { label: 'CI success', a: a.ciSuccess, b: b.ciSuccess, format: (v) => (v === null ? '—' : `${v}%`) },
    { label: 'Shipping streak (days)', a: a.streak, b: b.streak, format: num },
    {
      label: 'Median run (min)',
      a: a.medianRunSec === null ? null : Math.round((a.medianRunSec / 60) * 10) / 10,
      b: b.medianRunSec === null ? null : Math.round((b.medianRunSec / 60) * 10) / 10,
      format: num,
      higherBetter: false,
    },
    { label: 'Years on GitHub', a: a.accountYears, b: b.accountYears, format: num },
  ];
  const cell = (row: Row, side: 'a' | 'b') => {
    const winner = compareWinner(row.a, row.b, row.higherBetter ?? true);
    const isWinner = winner === side;
    return (
      <td className={isWinner ? 'font-bold text-success' : ''}>
        {row.format(side === 'a' ? row.a : row.b)}
        {isWinner ? ' 🏆' : ''}
      </td>
    );
  };
  return (
    <div className="overflow-x-auto rounded-box bg-base-200 shadow-sm">
      <table className="table min-w-[520px]">
        <thead>
          <tr>
            <th>Metric</th>
            <th>@{a.username}</th>
            <th>@{b.username}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <td className="text-base-content/70">{row.label}</td>
              {cell(row, 'a')}
              {cell(row, 'b')}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ComparePage() {
  const params = useParams();
  const navigate = useNavigate();
  const a = (params.a ?? '').trim();
  const b = (params.b ?? '').trim();
  const { compare, loadCompare, settings } = useStore();
  const [draftA, setDraftA] = useState(a);
  const [draftB, setDraftB] = useState(b);

  useEffect(() => { setDraftA(a); setDraftB(b); }, [a, b]);
  useEffect(() => {
    if (a && b) void loadCompare(a, b);
  }, [a, b, loadCompare]);

  const now = useMemo(() => new Date(), [compare.a?.fetchedAt, compare.b?.fetchedAt]);
  const showPrivate = settings.showPrivate;
  // Private data only ever appears for the token owner's own side
  // (fetchSnapshot enforces that), and only while the toggle is on.
  const snapA = compare.a ? applyPrivateVisibility(compare.a, showPrivate) : null;
  const snapB = compare.b ? applyPrivateVisibility(compare.b, showPrivate) : null;
  const hasPrivate = Boolean(
    compare.a?.repos.some((r) => r.private) || compare.b?.repos.some((r) => r.private),
  );
  const statsA = snapA ? compareStats(snapA, now) : null;
  const statsB = snapB ? compareStats(snapB, now) : null;

  const go = () => {
    const x = draftA.trim().replace(/^@/, '');
    const y = draftB.trim().replace(/^@/, '');
    if (x && y) navigate(`/compare/${encodeURIComponent(x)}/${encodeURIComponent(y)}`);
  };

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Compare</h1>
        <PrivateToggle hasPrivate={hasPrivate} />
      </div>
      <form
        className="mt-4 flex flex-wrap items-center gap-2"
        onSubmit={(e) => { e.preventDefault(); go(); }}
      >
        <input
          className="input input-bordered input-sm w-44"
          placeholder="First username"
          value={draftA}
          onChange={(e) => setDraftA(e.target.value)}
          autoCapitalize="none" autoCorrect="off" aria-label="First username"
        />
        <span className="font-bold text-base-content/50">vs</span>
        <input
          className="input input-bordered input-sm w-44"
          placeholder="Second username"
          value={draftB}
          onChange={(e) => setDraftB(e.target.value)}
          autoCapitalize="none" autoCorrect="off" aria-label="Second username"
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={!draftA.trim() || !draftB.trim()}>
          Compare
        </button>
      </form>

      {!a || !b ? (
        <EmptyState icon="⚖️" title="Pick two usernames">
          <p>
            Compare repositories, stars, deploy frequency, CI success, and
            shipping streak side by side. The URL is shareable — anyone
            opening it sees public data only.
          </p>
        </EmptyState>
      ) : compare.loading && !snapA ? (
        <BoardSkeleton label={`Syncing ${a} and ${b} from GitHub`} />
      ) : compare.error ? (
        <div className="alert alert-error mt-6"><span>{compare.error}</span></div>
      ) : snapA && snapB && statsA && statsB ? (
        <>
          <section className="mt-6 grid gap-4 md:grid-cols-2">
            <SideHeader snap={snapA} publicView={hasPrivate && !showPrivate} />
            <SideHeader snap={snapB} publicView={hasPrivate && !showPrivate} />
          </section>
          <section className="mt-6">
            <CompareTable a={statsA} b={statsB} />
            <p className="mt-2 text-xs text-base-content/50">
              🏆 marks the higher value (lower for median run time). Private
              repositories count only on the token owner's own side and only
              while the private toggle is on — the other side is always
              public data, and shared links show public data to everyone else.
            </p>
          </section>
          <section className="mt-6 grid gap-3 lg:grid-cols-2">
            {[{ snap: snapA, stats: statsA }, { snap: snapB, stats: statsB }].map(({ snap, stats }) => (
              <div key={snap.username} className="card bg-base-200 shadow-sm">
                <div className="card-body p-4">
                  <h2 className="card-title text-base">@{snap.username} — deploys, last 12 weeks</h2>
                  {snap.runs.length === 0 ? (
                    <p className="py-8 text-center text-sm text-base-content/60">
                      No workflow runs loaded for this user.
                    </p>
                  ) : (
                    <DeployChart data={stats.freq} />
                  )}
                  <h3 className="mt-2 text-sm font-semibold">Languages (by repo size)</h3>
                  {stats.languages.length === 0 ? (
                    <p className="py-4 text-center text-sm text-base-content/60">No language data.</p>
                  ) : (
                    <LanguageDonut data={stats.languages} />
                  )}
                </div>
              </div>
            ))}
          </section>
          <p className="mt-6 text-xs text-base-content/50">
            Share this comparison:{' '}
            <code className="break-all">
              {`${window.location.origin}/gh-nexus/compare/${snapA.username}/${snapB.username}`}
            </code>
          </p>
        </>
      ) : null}
    </main>
  );
}
