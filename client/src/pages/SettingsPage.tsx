import { useState } from 'react';
import { cachedUsernames, clearSnapshots, THEMES } from '../lib/storage';
import { useStore } from '../stores/store';

const READ_ONLY_SCOPES = [
  'Actions', 'Artifact metadata', 'Contents', 'Deployments', 'Environments',
  'Issues', 'Pages', 'Pull Requests', 'Metadata (added automatically)',
];

export default function SettingsPage() {
  const { settings, setTheme, setToken } = useStore();
  const [tokenDraft, setTokenDraft] = useState(settings.token);
  const [saved, setSaved] = useState(false);
  const [cached, setCached] = useState(cachedUsernames());

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-8">
      <h1 className="text-3xl font-bold">Settings</h1>

      <section className="card mt-6 bg-base-200 shadow-sm">
        <div className="card-body gap-3 p-5">
          <h2 className="card-title text-lg">GitHub token (optional)</h2>
          <p className="text-sm text-base-content/70">
            Without a token, gh-nexus reads public data at 60 API requests/hour.
            A read-only fine-grained personal access token raises that to 5,000/hour
            and unlocks your private repos. The token is stored only in this
            browser's localStorage and sent only to api.github.com — never to any
            other server, and it should never be pasted into chat.
          </p>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-base-content/70">
            <li>GitHub → Settings → Developer settings → Fine-grained personal access tokens → Generate new token</li>
            <li>Name it <code>gh-nexus</code>; pick an expiration (90 days is sane)</li>
            <li>Repository access: all repositories, or just the ones you want here</li>
            <li>
              Permissions — <strong>read-only only</strong>:
              <span className="mt-1 flex flex-wrap gap-1">
                {READ_ONLY_SCOPES.map((s) => (
                  <span key={s} className="badge badge-outline badge-sm">{s}: Read</span>
                ))}
              </span>
            </li>
            <li>Do not grant Secrets, Variables, Webhooks, or any write permission — a dashboard only ever looks.</li>
          </ol>
          <div className="flex gap-2">
            <input
              type="password"
              className="input input-bordered flex-1"
              placeholder="github_pat_…"
              value={tokenDraft}
              onChange={(e) => { setTokenDraft(e.target.value); setSaved(false); }}
              autoComplete="off"
              aria-label="GitHub personal access token"
            />
            <button
              className="btn btn-primary"
              onClick={() => { setToken(tokenDraft); setSaved(true); }}
            >
              Save
            </button>
            {settings.token && (
              <button
                className="btn btn-ghost"
                onClick={() => { setToken(''); setTokenDraft(''); setSaved(false); }}
              >
                Remove
              </button>
            )}
          </div>
          {saved && <p className="text-sm text-success">Token saved in this browser.</p>}
          {settings.token && !saved && <p className="text-sm text-base-content/60">A token is saved in this browser.</p>}
        </div>
      </section>

      <section className="card mt-4 bg-base-200 shadow-sm">
        <div className="card-body gap-3 p-5">
          <h2 className="card-title text-lg">Theme</h2>
          <div className="flex flex-wrap gap-2">
            {THEMES.map((theme) => (
              <button
                key={theme}
                className={`btn btn-sm ${settings.theme === theme ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setTheme(theme)}
              >
                {theme}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="card mt-4 bg-base-200 shadow-sm">
        <div className="card-body gap-3 p-5">
          <h2 className="card-title text-lg">Cached dashboards</h2>
          <p className="text-sm text-base-content/70">
            Snapshots are cached in this browser so repeat views don't spend API quota.
            {cached.length > 0 ? ` Cached: ${cached.join(', ')}.` : ' Nothing cached yet.'}
          </p>
          <div>
            <button
              className="btn btn-sm btn-outline btn-error"
              disabled={cached.length === 0}
              onClick={() => { clearSnapshots(); setCached([]); }}
            >
              Clear cached snapshots
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
