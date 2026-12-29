import { lazy, Suspense } from 'react';
import { Link, NavLink, Route, Routes, useSearchParams } from 'react-router-dom';
import { BoardSkeleton } from './components/placeholders';
import AlertsPoller from './components/AlertsPoller';
import LookupPage from './pages/LookupPage';
import SettingsPage from './pages/SettingsPage';

// Chart-heavy boards are lazy routes: the lookup landing (and Settings)
// load without Recharts; each board chunk downloads on first visit and is
// precached by the service worker afterwards.
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const ActionsPage = lazy(() => import('./pages/ActionsPage'));
const SitesPage = lazy(() => import('./pages/SitesPage'));
const PrsPage = lazy(() => import('./pages/PrsPage'));
const RepoPage = lazy(() => import('./pages/RepoPage'));
const ComparePage = lazy(() => import('./pages/ComparePage'));
const YearPage = lazy(() => import('./pages/YearPage'));
const StarredPage = lazy(() => import('./pages/StarredPage'));
const PeoplePage = lazy(() => import('./pages/PeoplePage'));
const WatchlistPage = lazy(() => import('./pages/WatchlistPage'));
import { useStore } from './stores/store';

function Home() {
  const [search] = useSearchParams();
  // Shareable deep link: /gh-nexus/?user=<username>
  if (search.get('user')) return <DashboardPage />;
  return <LookupPage />;
}

export default function App() {
  const theme = useStore((s) => s.settings.theme);
  const setTheme = useStore((s) => s.setTheme);
  const isDark = !['nexus-light', 'retro', 'cupcake'].includes(theme);

  return (
    <div className="nx-app-shell flex min-h-dvh flex-col bg-base-100 text-base-content">
      <header className="navbar sticky top-0 z-10 border-b border-base-300 bg-base-100/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center px-2">
          <Link to="/" className="btn btn-ghost text-lg font-bold">
            gh<span className="text-primary">-</span>nexus
          </Link>
          <nav className="ml-auto flex items-center gap-1">
            <NavLink to="/" className="btn btn-ghost btn-sm">Lookup</NavLink>
            <NavLink to="/compare" className="btn btn-ghost btn-sm">Compare</NavLink>
            <NavLink to="/watchlist" className="btn btn-ghost btn-sm">Watchlist</NavLink>
            <NavLink to="/settings" className="btn btn-ghost btn-sm">Settings</NavLink>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setTheme(isDark ? 'nexus-light' : 'nexus-dark')}
              aria-label="Toggle light/dark theme"
              title="Toggle light/dark (more themes in Settings)"
            >
              {isDark ? '☀️' : '🌙'}
            </button>
          </nav>
        </div>
      </header>

      <div className="flex-1">
        <Suspense fallback={<BoardSkeleton />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/u/:username" element={<DashboardPage />} />
          <Route path="/u/:username/actions" element={<ActionsPage />} />
          <Route path="/u/:username/sites" element={<SitesPage />} />
          <Route path="/u/:username/prs" element={<PrsPage />} />
          <Route path="/u/:username/r/:repo" element={<RepoPage />} />
          <Route path="/u/:username/year/:year" element={<YearPage />} />
          <Route path="/u/:username/starred" element={<StarredPage />} />
          <Route path="/u/:username/people" element={<PeoplePage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="/compare/:a" element={<ComparePage />} />
          <Route path="/compare/:a/:b" element={<ComparePage />} />
          <Route path="/watchlist" element={<WatchlistPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<LookupPage />} />
        </Routes>
        </Suspense>
      </div>

      <AlertsPoller />
      <footer className="border-t border-base-300 py-4 text-center text-xs text-base-content/50">
        gh-nexus v0.6.1 · public GitHub data, cached in your browser · no backend, no tracking
      </footer>
    </div>
  );
}
