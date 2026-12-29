import { create } from 'zustand';
import {
  fetchAlertsBundle, fetchBilling, fetchContributionCalendar,
  fetchDeploymentsBundle, fetchGists, fetchNotifications, fetchPeople,
  fetchPrBundle, fetchReleasesBundle, fetchRepoDetail, fetchSnapshot,
  fetchStarred, fetchTokenStatus, fetchTrafficBundle, GitHubError,
} from '../lib/github';
import { applyPrivateVisibility, tokenOwnerMatches } from '../lib/metrics';
import {
  clearAllLocalData, loadAlerts, loadBilling, loadCalendar, loadDeployments,
  loadGists, loadNotifications, loadPeople, loadPrBundle, loadRecents,
  loadReleases, loadRepoDetail, loadSettings, loadSnapshot, loadStarred,
  loadTraffic, pushRecent, saveAlerts, saveBilling, saveCalendar,
  saveDeployments, saveGists, saveNotifications, savePeople, savePrBundle,
  saveReleases, saveRepoDetail, saveSettings, saveSnapshot, saveStarred,
  saveTraffic, type Settings,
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

  setTheme(theme) {
    const settings = { ...get().settings, theme };
    saveSettings(settings);
    document.documentElement.setAttribute('data-theme', theme);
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
    const settings = { token: '', theme: get().settings.theme, showPrivate: true };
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
}));
