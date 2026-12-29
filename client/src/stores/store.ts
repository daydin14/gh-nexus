import { create } from 'zustand';
import {
  fetchDeploymentsBundle, fetchPrBundle, fetchRepoDetail, fetchSnapshot, GitHubError,
} from '../lib/github';
import {
  loadDeployments, loadPrBundle, loadRecents, loadRepoDetail, loadSettings,
  loadSnapshot, pushRecent, saveDeployments, savePrBundle, saveRepoDetail,
  saveSettings, saveSnapshot, type Settings,
} from '../lib/storage';
import type { DeploymentsBundle, PrBundle, RepoDetail, Snapshot } from '../lib/types';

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

  setTheme(theme) {
    const settings = { ...get().settings, theme };
    saveSettings(settings);
    document.documentElement.setAttribute('data-theme', theme);
    set({ settings });
  },

  setToken(token) {
    const settings = { ...get().settings, token: token.trim() };
    saveSettings(settings);
    set({ settings });
  },

  async loadUser(username, force = false) {
    const cached = loadSnapshot(username);
    const isFresh = cached && Date.now() - Date.parse(cached.fetchedAt) < FRESH_MS;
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
      const bundle = await fetchDeploymentsBundle(snap, get().settings.token || null);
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
    const incomplete = cached && get().settings.token && !cached.statusesComplete;
    const fresh = cached && !incomplete && Date.now() - Date.parse(cached.fetchedAt) < FRESH_MS;
    if (cached && fresh && !force) {
      set({ repoDetail: cached, repoDetailError: null });
      return;
    }
    if (cached) set({ repoDetail: cached });
    else set({ repoDetail: null });
    set({ repoDetailLoading: true, repoDetailError: null });
    try {
      const detail = await fetchRepoDetail(username, repo, get().settings.token || null);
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
}));
