import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import UserShell from '../components/UserShell';
import { EmptyState, KpiSkeletonRow, TableSkeleton } from '../components/placeholders';
import { splitPeople } from '../lib/metrics';
import type { Person, Snapshot } from '../lib/types';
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

function PersonGrid({ people, emptyText }: { people: Person[]; emptyText: string }) {
  if (people.length === 0) {
    return <p className="py-4 text-sm text-base-content/60">{emptyText}</p>;
  }
  return (
    <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {people.map((p) => (
        <li key={p.login} className="flex items-center gap-2 rounded-box bg-base-100 px-3 py-2">
          <img src={p.avatarUrl} alt="" className="h-8 w-8 shrink-0 rounded-full" loading="lazy" />
          <span className="min-w-0 flex-1 truncate">
            <a href={p.htmlUrl} target="_blank" rel="noreferrer" className="link link-hover font-medium">
              {p.login}
            </a>
            {p.type !== 'User' && (
              <span className="badge badge-ghost badge-sm ml-2">{p.type}</span>
            )}
          </span>
          <Link to={`/u/${p.login}`} className="btn btn-xs btn-ghost shrink-0" title={`Open ${p.login} in gh-nexus`}>
            Dashboard
          </Link>
        </li>
      ))}
    </ul>
  );
}

type PeopleTab = 'mutuals' | 'followers' | 'following';

function PeopleBoard({ snap, username }: { snap: Snapshot; username: string }) {
  const { people, peopleLoading, peopleError, loadPeopleFor } = useStore();
  const [tab, setTab] = useState<PeopleTab>('mutuals');
  const [filter, setFilter] = useState('');

  useEffect(() => {
    void loadPeopleFor(username);
  }, [username, loadPeopleFor]);

  const bundle =
    people && people.username.toLowerCase() === username.toLowerCase() ? people : null;
  const split = useMemo(
    () => (bundle ? splitPeople(bundle.followers, bundle.following) : null),
    [bundle],
  );
  const lists: Record<PeopleTab, Person[]> = split
    ? {
        mutuals: split.mutuals,
        followers: split.followersOnly,
        following: split.followingOnly,
      }
    : { mutuals: [], followers: [], following: [] };
  const visible = useMemo(() => {
    const text = filter.trim().toLowerCase();
    return text
      ? lists[tab].filter((p) => p.login.toLowerCase().includes(text))
      : lists[tab];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [split, tab, filter]);

  const tabBtn = (key: PeopleTab, label: string, count: number) => (
    <button
      className={`btn btn-sm ${tab === key ? 'btn-primary' : 'btn-ghost'}`}
      onClick={() => setTab(key)}
      aria-pressed={tab === key}
    >
      {label} ({count})
    </button>
  );

  return (
    <>
      {peopleError && <div className="alert alert-warning mt-4"><span>{peopleError}</span></div>}
      {bundle?.warnings.map((w) => (
        <div key={w} className="alert alert-info mt-2 py-2 text-sm"><span>{w}</span></div>
      ))}

      {peopleLoading && !bundle ? (
        <>
          <KpiSkeletonRow count={4} />
          <TableSkeleton rows={6} label="Loading followers and following" />
        </>
      ) : !bundle || !split ? (
        <p className="mt-8 text-base-content/70">
          Followers could not be loaded.
          {snap.authenticated ? '' : ' Without a token the limit is 60 requests/hour — adding one in Settings helps.'}{' '}
          <button className="btn btn-sm btn-outline" onClick={() => void loadPeopleFor(username, true)}>
            Retry
          </button>
        </p>
      ) : bundle.followers.length === 0 && bundle.following.length === 0 ? (
        <EmptyState icon="👥" title="No followers or following yet">
          <p>
            {username} has no public followers and follows nobody yet.
            Mutuals and one-way follows appear here as that changes.
          </p>
        </EmptyState>
      ) : (
        <>
          <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Followers" value={String(snap.profile.followers)}
                 sub={bundle.followers.length < snap.profile.followers
                   ? `${bundle.followers.length} loaded`
                   : 'all loaded'} />
            <Kpi label="Following" value={String(snap.profile.following)}
                 sub={bundle.following.length < snap.profile.following
                   ? `${bundle.following.length} loaded`
                   : 'all loaded'} />
            <Kpi label="Mutuals" value={String(split.mutuals.length)}
                 sub="follow each other (loaded lists)" />
            <Kpi label="One-way" value={String(split.followersOnly.length + split.followingOnly.length)}
                 sub={`${split.followersOnly.length} not followed back · ${split.followingOnly.length} not following back`} />
          </section>

          <section className="mt-8">
            <div className="flex flex-wrap items-center gap-2">
              <div className="join" role="group" aria-label="People lists">
                {tabBtn('mutuals', 'Mutuals', split.mutuals.length)}
                {tabBtn('followers', 'Followers only', split.followersOnly.length)}
                {tabBtn('following', 'Following only', split.followingOnly.length)}
              </div>
              <input
                className="input input-bordered input-sm w-full min-w-36 flex-1 sm:ml-auto sm:w-52 sm:flex-none"
                placeholder="Filter by login…"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                aria-label="Filter people"
              />
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => void loadPeopleFor(username, true)}
                disabled={peopleLoading}
              >
                {peopleLoading ? <span className="loading loading-spinner loading-xs" /> : 'Refresh'}
              </button>
            </div>

            <div className="card mt-3 bg-base-200 shadow-sm">
              <div className="card-body p-4">
                <PersonGrid
                  people={visible}
                  emptyText={
                    filter
                      ? `Nobody in this list matches “${filter}”.`
                      : tab === 'mutuals'
                        ? 'No mutual follows in the loaded lists.'
                        : tab === 'followers'
                          ? 'Every loaded follower is followed back.'
                          : 'Every loaded account followed follows back.'
                  }
                />
              </div>
            </div>
            <p className="mt-2 text-xs text-base-content/50">
              Lists load up to 300 followers and 300 following; mutuals are
              computed within the loaded lists. GitHub's list endpoints do not
              include follower counts, so people are shown in GitHub's order
              rather than ranked — open a dashboard to see their stats.
            </p>
          </section>
        </>
      )}
    </>
  );
}

export default function PeoplePage() {
  return <UserShell>{(snap, username) => <PeopleBoard snap={snap} username={username} />}</UserShell>;
}
