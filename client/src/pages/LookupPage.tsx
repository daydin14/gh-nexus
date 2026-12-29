import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import WatchButton from '../components/WatchButton';
import { useStore } from '../stores/store';

export default function LookupPage() {
  const [username, setUsername] = useState('');
  const recents = useStore((s) => s.recents);
  const watchlist = useStore((s) => s.watchlist);
  const navigate = useNavigate();

  const go = (name: string) => {
    const trimmed = name.trim().replace(/^@/, '');
    if (trimmed) navigate(`/u/${encodeURIComponent(trimmed)}`);
  };

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col items-center px-4 py-16 text-center">
      <h1 className="text-4xl font-bold sm:text-5xl">
        gh<span className="text-primary">-</span>nexus
      </h1>
      <p className="mt-4 max-w-md text-base-content/70">
        Charts and metrics for any GitHub user — repositories, Pages sites,
        Actions runs, and deployments. Type a username. No login needed.
      </p>

      <form
        className="mt-8 flex w-full max-w-md gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          go(username);
        }}
      >
        <input
          className="input input-bordered flex-1"
          placeholder="GitHub username, e.g. octocat"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoFocus
          autoCapitalize="none"
          autoCorrect="off"
          aria-label="GitHub username"
        />
        <button type="submit" className="btn btn-primary" disabled={!username.trim()}>
          Look up
        </button>
        {username.trim() && (
          <WatchButton
            username={username.trim().replace(/^@/, '')}
            className="btn btn-outline"
          />
        )}
      </form>

      <p className="mt-4 text-sm text-base-content/60">
        Or{' '}
        <Link to="/compare" className="link link-hover font-medium">
          compare two users side by side
        </Link>
        , or open your{' '}
        <Link to="/watchlist" className="link link-hover font-medium">
          watchlist
        </Link>
        .
      </p>

      {watchlist.length > 0 && (
        <div className="mt-6">
          <p className="text-sm text-base-content/60">📌 Watchlist</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            {watchlist.map((name) => (
              <span key={name} className="inline-flex items-center gap-1">
                <button className="btn btn-sm btn-primary" onClick={() => go(name)}>
                  {name}
                </button>
                <WatchButton username={name} className="btn btn-sm btn-ghost" />
              </span>
            ))}
          </div>
        </div>
      )}

      {recents.length > 0 && (
        <div className="mt-6">
          <p className="text-sm text-base-content/60">Recent lookups</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            {recents.map((name) => (
              <span key={name} className="inline-flex items-center gap-1">
                <button className="btn btn-sm btn-outline" onClick={() => go(name)}>
                  {name}
                </button>
                <WatchButton username={name} className="btn btn-sm btn-ghost" />
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="mt-12 grid w-full gap-3 text-left sm:grid-cols-3">
        {[
          ['Deploy frequency', 'Successful deploys per week across every repo, plus shipping streak.'],
          ['CI health', 'Actions success rate, failing workflows, and per-repo status dots.'],
          ['Repo health scores', 'Recency, CI, docs, license, and issues — formula shown, no black box.'],
        ].map(([title, body]) => (
          <div key={title} className="card bg-base-200 shadow-sm">
            <div className="card-body p-4">
              <h2 className="card-title text-base">{title}</h2>
              <p className="text-sm text-base-content/70">{body}</p>
            </div>
          </div>
        ))}
      </div>

      <p className="mt-10 text-xs text-base-content/50">
        Public data via the GitHub API. Unauthenticated limit is 60 requests/hour;
        add a read-only token in Settings for 5,000/hour and private repos.
      </p>
    </main>
  );
}
