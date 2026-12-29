import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { useState } from 'react';
import type { HeatmapCell, LanguageSlice, WeekBucket } from '../lib/metrics';
import { accentHex } from '../lib/storage';
import { useStore } from '../stores/store';

/** Accent hex for chart fills (SVG attrs can't read CSS vars reliably). */
function useAccent(): string {
  return accentHex(useStore((s) => s.settings.accent));
}

/** Recharts tooltip styled to match the active theme + card style. */
const TOOLTIP_STYLE = {
  backgroundColor: 'var(--color-base-200)',
  border: '1px solid var(--color-base-300)',
  borderRadius: '0.75rem',
  color: 'var(--color-base-content)',
  fontSize: 12,
  boxShadow: '0 8px 24px -8px rgb(0 0 0 / 0.5)',
} as const;

const LANG_COLORS = ['#2f81f7', '#3fb950', '#d29922', '#bc8cff', '#f778ba', '#39c5cf', '#f0883e', '#8b949e'];

function ChartScroll({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[520px]">{children}</div>
    </div>
  );
}

export function DeployChart({ data }: { data: WeekBucket[] }) {
  const accent = useAccent();
  return (
    <ChartScroll>
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
        <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
        <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
        <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: 'var(--color-base-300)', opacity: 0.35 }} />
        <Legend />
        <Bar dataKey="deploys" name="Successful deploys" fill="#3fb950" radius={[4, 4, 0, 0]} />
        <Bar dataKey="runs" name="All workflow runs" fill={accent} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
    </ChartScroll>
  );
}

export function LanguageDonut({ data }: { data: LanguageSlice[] }) {
  const accent = useAccent();
  const colors = [accent, ...LANG_COLORS.filter((c) => c !== accent)];
  const slices = data.slice(0, 8);
  return (
    <div className="flex flex-col items-center">
      <ResponsiveContainer width="100%" height={220}>
        <PieChart>
          <Pie
            data={slices}
            dataKey="sizeKb"
            nameKey="language"
            innerRadius="55%"
            outerRadius="80%"
            paddingAngle={2}
          >
            {slices.map((s, i) => (
              <Cell key={s.language} fill={colors[i % colors.length]} />
            ))}
          </Pie>
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(value, name) => [`${Number(value ?? 0).toLocaleString()} KB`, String(name)]} />
        </PieChart>
      </ResponsiveContainer>
      <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm">
        {slices.map((s, i) => (
          <li key={s.language} className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ background: colors[i % colors.length] }} />
            {s.language} <span className="opacity-60">({s.repos})</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const HEAT_COLORS = [
  'var(--color-base-300)',
  'color-mix(in oklab, var(--nx-accent) 28%, var(--color-base-300))',
  'color-mix(in oklab, var(--nx-accent) 52%, var(--color-base-300))',
  'color-mix(in oklab, var(--nx-accent) 76%, var(--color-base-300))',
  'var(--nx-accent)',
];

/** One heat cell with a themed hover/focus tooltip (title kept for a11y). */
function HeatCell({ date, label, level }: { date: string; label: string; level: number }) {
  const [tip, setTip] = useState(false);
  return (
    <span
      className="nx-heat-wrap inline-block"
      onMouseEnter={() => setTip(true)}
      onMouseLeave={() => setTip(false)}
    >
      <span
        aria-label={`${date}: ${label}`}
        className="nx-heat-cell block h-[11px] w-[11px]"
        style={{ background: HEAT_COLORS[Math.min(level, 4)] }}
      />
      {tip && <span className="nx-heat-tip" role="tooltip">{date} · {label}</span>}
    </span>
  );
}

export function Heatmap({ cells }: { cells: HeatmapCell[] }) {
  // cells are oldest-first, length = weeks*7. Render column-major (weeks as columns).
  const weeks = cells.length / 7;
  return (
    <div className="-mt-6 overflow-x-auto pb-2 pt-8">
      <div
        className="grid w-max gap-[3px]"
        style={{ gridTemplateRows: 'repeat(7, 11px)', gridAutoFlow: 'column' }}
        role="img"
        aria-label={`Activity heatmap, ${weeks} weeks`}
      >
        {cells.map((cell) => (
          <HeatCell
            key={cell.date}
            date={cell.date}
            label={`${cell.count} public event${cell.count === 1 ? '' : 's'}`}
            level={cell.count}
          />
        ))}
      </div>
    </div>
  );
}

import { ComposedChart, Line } from 'recharts';
import type { TrendBucket } from '../lib/metrics';
import type { WorkflowRun } from '../lib/types';

export function SuccessTrendChart({ data }: { data: TrendBucket[] }) {
  const accent = useAccent();
  return (
    <ChartScroll>
    <ResponsiveContainer width="100%" height={240}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
        <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
        <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
        <YAxis yAxisId="count" allowDecimals={false} tick={{ fontSize: 11 }} />
        <YAxis yAxisId="rate" orientation="right" domain={[0, 100]} tick={{ fontSize: 11 }} unit="%" />
        <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: 'var(--color-base-300)', opacity: 0.35 }} />
        <Legend />
        <Bar yAxisId="count" dataKey="successes" name="Passed" stackId="runs" fill="#3fb950" />
        <Bar yAxisId="count" dataKey="failures" name="Failed" stackId="runs" fill="#f85149" radius={[4, 4, 0, 0]} />
        <Line yAxisId="rate" type="monotone" dataKey="rate" name="Success %" stroke={accent} strokeWidth={2} connectNulls />
      </ComposedChart>
    </ResponsiveContainer>
    </ChartScroll>
  );
}

