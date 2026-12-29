import type { ReactNode } from 'react';
import { sparklineSegments } from '../lib/metrics';
import type { WorkflowRun } from '../lib/types';

/**
 * Polish 2 shared UI: status chips, KPI tiles with sparklines/deltas, and
 * the health-score ring. Styling lives in index.css (.nx-chip, .stat rules)
 * so density/card-style/accent settings apply everywhere at once.
 */

export type ChipTone = 'success' | 'error' | 'warning' | 'info' | 'neutral';

export function StatusChip({
  tone,
  label,
  meta,
  pulse = false,
  href,
  title,
}: {
  tone: ChipTone;
  label: string;
  /** Monospace suffix, e.g. a duration. */
  meta?: string;
  /** Pulsing dot for in-progress states (reduced-motion respected in CSS). */
  pulse?: boolean;
  href?: string;
  title?: string;
}) {
  const className = `nx-chip nx-chip-${tone}`;
  const inner = (
    <>
      <span className={`nx-chip-dot${pulse ? ' nx-chip-dot-pulse' : ''}`} aria-hidden="true" />
      <span className="truncate">{label}</span>
      {meta && <span className="nx-chip-meta">{meta}</span>}
    </>
  );
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className={className} title={title}>
      {inner}
    </a>
  ) : (
    <span className={className} title={title}>{inner}</span>
  );
}

function fmtChipDuration(sec: number | null | undefined): string | undefined {
  if (sec === null || sec === undefined) return undefined;
  if (sec < 90) return `${sec}s`;
  if (sec < 5400) return `${Math.round((sec / 60) * 10) / 10}m`;
  return `${Math.round((sec / 3600) * 10) / 10}h`;
}

/** Tone/pulse for a workflow run status+conclusion pair. */
export function runTone(run: Pick<WorkflowRun, 'status' | 'conclusion'>): {
  tone: ChipTone; pulse: boolean;
} {
  if (run.status !== 'completed') return { tone: 'warning', pulse: true };
  if (run.conclusion === 'success') return { tone: 'success', pulse: false };
  if (run.conclusion === 'failure') return { tone: 'error', pulse: false };
  return { tone: 'neutral', pulse: false };
}

/** CI chip for a repo's latest run (repo cards, repo detail). */
export function CiChip({ run }: { run: WorkflowRun | undefined }) {
  if (!run) {
    return <StatusChip tone="neutral" label="no CI data" title="No workflow runs loaded" />;
  }
  const { tone, pulse } = runTone(run);
  const state = run.conclusion ?? run.status.replace('_', ' ');
  return (
    <StatusChip
      tone={tone}
      pulse={pulse}
      label={`CI ${state}`}
      meta={fmtChipDuration(run.durationSec)}
      href={run.htmlUrl}
      title={`${run.workflowName} #${run.runNumber}: ${state}`}
    />
  );
}

/** Chip for a deployment / Pages-build state string. */
export function StateChip({
  state,
  durationSec,
  title,
}: {
  state: string | null;
  durationSec?: number | null;
  title?: string;
}) {
  if (!state) return <StatusChip tone="neutral" label="unknown" title={title} />;
  const tone: ChipTone =
    state === 'success' || state === 'built' ? 'success'
    : state === 'failure' || state === 'error' || state === 'errored' ? 'error'
    : state === 'inactive' ? 'neutral'
    : 'warning';
  const pulse = ['in_progress', 'queued', 'pending', 'building'].includes(state);
  return (
    <StatusChip
      tone={tone}
      pulse={pulse}
      label={state.replace('_', ' ')}
      meta={fmtChipDuration(durationSec)}
      title={title}
    />
  );
}

/** Tiny inline SVG sparkline; nulls render as gaps. Renders nothing when
 *  there are fewer than two points (graceful no-sparkline fallback). */
export function Sparkline({
  values,
  label,
}: {
  values: (number | null)[];
  label: string;
}) {
  const segments = sparklineSegments(values, 72, 24, 2);
  if (segments.length === 0) return null;
  return (
    <svg
      width="72" height="24" viewBox="0 0 72 24" role="img" aria-label={label}
      className="shrink-0"
    >
      {segments.map((points, i) => (
        <polyline
          key={i}
          points={points}
          fill="none"
          stroke="var(--nx-accent)"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

export interface KpiDelta {
  /** Signed display text, e.g. "+3" or "-4pp". */
  text: string;
  direction: 'up' | 'down' | 'flat';
  /** Tooltip explaining the comparison window. */
  title: string;
  /** True when down is good (e.g. failing count) — flips the color. */
  invert?: boolean;
}

export function KpiTile({
  icon,
  label,
  value,
  sub,
  spark,
  sparkLabel,
  delta,
  valueClassName = '',
}: {
  icon?: string;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  spark?: (number | null)[];
  sparkLabel?: string;
  delta?: KpiDelta;
  valueClassName?: string;
}) {
  const deltaTone = !delta || delta.direction === 'flat'
    ? 'flat'
    : (delta.direction === 'up') !== Boolean(delta.invert) ? 'up' : 'down';
  return (
    <div className="stat nx-kpi rounded-box bg-base-200 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="stat-title">
          {icon && <span aria-hidden="true">{icon} </span>}
          {label}
        </div>
        {delta && (
          <span className={`nx-kpi-delta nx-kpi-delta-${deltaTone}`} title={delta.title}>
            {delta.direction === 'up' ? '▲' : delta.direction === 'down' ? '▼' : '—'} {delta.text}
          </span>
        )}
      </div>
      <div className={`stat-value text-2xl sm:text-3xl ${valueClassName}`}>{value}</div>
      {(sub || spark) && (
        <div className="flex items-end justify-between gap-2">
          <div
            className="stat-desc min-w-0 flex-1"
            title={typeof sub === 'string' ? sub : undefined}
          >
            {sub}
          </div>
          {spark && <Sparkline values={spark} label={sparkLabel ?? `${label} trend`} />}
        </div>
      )}
    </div>
  );
}

/** Health score as a radial ring (0–100) with the number in the middle. */
export function HealthRing({ score, size = 40 }: { score: number; size?: number }) {
  const stroke = 4;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, score));
  const color =
    score >= 75 ? 'var(--color-success)'
    : score >= 50 ? 'var(--color-warning)'
    : 'var(--color-error)';
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Health score ${score} of 100`}
      title="Health score — formula at the bottom of this page"
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke="color-mix(in oklab, var(--color-base-content) 15%, transparent)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped / 100)}
        />
      </svg>
      <span className="absolute text-[11px] font-bold tabular-nums">{score}</span>
    </span>
  );
}
