import { create } from 'zustand';
import {
  fetchAlertsBundle, fetchBilling, fetchContributionCalendar,
  fetchDeploymentsBundle, fetchGists, fetchNotifications, fetchPeople,
  fetchPrBundle, fetchReleasesBundle, fetchRepoDetail, fetchSnapshot,
  fetchStarred, fetchTokenStatus, fetchTrafficBundle, GitHubError,
} from '../lib/github';
import {
  addToWatchlist, ALERTS_PER_POLL_CAP, ALERT_POLL_INTERVAL_MS,
  applyPrivateVisibility, failureAlerts, isWatched, mergeSeenFailureIds,
  newFailures, removeFromWatchlist, tokenOwnerMatches,
} from '../lib/metrics';
import {
  notifyFailure, notifyFailureSummary, type AlertToast,
} from '../lib/alerts';
import {
  clearAllLocalData, loadAlerts, loadBilling, loadCalendar, loadDeployments,
  loadGists, loadNotifications, loadPeople, loadPrBundle, loadRecents,
  loadReleases, loadRepoDetail, loadSettings, loadSnapshot, loadStarred,
  loadLastAlertCheck, loadSeenFailureIds, loadTraffic, loadWatchlist,
  pushRecent, saveAlerts, saveBilling, saveCalendar, saveLastAlertCheck,
  saveSeenFailureIds, saveWatchlist,
  saveDeployments, saveGists, saveNotifications, savePeople, savePrBundle,
  saveReleases, saveRepoDetail, saveSettings, saveSnapshot, saveStarred,
  saveTraffic, applyAppearance, type CardStyle, type Density, type Settings,
} from '../lib/storage';
import type {
  AlertsBundle, BillingBundle, ContributionCalendar, DeploymentsBundle,
  GistsBundle, NotificationsBundle, PeopleBundle, PrBundle, ReleasesBundle,
  RepoDetail, Snapshot, StarredBundle, TokenStatus, TrafficBundle,
} from '../lib/types';

const FRESH_MS = 15 * 60 * 1000;

