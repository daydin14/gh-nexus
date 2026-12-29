import { useEffect, type ReactNode } from 'react';
import { Link, NavLink, useParams } from 'react-router-dom';
import type { Snapshot } from '../lib/types';
import { useStore } from '../stores/store';

/** Tab bar shared by all per-user pages. */
export function UserTabs({ username }: { username: string }) {
  const tab = ({ isActive }: { isActive: boolean }) =>
    `tab ${isActive ? 'tab-active font-semibold' : ''}`;
  return (
    <div role="tablist" className="tabs tabs-bordered mt-4 overflow-x-auto">
      <NavLink end to={`/u/${username}`} className={tab}>Overview</NavLink>
      <NavLink to={`/u/${username}/actions`} className={tab}>Actions</NavLink>
      <NavLink to={`/u/${username}/sites`} className={tab}>Deployments &amp; sites</NavLink>
      <NavLink to={`/u/${username}/prs`} className={tab}>Pull requests</NavLink>
    </div>
  );
}

/**
 * Loads the snapshot for :username and renders children with it, handling
 * loading / error / stale states the same way on every per-user page.
 */
export default function UserShell({
  children,
}: {
  children: (snap: Snapshot, username: string) => ReactNode;
}) {
  const params = useParams();
  const username = params.username ?? '';
  const { snapshot, loading, error, staleBanner, loadUser } = useStore();

  useEffect(() => {
    if (username) void loadUser(username);
  }, [username, loadUser]);

  const snap =
    snapshot && snapshot.username.toLowerCase() === username.toLowerCase() ? snapshot : null;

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
  if (!snap) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 text-center">
        <span className="loading loading-spinner loading-lg" />
        <p className="mt-4 text-base-content/70">Syncing {username} from GitHub…</p>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6">
      {staleBanner && <div className="alert alert-warning mb-4"><span>{staleBanner}</span></div>}
      {snap.warnings.map((w) => (
        <div key={w} className="alert alert-info mb-2 py-2 text-sm"><span>{w}</span></div>
      ))}
      <header className="flex flex-wrap items-center gap-4">
        <img src={snap.profile.avatarUrl} alt="" className="h-12 w-12 rounded-full" />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold">
            {snap.profile.name ?? snap.profile.login}{' '}
            <span className="text-sm font-normal text-base-content/60">@{snap.profile.login}</span>
          </h1>
          <p className="text-xs text-base-content/50">
            synced {new Date(snap.fetchedAt).toLocaleString()}
            {snap.authenticated ? ' · token mode' : ' · public data'}
            {snap.quota && ` · API quota ${snap.quota.remaining}/${snap.quota.limit} left`}
            {loading && ' · refreshing…'}
          </p>
        </div>
        <button
          className="btn btn-sm btn-outline"
          onClick={() => void loadUser(username, true)}
          disabled={loading}
        >
          {loading ? <span className="loading loading-spinner loading-xs" /> : 'Refresh'}
        </button>
      </header>
      <UserTabs username={snap.username} />
      {children(snap, snap.username)}
    </main>
  );
}

export function fmtDuration(sec: number | null): string {
  if (sec === null) return '—';
  if (sec < 90) return `${sec}s`;
  if (sec < 5400) return `${Math.round((sec / 60) * 10) / 10} min`;
  return `${Math.round((sec / 3600) * 10) / 10} h`;
}

export function fmtAgo(iso: string | null): string {
  if (!iso) return '—';
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}
