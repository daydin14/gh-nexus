import { create } from 'zustand';
import { fetchSnapshot, GitHubError } from '../lib/github';
import {
  loadRecents, loadSettings, loadSnapshot, pushRecent, saveSettings, saveSnapshot,
  type Settings,
} from '../lib/storage';
import type { Snapshot } from '../lib/types';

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
}

export const useStore = create<State>((set, get) => ({
  settings: loadSettings(),
  recents: loadRecents(),
  snapshot: null,
  loading: false,
  error: null,
  staleBanner: null,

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
}));