interface State {
  settings: Settings;
  recents: string[];
  snapshot: Snapshot | null;
  loading: boolean;
  error: string | null;
  /** Set when showing a cached snapshot because a refresh failed. */
  staleBanner: string | null;
  setTheme: (theme: string) => void;
  setToken: (token: string) => void;
  setShowPrivate: (show: boolean) => void;
  setDensity: (density: Density) => void;
  setCardStyle: (cardStyle: CardStyle) => void;
  setAccent: (accent: string) => void;
  /* Phase 4 compare mode */
  compare: { a: Snapshot | null; b: Snapshot | null; loading: boolean; error: string | null };
  loadCompare: (a: string, b: string) => Promise<void>;
  loadUser: (username: string, force?: boolean) => Promise<void>;
  /* Phase 2 lazy bundles */
  deployments: DeploymentsBundle | null;
  deploymentsLoading: boolean;
  deploymentsError: string | null;
  loadDeploymentsFor: (username: string, force?: boolean) => Promise<void>;
  prBundle: PrBundle | null;
  prLoading: boolean;
  prError: string | null;
  loadPrsFor: (username: string, force?: boolean) => Promise<void>;
  repoDetail: RepoDetail | null;
  repoDetailLoading: boolean;
  repoDetailError: string | null;
  loadRepoDetailFor: (username: string, repo: string, force?: boolean) => Promise<void>;
  /* Phase 3 token power-ups */
  tokenStatus: TokenStatus | null;
  tokenStatusLoading: boolean;
  tokenStatusError: string | null;
  checkToken: () => Promise<void>;
  traffic: TrafficBundle | null;
  trafficLoading: boolean;
  trafficError: string | null;
  loadTrafficFor: (username: string, force?: boolean) => Promise<void>;
  notifications: NotificationsBundle | null;
  notificationsLoading: boolean;
  notificationsError: string | null;
  loadNotifications: (force?: boolean) => Promise<void>;
  billing: BillingBundle | null;
  billingLoading: boolean;
  loadBillingFor: (username: string, force?: boolean) => Promise<void>;
  /* Phase 5 */
  gists: GistsBundle | null;
  gistsLoading: boolean;
  gistsError: string | null;
  loadGistsFor: (username: string, force?: boolean) => Promise<void>;
  starred: StarredBundle | null;
  starredLoading: boolean;
  starredError: string | null;
  loadStarredFor: (username: string, force?: boolean) => Promise<void>;
  people: PeopleBundle | null;
  peopleLoading: boolean;
  peopleError: string | null;
  loadPeopleFor: (username: string, force?: boolean) => Promise<void>;
  calendar: ContributionCalendar | null;
  calendarLoading: boolean;
  calendarError: string | null;
  loadCalendarFor: (username: string, year: number, force?: boolean) => Promise<void>;
  alerts: AlertsBundle | null;
  alertsLoading: boolean;
  alertsError: string | null;
  loadAlertsFor: (username: string, force?: boolean) => Promise<void>;
  releases: ReleasesBundle | null;
  releasesLoading: boolean;
  releasesError: string | null;
  loadReleasesFor: (username: string, force?: boolean) => Promise<void>;
  /* Phase 6 watchlist + failure alerts */
  watchlist: string[];
  /** Snapshots by lowercased username, for watchlist cards. */
  watchSnapshots: Record<string, Snapshot>;
  watchLoading: Record<string, boolean>;
  watchErrors: Record<string, string>;
  /** Returns 'added' | 'removed' | 'full' | 'invalid' for UI feedback. */
  toggleWatch: (username: string) => 'added' | 'removed' | 'full' | 'invalid';
  /** Load cards from cache; fetch only accounts with no usable snapshot. */
  loadWatchlist: () => Promise<void>;
  /** Refresh stale accounts (all of them when forceAll). Sequential, quota-aware. */
  refreshWatchlist: (forceAll?: boolean) => Promise<void>;
  refreshWatched: (username: string) => Promise<void>;
  setFailureAlerts: (enabled: boolean) => void;
  lastAlertCheck: string | null;
  alertToasts: AlertToast[];
  dismissToast: (id: string) => void;
  /** One poll cycle; gating (enabled/visible/interval) lives in shouldPoll. */
  pollFailures: () => Promise<void>;
  clearAllData: () => void;
}