export function RunDurationChart({ runs }: { runs: WorkflowRun[] }) {
  const data = [...runs]
    .filter((r) => r.durationSec !== null)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .slice(-40)
    .map((r) => ({
      label: `#${r.runNumber}`,
      minutes: Math.round(((r.durationSec as number) / 60) * 10) / 10,
      conclusion: r.conclusion ?? r.status,
      workflow: r.workflowName,
      date: new Date(r.createdAt).toLocaleString(),
    }));
  if (data.length === 0) return <p className="py-8 text-center text-sm text-base-content/60">No completed runs with durations yet.</p>;
  return (
    <ChartScroll>
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
        <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
        <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
        <YAxis tick={{ fontSize: 11 }} unit="m" />
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          cursor={{ fill: 'var(--color-base-300)', opacity: 0.35 }}
          formatter={(value, _name, item) => [
            `${value} min — ${(item?.payload as { workflow?: string })?.workflow ?? ''} (${(item?.payload as { conclusion?: string })?.conclusion ?? ''})`,
            'Duration',
          ]}
          labelFormatter={(_label, payload) =>
            (payload?.[0]?.payload as { date?: string })?.date ?? ''}
        />
        <Bar dataKey="minutes" name="Duration (min)" radius={[4, 4, 0, 0]}>
          {data.map((d, i) => (
            <Cell
              key={i}
              fill={d.conclusion === 'success' ? '#3fb950' : d.conclusion === 'failure' ? '#f85149' : '#8b949e'}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
    </ChartScroll>
  );
}

import type { RepoTraffic } from '../lib/types';

/** 14-day views vs clones per day for one repo (token mode). */
export function TrafficChart({ traffic }: { traffic: RepoTraffic }) {
  const accent = useAccent();
  const byDate = new Map<string, { label: string; views: number; clones: number }>();
  for (const d of traffic.views.days) {
    byDate.set(d.date, { label: d.date.slice(5), views: d.count, clones: 0 });
  }
  for (const d of traffic.clones.days) {
    const entry = byDate.get(d.date) ?? { label: d.date.slice(5), views: 0, clones: 0 };
    entry.clones = d.count;
    byDate.set(d.date, entry);
  }
  const data = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
  if (data.length === 0) {
    return <p className="py-8 text-center text-sm text-base-content/60">No traffic recorded in the last 14 days.</p>;
  }
  return (
    <ChartScroll>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
          <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
          <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: 'var(--color-base-300)', opacity: 0.35 }} />
          <Legend />
          <Bar dataKey="views" name="Views" fill={accent} radius={[4, 4, 0, 0]} />
          <Bar dataKey="clones" name="Clones" fill="#bc8cff" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </ChartScroll>
  );
}

import { contributionLevel, shapeContributionCalendar } from '../lib/metrics';
import type { ContributionDay } from '../lib/types';

/** True contribution calendar (GraphQL, token mode), Sunday-aligned weeks. */
export function ContributionHeatmap({ days, year }: { days: ContributionDay[]; year: number }) {
  const shape = shapeContributionCalendar([
    { contributionDays: days.map((d) => ({ date: d.date, contributionCount: d.count })) },
  ]);
  return (
    <div className="-mt-6 overflow-x-auto pb-2 pt-8">
      <div
        className="grid w-max gap-[3px]"
        style={{ gridTemplateRows: 'repeat(7, 11px)', gridAutoFlow: 'column' }}
        role="img"
        aria-label={`Contribution calendar for ${year}, ${shape.weeks} weeks`}
      >
        {shape.cells.map((cell, i) =>
          cell ? (
            <HeatCell
              key={cell.date}
              date={cell.date}
              label={`${cell.count} contribution${cell.count === 1 ? '' : 's'}`}
              level={contributionLevel(cell.count)}
            />
          ) : (
            <div key={`pad-${i}`} className="h-[11px] w-[11px]" aria-hidden="true" />
          ),
        )}
      </div>
    </div>
  );
}
