import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AlertsToggle from '../components/AlertsToggle';
import {
  ACCENTS, CARD_STYLES, cachedUsernames, clearSnapshots, DENSITIES, THEMES,
} from '../lib/storage';
import { useStore } from '../stores/store';

const READ_ONLY_SCOPES = [
  'Actions', 'Artifact metadata', 'Contents', 'Deployments', 'Environments',
  'Issues', 'Pages', 'Pull Requests', 'Dependabot alerts',
  'Metadata (added automatically)',
];

export default function SettingsPage() {
  const {
    settings, setTheme, setToken, setShowPrivate, setDensity, setCardStyle,
    setAccent, tokenStatus, tokenStatusLoading,
    tokenStatusError, checkToken, notifications, notificationsLoading,
    notificationsError, loadNotifications, clearAllData,
  } = useStore();
  const [tokenDraft, setTokenDraft] = useState(settings.token);
  const [saved, setSaved] = useState(false);
  const [cached, setCached] = useState(cachedUsernames());
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  useEffect(() => {
    if (settings.token) {
      void checkToken();
      void loadNotifications();
    }
  }, [settings.token, checkToken, loadNotifications]);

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
            <li>Traffic, private repos, Pages build status, and notifications unlock when you look up your own username.</li>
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

          {settings.token && (
            <div className="rounded-box bg-base-100 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <strong>Token status</strong>
                <button
                  className="btn btn-xs btn-ghost ml-auto"
                  onClick={() => void checkToken()}
                  disabled={tokenStatusLoading}
                >
                  {tokenStatusLoading ? 'checking…' : 'Re-check'}
                </button>
              </div>
              {tokenStatusError && <p className="mt-1 text-error">{tokenStatusError}</p>}
              {tokenStatus ? (
                <ul className="mt-1 space-y-1 text-base-content/70">
                  <li className="flex items-center gap-2">
                    <img src={tokenStatus.avatarUrl} alt="" className="h-5 w-5 rounded-full" />
                    Owner:{' '}
                    <a href={tokenStatus.htmlUrl} target="_blank" rel="noreferrer" className="link link-hover font-medium">
                      @{tokenStatus.owner}
                    </a>
                  </li>
                  <li>
                    Scopes:{' '}
                    {tokenStatus.scopes
                      ? tokenStatus.scopes.join(', ')
                      : 'not exposed by GitHub for fine-grained tokens — permissions are whatever you granted at creation (keep them read-only)'}
                  </li>
                  {tokenStatus.quota && (
                    <li>
                      API quota: {tokenStatus.quota.remaining.toLocaleString()} /{' '}
                      {tokenStatus.quota.limit.toLocaleString()} left
                      {tokenStatus.quota.resetAt &&
                        ` · resets ${new Date(tokenStatus.quota.resetAt).toLocaleTimeString()}`}
                    </li>
                  )}
                  <li className="text-xs text-base-content/50">
                    Checked {new Date(tokenStatus.checkedAt).toLocaleString()}. Private
                    repos, traffic, and notifications unlock only when you look up
                    @{tokenStatus.owner}.
                  </li>
                </ul>
              ) : !tokenStatusError && (
                <p className="mt-1 text-base-content/60">Verifying with GitHub…</p>
              )}
            </div>
          )}
        </div>
      </section>

      {settings.token && (
        <section className="card mt-4 bg-base-200 shadow-sm">
          <div className="card-body gap-3 p-5">
            <h2 className="card-title text-lg">
              Notifications{' '}
              {notifications && notifications.unread > 0 && (
                <span className="badge badge-primary badge-sm">{notifications.unread} unread</span>
              )}
            </h2>
            {notificationsError && <p className="text-sm text-warning">{notificationsError}</p>}
            {!notifications ? (
              <p className="text-sm text-base-content/60">
                {notificationsLoading ? 'Loading notifications…' : 'Notifications load with your token.'}
              </p>
            ) : notifications.items.length === 0 ? (
              <p className="text-sm text-base-content/60">No recent notifications. Inbox zero. 🎉</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {notifications.items.slice(0, 10).map((n) => (
                  <li key={n.id} className="flex items-baseline gap-2">
                    {n.unread && <span className="badge badge-primary badge-xs shrink-0">new</span>}
                    <span className="min-w-0 truncate">
                      <span className="font-medium">{n.repoFullName}</span> — {n.title}
                    </span>
                    <span className="ml-auto shrink-0 text-xs text-base-content/50">
                      {n.reason} · {new Date(n.updatedAt).toLocaleDateString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-base-content/50">
              Read-only summary — gh-nexus never marks notifications as read
              or writes anything to GitHub.
            </p>
          </div>
        </section>
      )}

      <section className="card mt-4 bg-base-200 shadow-sm">
        <div className="card-body gap-3 p-5">
          <h2 className="card-title text-lg">Private repositories</h2>
          <label className="flex cursor-pointer items-center justify-between gap-4">
            <span className="text-sm text-base-content/70">
              Show private repositories when the saved token owns the account
              being viewed. Turn this off for a <strong>public view</strong>:
              private repos are excluded from every chart, KPI, board, and
              export — handy for screensharing or demos. The same toggle
              (eye button) sits on the dashboard header.
            </span>
            <input
              type="checkbox"
              className="toggle toggle-primary shrink-0"
              checked={settings.showPrivate}
              onChange={(e) => setShowPrivate(e.target.checked)}
              aria-label="Show private repositories"
            />
          </label>
          <p className="text-xs text-base-content/50">
            Currently: {settings.showPrivate
              ? 'private repos shown — token-owner view, this browser only.'
              : 'public view — private repos hidden everywhere.'}
          </p>
        </div>
      </section>

      <section className="card mt-4 bg-base-200 shadow-sm">
        <div className="card-body gap-3 p-5">
          <h2 className="card-title text-lg">Watchlist &amp; failure alerts</h2>
          <p className="text-sm text-base-content/70">
            Pin accounts on the{' '}
            <Link to="/watchlist" className="link link-hover font-medium">watchlist</Link>{' '}
            to see their latest deploys and failing workflows in one place.
          </p>
          <AlertsToggle />
        </div>
      </section>

      <section className="card mt-4 bg-base-200 shadow-sm">
        <div className="card-body gap-4 p-5">
          <h2 className="card-title text-lg">Appearance</h2>
          <p className="text-sm text-base-content/70">
            Density, card style, and accent apply instantly and are
            remembered in this browser, like the theme.
          </p>
          <div>
            <h3 className="text-sm font-semibold">Density</h3>
            <div className="mt-1 flex flex-wrap gap-2" role="group" aria-label="Density">
              {DENSITIES.map((d) => (
                <button
                  key={d.id}
                  className={`btn btn-sm ${settings.density === d.id ? 'btn-primary' : 'btn-outline'}`}
                  aria-pressed={settings.density === d.id}
                  onClick={() => setDensity(d.id)}
                >
                  {d.label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-base-content/50">
              Compact tightens card padding, KPI tiles, and table rows.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold">Card style</h3>
            <div className="mt-1 flex flex-wrap gap-2" role="group" aria-label="Card style">
              {CARD_STYLES.map((c) => (
                <button
                  key={c.id}
                  className={`btn btn-sm ${settings.cardStyle === c.id ? 'btn-primary' : 'btn-outline'}`}
                  aria-pressed={settings.cardStyle === c.id}
                  onClick={() => setCardStyle(c.id)}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-base-content/50">
              Flat = border only · Elevated = soft shadow · Glass =
              translucent blur over an accent-tinted backdrop.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold">Accent color</h3>
            <div className="mt-1 flex flex-wrap gap-2" role="group" aria-label="Accent color">
              {ACCENTS.map((a) => (
                <button
                  key={a.id}
                  className={`btn btn-sm gap-2 ${settings.accent === a.id ? 'btn-primary' : 'btn-outline'}`}
                  aria-pressed={settings.accent === a.id}
                  onClick={() => setAccent(a.id)}
                >
                  <span
                    className="inline-block h-3.5 w-3.5 rounded-full border border-base-content/25"
                    style={{ background: a.hex }}
                    aria-hidden="true"
                  />
                  {a.label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-base-content/50">
              Recolors buttons, links, highlights, sparklines, and chart series.
            </p>
          </div>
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
          <div className="flex flex-wrap gap-2">
            <button
              className="btn btn-sm btn-outline btn-error"
              disabled={cached.length === 0}
              onClick={() => { clearSnapshots(); setCached([]); }}
            >
              Clear cached snapshots
            </button>
            {confirmClearAll ? (
              <>
                <button
                  className="btn btn-sm btn-error"
                  onClick={() => {
                    clearAllData();
                    setCached([]);
                    setTokenDraft('');
                    setSaved(false);
                    setConfirmClearAll(false);
                  }}
                >
                  Yes, delete token + all local data
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => setConfirmClearAll(false)}>
                  Cancel
                </button>
              </>
            ) : (
              <button
                className="btn btn-sm btn-outline btn-error"
                onClick={() => setConfirmClearAll(true)}
              >
                Clear all local data…
              </button>
            )}
          </div>
          <p className="text-xs text-base-content/50">
            “Clear all local data” removes the saved token, theme choice,
            recent lookups, the watchlist, alert settings, and every cached
            snapshot/bundle from this browser.
          </p>
        </div>
      </section>
    </main>
  );
}
