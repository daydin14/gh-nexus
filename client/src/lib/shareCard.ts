import {
  ciSuccessRate, deploysInLastDays, languageBreakdown, shippingStreak, totalStars,
} from './metrics';
import type { Snapshot } from './types';

/**
 * Client-side PNG share card drawn on a canvas — no external services.
 * Callers pass a visibility-filtered snapshot, so public view produces a
 * public-stats card. Avatar loads with CORS (GitHub avatars allow it);
 * any failure falls back to initials.
 */

const W = 1200;
const H = 630;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const LANG_COLORS = ['#6366f1', '#8b5cf6', '#06b6d4', '#22c55e', '#f59e0b', '#ec4899', '#94a3b8'];

export async function downloadShareCard(snap: Snapshot, publicView: boolean): Promise<void> {
  const now = new Date();
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');

  // Background + accent bar
  ctx.fillStyle = '#0d1117';
  ctx.fillRect(0, 0, W, H);
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, '#6366f1');
  grad.addColorStop(0.55, '#8b5cf6');
  grad.addColorStop(1, '#a855f7');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 10);

  const { profile } = snap;
  // Avatar (CORS) or initials fallback
  const avatar = await loadImage(profile.avatarUrl);
  const ax = 72;
  const ay = 72;
  const as = 150;
  ctx.save();
  ctx.beginPath();
  ctx.arc(ax + as / 2, ay + as / 2, as / 2, 0, Math.PI * 2);
  ctx.clip();
  if (avatar) {
    ctx.drawImage(avatar, ax, ay, as, as);
  } else {
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(ax, ay, as, as);
    ctx.fillStyle = '#e5e7eb';
    ctx.font = 'bold 64px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const initials = (profile.name ?? profile.login)
      .split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('');
    ctx.fillText(initials || '?', ax + as / 2, ay + as / 2 + 2);
  }
  ctx.restore();

  // Name / handle
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#f9fafb';
  ctx.font = 'bold 56px system-ui, sans-serif';
  ctx.fillText(profile.name ?? profile.login, 256, 140, W - 330);
  ctx.fillStyle = '#9ca3af';
  ctx.font = '34px system-ui, sans-serif';
  ctx.fillText(`@${profile.login} · on GitHub since ${new Date(profile.createdAt).getFullYear()}`, 256, 192, W - 330);
  if (publicView) {
    ctx.font = '26px system-ui, sans-serif';
    ctx.fillStyle = '#6b7280';
    ctx.fillText('Public stats only', 256, 232);
  }

  // KPI tiles
  const ci = ciSuccessRate(snap.runs);
  const kpis: [string, string][] = [
    ['Repositories', String(snap.repos.length)],
    ['Total stars', String(totalStars(snap.repos))],
    ['Deploys / 30d', String(deploysInLastDays(snap.runs, 30, now))],
    ['CI success', ci === null ? '—' : `${ci}%`],
    ['Shipping streak', `${shippingStreak(snap.events, snap.runs, now)}d`],
    ['Followers', String(profile.followers)],
  ];
  const tileW = (W - 144 - 5 * 16) / 6;
  kpis.forEach(([label, value], i) => {
    const x = 72 + i * (tileW + 16);
    const y = 300;
    ctx.fillStyle = '#161b22';
    roundRect(ctx, x, y, tileW, 120, 16);
    ctx.fill();
    ctx.fillStyle = '#f9fafb';
    ctx.font = 'bold 40px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(value, x + tileW / 2, y + 58, tileW - 12);
    ctx.fillStyle = '#9ca3af';
    ctx.font = '21px system-ui, sans-serif';
    ctx.fillText(label, x + tileW / 2, y + 94, tileW - 12);
  });

  // Language bar
  const langs = languageBreakdown(snap.repos).slice(0, 6);
  const totalSize = langs.reduce((s, l) => s + l.sizeKb, 0);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9ca3af';
  ctx.font = '26px system-ui, sans-serif';
  ctx.fillText('Languages by repo size', 72, 486);
  if (langs.length && totalSize > 0) {
    let x = 72;
    const barW = W - 144;
    langs.forEach((l, i) => {
      const w = Math.max(6, (l.sizeKb / totalSize) * barW);
      ctx.fillStyle = LANG_COLORS[i % LANG_COLORS.length];
      ctx.fillRect(x, 506, Math.min(w, 72 + barW - x), 26);
      x += w;
    });
    ctx.font = '24px system-ui, sans-serif';
    let lx = 72;
    langs.forEach((l, i) => {
      const label = `${l.language} ${Math.round((l.sizeKb / totalSize) * 100)}%`;
      ctx.fillStyle = LANG_COLORS[i % LANG_COLORS.length];
      ctx.fillRect(lx, 552, 18, 18);
      ctx.fillStyle = '#e5e7eb';
      ctx.fillText(label, lx + 26, 568);
      lx += 26 + ctx.measureText(label).width + 34;
    });
  } else {
    ctx.fillStyle = '#6b7280';
    ctx.fillText('No language data yet', 72, 530);
  }

  ctx.fillStyle = '#6b7280';
  ctx.font = '24px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('gh-nexus', W - 72, H - 36);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not render the share card PNG.');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `gh-nexus-${profile.login}.png`;
  a.click();
  URL.revokeObjectURL(url);
}
