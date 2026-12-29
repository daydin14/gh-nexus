import type { Snapshot } from './types';

const SETTINGS_KEY = 'gh-nexus:settings';
const RECENTS_KEY = 'gh-nexus:recents';
const snapshotKey = (username: string) => `gh-nexus:snapshot:${username.toLowerCase()}`;

export interface Settings {
  token: string;
  theme: string;
}

export const THEMES = [
  'nexus-dark', 'nexus-light', 'dracula', 'synthwave', 'forest', 'retro', 'business', 'cupcake',
] as const;

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Settings>;
      return { token: parsed.token ?? '', theme: parsed.theme ?? 'nexus-dark' };
    }
  } catch { /* corrupted storage — fall through to defaults */ }
  return { token: '', theme: 'nexus-dark' };
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadSnapshot(username: string): Snapshot | null {
  try {
    const raw = localStorage.getItem(snapshotKey(username));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Snapshot;
    return parsed.version === 1 ? parsed : null;
  } catch {
    return null;
  }
}

export function saveSnapshot(snap: Snapshot): void {
  try {
    localStorage.setItem(snapshotKey(snap.username), JSON.stringify(snap));
  } catch {
    // Storage full (many cached users) — evict other snapshots and retry once.
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith('gh-nexus:snapshot:') && key !== snapshotKey(snap.username)) {
        localStorage.removeItem(key);
      }
    }
    try { localStorage.setItem(snapshotKey(snap.username), JSON.stringify(snap)); } catch { /* give up caching */ }
  }
}

export function cachedUsernames(): string[] {
  const names: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith('gh-nexus:snapshot:')) names.push(key.slice('gh-nexus:snapshot:'.length));
  }
  return names.sort();
}

export function clearSnapshots(): void {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key?.startsWith('gh-nexus:snapshot:')) localStorage.removeItem(key);
  }
}

export function loadRecents(): string[] {
  try {
    const raw = localStorage.getItem(RECENTS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function pushRecent(username: string): string[] {
  const recents = [username, ...loadRecents().filter((u) => u.toLowerCase() !== username.toLowerCase())].slice(0, 6);
  localStorage.setItem(RECENTS_KEY, JSON.stringify(recents));
  return recents;
}

function download(filename: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportSnapshotJson(snap: Snapshot): void {
  download(`gh-nexus-${snap.username}.json`, JSON.stringify(snap, null, 2), 'application/json');
}

export function exportReposCsv(snap: Snapshot): void {
  const esc = (v: string | number | boolean | null) => {
    const s = v === null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = 'name,language,stars,forks,open_issues,has_pages,homepage,license,pushed_at,created_at,archived,url';
  const rows = snap.repos.map((r) =>
    [r.name, r.language, r.stars, r.forks, r.openIssues, r.hasPages, r.homepage, r.license, r.pushedAt, r.createdAt, r.archived, r.htmlUrl]
      .map(esc).join(','),
  );
  download(`gh-nexus-${snap.username}-repos.csv`, [header, ...rows].join('\n'), 'text/csv');
}