export const useStore = create<State>((set, get) => ({
  settings: loadSettings(),
  recents: loadRecents(),
  snapshot: null,
  loading: false,
  error: null,
  staleBanner: null,
  deployments: null,
  deploymentsLoading: false,
  deploymentsError: null,
  prBundle: null,
  prLoading: false,
  prError: null,
  repoDetail: null,
  repoDetailLoading: false,
  repoDetailError: null,
  tokenStatus: null,
  tokenStatusLoading: false,
  tokenStatusError: null,
  traffic: null,
  trafficLoading: false,
  trafficError: null,
  notifications: null,
  notificationsLoading: false,
  notificationsError: null,
  billing: null,
  billingLoading: false,
  gists: null,
  gistsLoading: false,
  gistsError: null,
  starred: null,
  starredLoading: false,
  starredError: null,
  people: null,
  peopleLoading: false,
  peopleError: null,
  calendar: null,
  calendarLoading: false,
  calendarError: null,
  alerts: null,
  alertsLoading: false,
  alertsError: null,
  releases: null,
  releasesLoading: false,
  releasesError: null,
  compare: { a: null, b: null, loading: false, error: null },
  watchlist: loadWatchlist(),
  watchSnapshots: {},
  watchLoading: {},
  watchErrors: {},
  lastAlertCheck: loadLastAlertCheck(),
  alertToasts: [],

  setTheme(theme) {
    const settings = { ...get().settings, theme };
    saveSettings(settings);
    applyAppearance(settings);
    set({ settings });
  },

  setDensity(density) {
    const settings = { ...get().settings, density };
    saveSettings(settings);
    applyAppearance(settings);
    set({ settings });
  },

  setCardStyle(cardStyle) {
    const settings = { ...get().settings, cardStyle };
    saveSettings(settings);
    applyAppearance(settings);
    set({ settings });
  },

  setAccent(accent) {
    const settings = { ...get().settings, accent };
    saveSettings(settings);
    applyAppearance(settings);
    set({ settings });
  },

  setToken(token) {
    const settings = { ...get().settings, token: token.trim() };
    saveSettings(settings);
    // Token-bound state must not survive a token change/removal.
    set({
      settings, tokenStatus: null, tokenStatusError: null,
      notifications: null, notificationsError: null, traffic: null, billing: null,
      gists: null, gistsError: null, calendar: null, calendarError: null,
      alerts: null, alertsError: null,
    });
  },

  setShowPrivate(show) {
    const settings = { ...get().settings, showPrivate: show };
    saveSettings(settings);
    set({ settings });
  },

  async loadCompare(a, b) {
    set({ compare: { a: null, b: null, loading: true, error: null } });
    const loadOne = async (username: string): Promise<Snapshot> => {
      let cached = loadSnapshot(username);
      if (cached?.includesPrivate && !get().settings.token) cached = null;
      const authStale = cached && Boolean(get().settings.token) !== cached.authenticated;
      if (cached && !authStale && Date.now() - Date.parse(cached.fetchedAt) < FRESH_MS) {
        return cached;
      }
      try {
        const snap = await fetchSnapshot(username, get().settings.token || null);
        saveSnapshot(snap);
        return snap;
      } catch (err) {
        if (cached) return cached;
        throw err;
      }
    };
    try {
      const [snapA, snapB] = await Promise.all([loadOne(a), loadOne(b)]);
      set({ compare: { a: snapA, b: snapB, loading: false, error: null } });
    } catch (err) {
      set({
        compare: {
          a: null, b: null, loading: false,
          error: err instanceof GitHubError ? err.message : 'Could not load one of those users.',
        },
      });
    }
  },

  clearAllData() {
    clearAllLocalData();
    const prev = get().settings;
    const settings = {
      token: '', theme: prev.theme, showPrivate: true, failureAlerts: false,
      density: prev.density, cardStyle: prev.cardStyle, accent: prev.accent,
    };
    saveSettings(settings);
    set({
      settings, recents: [], snapshot: null, error: null, staleBanner: null,
      deployments: null, prBundle: null, repoDetail: null,
      tokenStatus: null, tokenStatusError: null, traffic: null, trafficError: null,
      notifications: null, notificationsError: null, billing: null,
      gists: null, gistsError: null, starred: null, starredError: null,
      people: null, peopleError: null, calendar: null, calendarError: null,
      alerts: null, alertsError: null, releases: null, releasesError: null,
      compare: { a: null, b: null, loading: false, error: null },
  watchlist: loadWatchlist(),
  watchSnapshots: {},
  watchLoading: {},
  watchErrors: {},
  lastAlertCheck: loadLastAlertCheck(),
  alertToasts: [],
    });
  },

  async loadUser(username, force = false) {
    let cached = loadSnapshot(username);
    // A snapshot containing private repos must never be shown without the
    // token that unlocked it; a public snapshot should refresh once a
    // token is saved so private repos can merge in.
    if (cached?.includesPrivate && !get().settings.token) cached = null;
    const authStale = cached && Boolean(get().settings.token) !== cached.authenticated;
    const isFresh = cached && !authStale && Date.now() - Date.parse(cached.fetchedAt) < FRESH_MS;
    if (cached && isFresh && !force) {
      set({ snapshot: cached, error: null, staleBanner: null, loading: false });
      return;
    }
    if (cached) {
      // Show cached data immediately while refreshing.
      set({ snapshot: cached, loading: true, error: null, staleBanner: null });
    } else {
      set({ snapshot: null, loading: true, error: null, staleBanner: null });
    }
    try {
      const snap = await fetchSnapshot(username, get().settings.token || null);
      saveSnapshot(snap);
      set({
        snapshot: snap,
        loading: false,
        error: null,
        staleBanner: null,
        recents: pushRecent(snap.username),
      });
    } catch (err) {
      const message = err instanceof GitHubError ? err.message : 'Something went wrong loading that user.';
      if (cached) {
        set({
          loading: false,
          staleBanner: `Refresh failed — showing cached data from ${new Date(cached.fetchedAt).toLocaleString()}. ${message}`,
        });
      } else {
        set({ loading: false, error: message });
      }
    }
  },

  async loadDeploymentsFor(username, force = false) {
    const snap = get().snapshot;
    if (!snap || snap.username.toLowerCase() !== username.toLowerCase()) return;
    const cached = loadDeployments(username);
    // A bundle cached without a token only has latest-per-environment
    // statuses; once a token is saved, refetch for complete statuses.
    const incomplete = cached && get().settings.token && !cached.statusesComplete;
    const fresh = cached && !incomplete && Date.now() - Date.parse(cached.fetchedAt) < FRESH_MS;
    if (cached && fresh && !force) {
      set({ deployments: cached, deploymentsError: null });
      return;
    }
    if (cached) set({ deployments: cached });
    set({ deploymentsLoading: true, deploymentsError: null });
    try {
      const bundle = await fetchDeploymentsBundle(applyPrivateVisibility(snap, get().settings.showPrivate), get().settings.token || null);
      saveDeployments(bundle);
      set({ deployments: bundle, deploymentsLoading: false });
    } catch (err) {
      const message = err instanceof GitHubError ? err.message : 'Could not load deployments.';
      set({
        deploymentsLoading: false,
        deploymentsError: cached
          ? `Refresh failed — showing cached deployments from ${new Date(cached.fetchedAt).toLocaleString()}. ${message}`
          : message,
      });
    }
  },

  async loadPrsFor(username, force = false) {
    const cached = loadPrBundle(username);
    // Search API limit is tight — cache PR stats for an hour.
    const fresh = cached && Date.now() - Date.parse(cached.fetchedAt) < 60 * 60 * 1000;
    if (cached && fresh && !force) {
      set({ prBundle: cached, prError: null });
      return;
    }
    if (cached) set({ prBundle: cached });
    set({ prLoading: true, prError: null });
    try {
      const bundle = await fetchPrBundle(username, get().settings.token || null);
      savePrBundle(bundle);
      set({ prBundle: bundle, prLoading: false });
    } catch (err) {
      const message = err instanceof GitHubError ? err.message : 'Could not load pull requests.';
      set({
        prLoading: false,
        prError: cached
          ? `Refresh failed — showing cached PR data from ${new Date(cached.fetchedAt).toLocaleString()}. ${message}`
          : message,
      });
    }
  },

  async loadRepoDetailFor(username, repo, force = false) {
    const cached = loadRepoDetail(username, repo);
    const snap = get().snapshot;
    const isOwner = Boolean(
      snap && snap.username.toLowerCase() === username.toLowerCase() &&
      tokenOwnerMatches(snap.tokenOwner, username),
    );
    const incomplete = cached && (
      (get().settings.token && !cached.statusesComplete) ||
      cached.releases === undefined ||
      (isOwner && get().settings.showPrivate && cached.alerts === undefined)
    );
    const fresh = cached && !incomplete && Date.now() - Date.parse(cached.fetchedAt) < FRESH_MS;
    if (cached && fresh && !force) {
      set({ repoDetail: cached, repoDetailError: null });
      return;
    }
    if (cached) set({ repoDetail: cached });
    else set({ repoDetail: null });
    set({ repoDetailLoading: true, repoDetailError: null });
    try {
      const detail = await fetchRepoDetail(username, repo, get().settings.token || null, {
        includeAlerts: isOwner && get().settings.showPrivate,
      });
      saveRepoDetail(detail);
      set({ repoDetail: detail, repoDetailLoading: false });
    } catch (err) {
      const message = err instanceof GitHubError ? err.message : 'Could not load repo detail.';
      set({
        repoDetailLoading: false,
        repoDetailError: cached
          ? `Refresh failed — showing cached detail from ${new Date(cached.fetchedAt).toLocaleString()}. ${message}`
          : message,
      });
    }
  },

  async checkToken() {
    const token = get().settings.token;
    if (!token) { set({ tokenStatus: null, tokenStatusError: null }); return; }
    set({ tokenStatusLoading: true, tokenStatusError: null });
    try {
      const status = await fetchTokenStatus(token);
      set({ tokenStatus: status, tokenStatusLoading: false });
    } catch (err) {
      set({
        tokenStatus: null, tokenStatusLoading: false,
        tokenStatusError: err instanceof GitHubError ? err.message : 'Could not verify the token.',
      });
    }
  },

  async loadTrafficFor(username, force = false) {
    const snap = get().snapshot;
    const token = get().settings.token;
    if (!snap || !token || snap.username.toLowerCase() !== username.toLowerCase()) return;
    if (!tokenOwnerMatches(snap.tokenOwner, username)) return;
    const cached = loadTraffic(username);
    const fresh = cached && Date.now() - Date.parse(cached.fetchedAt) < FRESH_MS;
    if (cached && fresh && !force) { set({ traffic: cached, trafficError: null }); return; }
    if (cached) set({ traffic: cached });
    set({ trafficLoading: true, trafficError: null });
    try {
      const bundle = await fetchTrafficBundle(applyPrivateVisibility(snap, get().settings.showPrivate), token);
      saveTraffic(bundle);
      set({ traffic: bundle, trafficLoading: false });
    } catch (err) {
      const message = err instanceof GitHubError ? err.message : 'Could not load traffic.';
      set({
        trafficLoading: false,
        trafficError: cached
          ? `Refresh failed — showing cached traffic from ${new Date(cached.fetchedAt).toLocaleString()}. ${message}`
          : message,
      });
    }
  },

  async loadNotifications(force = false) {
    const token = get().settings.token;
    if (!token) return;
    const cached = loadNotifications();
    const fresh = cached && Date.now() - Date.parse(cached.fetchedAt) < FRESH_MS;
    if (cached && fresh && !force) { set({ notifications: cached, notificationsError: null }); return; }
    if (cached) set({ notifications: cached });
    set({ notificationsLoading: true, notificationsError: null });
    try {
      const bundle = await fetchNotifications(token);
      saveNotifications(bundle);
      set({ notifications: bundle, notificationsLoading: false });
    } catch (err) {
      const message = err instanceof GitHubError ? err.message : 'Could not load notifications.';
      set({
        notificationsLoading: false,
        notificationsError: cached
          ? `Refresh failed — showing cached notifications. ${message}`
          : message,
      });
    }
  },

  async loadBillingFor(username, force = false) {
    const token = get().settings.token;
    if (!token) return;
    const cached = loadBilling(username);
    const fresh = cached && Date.now() - Date.parse(cached.fetchedAt) < 60 * 60 * 1000;
    if (cached && fresh && !force) { set({ billing: cached }); return; }
    if (cached) set({ billing: cached });
    set({ billingLoading: true });
    try {
      const bundle = await fetchBilling(username, token);
      saveBilling(bundle);
      set({ billing: bundle, billingLoading: false });
    } catch {
      // Billing is best-effort; the Actions page shows run-time totals.
      set({ billingLoading: false });
    }
  },

  /* ---------------- Phase 5 loaders ---------------- */

  async loadGistsFor(username, force = false) {
    const snap = get().snapshot;
    const isOwner = Boolean(
      snap && snap.username.toLowerCase() === username.toLowerCase() &&
      tokenOwnerMatches(snap.tokenOwner, username),
    );
    const includeSecret = isOwner && get().settings.showPrivate;
    const cached = loadGists(username);
    // A public-only cache must refresh once secret gists are allowed, and a
    // secret-bearing cache must never be shown in public view.
    const usable = cached && (get().settings.showPrivate || !cached.includesSecret) ? cached : null;
    const incomplete = usable && includeSecret && !usable.includesSecret;
    const fresh = usable && !incomplete && Date.now() - Date.parse(usable.fetchedAt) < FRESH_MS;
    if (usable && fresh && !force) { set({ gists: usable, gistsError: null }); return; }
    if (usable) set({ gists: usable });
    set({ gistsLoading: true, gistsError: null });
    try {
      const bundle = await fetchGists(username, get().settings.token || null, includeSecret);
      saveGists(bundle);
      set({ gists: bundle, gistsLoading: false });
    } catch (err) {
      const message = err instanceof GitHubError ? err.message : 'Could not load gists.';
      set({
        gistsLoading: false,
        gistsError: usable ? `Refresh failed — showing cached gists. ${message}` : message,
      });
    }
  },

  async loadStarredFor(username, force = false) {
    const cached = loadStarred(username);
    const fresh = cached && Date.now() - Date.parse(cached.fetchedAt) < FRESH_MS;
    if (cached && fresh && !force) { set({ starred: cached, starredError: null }); return; }
    if (cached) set({ starred: cached });
    set({ starredLoading: true, starredError: null });
    try {
      const bundle = await fetchStarred(username, get().settings.token || null);
      saveStarred(bundle);
      set({ starred: bundle, starredLoading: false });
    } catch (err) {
      const message = err instanceof GitHubError ? err.message : 'Could not load starred repos.';
      set({
        starredLoading: false,
        starredError: cached ? `Refresh failed — showing cached starred repos. ${message}` : message,
      });
    }
  },

  async loadPeopleFor(username, force = false) {
    const cached = loadPeople(username);
    const fresh = cached && Date.now() - Date.parse(cached.fetchedAt) < FRESH_MS;
    if (cached && fresh && !force) { set({ people: cached, peopleError: null }); return; }
    if (cached) set({ people: cached });
    set({ peopleLoading: true, peopleError: null });
    try {
      const bundle = await fetchPeople(username, get().settings.token || null);
      savePeople(bundle);
      set({ people: bundle, peopleLoading: false });
    } catch (err) {
      const message = err instanceof GitHubError ? err.message : 'Could not load followers.';
      set({
        peopleLoading: false,
        peopleError: cached ? `Refresh failed — showing cached people. ${message}` : message,
      });
    }
  },

  async loadCalendarFor(username, year, force = false) {
    const token = get().settings.token;
    if (!token) {
      set({ calendar: null, calendarError: 'The contribution calendar needs a saved token (GitHub GraphQL has no unauthenticated access).' });
      return;
    }
    const cached = loadCalendar(username, year);
    const fresh = cached && Date.now() - Date.parse(cached.fetchedAt) < FRESH_MS;
    if (cached && fresh && !force) { set({ calendar: cached, calendarError: null }); return; }
    if (cached) set({ calendar: cached });
    set({ calendarLoading: true, calendarError: null });
    try {
      const calendar = await fetchContributionCalendar(username, year, token);
      saveCalendar(calendar);
      set({ calendar, calendarLoading: false });
    } catch (err) {
      const message = err instanceof GitHubError ? err.message : 'Could not load the contribution calendar.';
      set({
        calendarLoading: false,
        calendarError: cached ? `Refresh failed — showing cached calendar. ${message}` : message,
      });
    }
  },

  async loadAlertsFor(username, force = false) {
    const snap = get().snapshot;
    const token = get().settings.token;
    if (!snap || !token || snap.username.toLowerCase() !== username.toLowerCase()) return;
    if (!tokenOwnerMatches(snap.tokenOwner, username)) return;
    const cached = loadAlerts(username);
    const fresh = cached && Date.now() - Date.parse(cached.fetchedAt) < FRESH_MS;
    if (cached && fresh && !force) { set({ alerts: cached, alertsError: null }); return; }
    if (cached) set({ alerts: cached });
    set({ alertsLoading: true, alertsError: null });
    try {
      const bundle = await fetchAlertsBundle(
        applyPrivateVisibility(snap, get().settings.showPrivate), token,
      );
      saveAlerts(bundle);
      set({ alerts: bundle, alertsLoading: false });
    } catch (err) {
      const message = err instanceof GitHubError ? err.message : 'Could not load security alerts.';
      set({
        alertsLoading: false,
        alertsError: cached ? `Refresh failed — showing cached alerts. ${message}` : message,
      });
    }
  },

  async loadReleasesFor(username, force = false) {
    const snap = get().snapshot;
    if (!snap || snap.username.toLowerCase() !== username.toLowerCase()) return;
    const cached = loadReleases(username);
    const fresh = cached && Date.now() - Date.parse(cached.fetchedAt) < FRESH_MS;
    if (cached && fresh && !force) { set({ releases: cached, releasesError: null }); return; }
    if (cached) set({ releases: cached });
    set({ releasesLoading: true, releasesError: null });
    try {
      const bundle = await fetchReleasesBundle(
        applyPrivateVisibility(snap, get().settings.showPrivate),
        get().settings.token || null,
      );
      saveReleases(bundle);
      set({ releases: bundle, releasesLoading: false });
    } catch (err) {
      const message = err instanceof GitHubError ? err.message : 'Could not load releases.';
      set({
        releasesLoading: false,
        releasesError: cached ? `Refresh failed — showing cached releases. ${message}` : message,
      });
    }
  },

  /* ---------------- Phase 6: watchlist + failure alerts ---------------- */

  toggleWatch(username) {
    const list = get().watchlist;
    if (isWatched(list, username)) {
      const next = removeFromWatchlist(list, username);
      saveWatchlist(next);
      set({ watchlist: next });
      return 'removed';
    }
    const result = addToWatchlist(list, username);
    if (result.status === 'added') {
      saveWatchlist(result.list);
      set({ watchlist: result.list });
      void get().loadWatchlist();
      return 'added';
    }
    return result.status === 'full' ? 'full' : 'invalid';
  },

  async loadWatchlist() {
    for (const username of get().watchlist) {
      const key = username.toLowerCase();
      if (get().watchSnapshots[key] || get().watchLoading[key]) continue;
      let cached = loadSnapshot(username);
      if (cached?.includesPrivate && !get().settings.token) cached = null;
      if (cached) {
        set((st) => ({ watchSnapshots: { ...st.watchSnapshots, [key]: cached as Snapshot } }));
      } else {
        await get().refreshWatched(username);
      }
    }
  },

  async refreshWatchlist(forceAll = false) {
    for (const username of get().watchlist) {
      const snap = get().watchSnapshots[username.toLowerCase()];
      const stale = !snap || Date.now() - Date.parse(snap.fetchedAt) >= FRESH_MS;
      if (forceAll || stale) await get().refreshWatched(username);
    }
  },

  async refreshWatched(username) {
    const key = username.toLowerCase();
    if (get().watchLoading[key]) return;
    set((st) => ({ watchLoading: { ...st.watchLoading, [key]: true } }));
    try {
      const snap = await fetchSnapshot(username, get().settings.token || null);
      saveSnapshot(snap);
      set((st) => {
        const watchErrors = { ...st.watchErrors };
        delete watchErrors[key];
        return {
          watchSnapshots: { ...st.watchSnapshots, [key]: snap },
          watchLoading: { ...st.watchLoading, [key]: false },
          watchErrors,
        };
      });
    } catch (err) {
      const message = err instanceof GitHubError ? err.message : 'Could not refresh that account.';
      set((st) => ({
        watchLoading: { ...st.watchLoading, [key]: false },
        watchErrors: {
          ...st.watchErrors,
          [key]: st.watchSnapshots[key]
            ? `Refresh failed — showing cached data. ${message}`
            : message,
        },
      }));
    }
  },

  setFailureAlerts(enabled) {
    const settings = { ...get().settings, failureAlerts: enabled };
    saveSettings(settings);
    set({ settings });
    // Enabling seeds the seen set on the first poll (no alert flood for
    // failures that already happened); see pollFailures.
    if (enabled) void get().pollFailures();
  },

  dismissToast(id) {
    set((st) => ({ alertToasts: st.alertToasts.filter((t) => t.id !== id) }));
  },

  async pollFailures() {
    const { settings, watchlist, lastAlertCheck } = get();
    if (!settings.failureAlerts || watchlist.length === 0) return;
    // Refresh accounts whose snapshot is older than the poll interval so
    // new failures can actually appear; sequential to respect quota.
    for (const username of watchlist) {
      const snap = get().watchSnapshots[username.toLowerCase()]
        ?? loadSnapshot(username);
      const age = snap ? Date.now() - Date.parse(snap.fetchedAt) : Infinity;
      if (age >= ALERT_POLL_INTERVAL_MS) {
        await get().refreshWatched(username);
      } else if (snap && !get().watchSnapshots[username.toLowerCase()]) {
        const usable = snap.includesPrivate && !settings.token ? null : snap;
        if (usable) {
          set((st) => ({
            watchSnapshots: { ...st.watchSnapshots, [username.toLowerCase()]: usable },
          }));
        }
      }
    }
    const snapshots = watchlist
      .map((u) => get().watchSnapshots[u.toLowerCase()])
      .filter((s): s is Snapshot => Boolean(s))
      .map((s) => applyPrivateVisibility(s, settings.showPrivate));
    const seen = loadSeenFailureIds();
    const now = new Date();
    const firstCheck = lastAlertCheck === null;
    if (!firstCheck) {
      // Grace window: a run created just before the last check may only
      // have finished (failed) after it; dedupe by run id prevents repeats.
      const sinceMs = Date.parse(lastAlertCheck) - 10 * 60 * 1000;
      const fresh = newFailures(snapshots, seen, sinceMs, now);
      const toasts: AlertToast[] = [];
      for (const alert of fresh.slice(0, ALERTS_PER_POLL_CAP)) {
        if (!notifyFailure(alert)) {
          toasts.push({
            id: `run-${alert.runId}`,
            title: `❌ ${alert.repo} — ${alert.workflowName} failed`,
            body: `@${alert.username} · ${new Date(alert.createdAt).toLocaleString()}`,
            url: alert.htmlUrl,
          });
        }
      }
      const extra = fresh.length - ALERTS_PER_POLL_CAP;
      if (extra > 0 && !notifyFailureSummary(extra)) {
        toasts.push({
          id: `summary-${now.getTime()}`,
          title: `❌ ${extra} more workflow failures`,
          body: 'Open the watchlist to see them all.',
          url: null,
        });
      }
      if (toasts.length) {
        set((st) => ({ alertToasts: [...st.alertToasts, ...toasts].slice(-6) }));
      }
    }
    // Every observed failure becomes "seen" — including on the first check,
    // which is what makes enabling alerts flood-free.
    saveSeenFailureIds(
      mergeSeenFailureIds(seen, failureAlerts(snapshots).map((a) => a.runId)),
    );
    const checkedAt = now.toISOString();
    saveLastAlertCheck(checkedAt);
    set({ lastAlertCheck: checkedAt });
  },
}));
