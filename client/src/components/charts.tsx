import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { HeatmapCell, LanguageSlice, WeekBucket } from '../lib/metrics';

const LANG_COLORS = ['#2f81f7', '#3fb950', '#d29922', '#bc8cff', '#f778ba', '#39c5cf', '#f0883e', '#8b949e'];

function ChartScroll({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[520px]">{children}</div>
    </div>
  );
}

export function DeployChart({ data }: { data: WeekBucket[] }) {
  return (
    <ChartScroll>
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
        <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
        <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
        <Tooltip />
        <Legend />
        <Bar dataKey="deploys" name="Successful deploys" fill="#3fb950" radius={[4, 4, 0, 0]} />
        <Bar dataKey="runs" name="All workflow runs" fill="#2f81f7" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
    </ChartScroll>
  );
}

export function LanguageDonut({ data }: { data: LanguageSlice[] }) {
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
              <Cell key={s.language} fill={LANG_COLORS[i % LANG_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip formatter={(value, name) => [`${Number(value ?? 0).toLocaleString()} KB`, String(name)]} />
        </PieChart>
      </ResponsiveContainer>
      <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm">
        {slices.map((s, i) => (
          <li key={s.language} className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ background: LANG_COLORS[i % LANG_COLORS.length] }} />
            {s.language} <span className="opacity-60">({s.repos})</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const HEAT_COLORS = ['var(--color-base-300)', '#0e4429', '#006d32', '#26a641', '#39d353'];

export function Heatmap({ cells }: { cells: HeatmapCell[] }) {
  // cells are oldest-first, length = weeks*7. Render column-major (weeks as columns).
  const weeks = cells.length / 7;
  return (
    <div className="overflow-x-auto pb-2">
      <div
        className="grid w-max gap-[3px]"
        style={{ gridTemplateRows: 'repeat(7, 11px)', gridAutoFlow: 'column' }}
        role="img"
        aria-label={`Activity heatmap, ${weeks} weeks`}
      >
        {cells.map((cell) => (
          <div
            key={cell.date}
            title={`${cell.date}: ${cell.count} public event${cell.count === 1 ? '' : 's'}`}
            className="h-[11px] w-[11px] rounded-[2px]"
            style={{ background: HEAT_COLORS[Math.min(cell.count, 4)] }}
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
  return (
    <ChartScroll>
    <ResponsiveContainer width="100%" height={240}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
        <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
        <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
        <YAxis yAxisId="count" allowDecimals={false} tick={{ fontSize: 11 }} />
        <YAxis yAxisId="rate" orientation="right" domain={[0, 100]} tick={{ fontSize: 11 }} unit="%" />
        <Tooltip />
        <Legend />
        <Bar yAxisId="count" dataKey="successes" name="Passed" stackId="runs" fill="#3fb950" />
        <Bar yAxisId="count" dataKey="failures" name="Failed" stackId="runs" fill="#f85149" radius={[4, 4, 0, 0]} />
        <Line yAxisId="rate" type="monotone" dataKey="rate" name="Success %" stroke="#d29922" strokeWidth={2} connectNulls />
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
          <Tooltip />
          <Legend />
          <Bar dataKey="views" name="Views" fill="#2f81f7" radius={[4, 4, 0, 0]} />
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
    <div className="overflow-x-auto pb-2">
      <div
        className="grid w-max gap-[3px]"
        style={{ gridTemplateRows: 'repeat(7, 11px)', gridAutoFlow: 'column' }}
        role="img"
        aria-label={`Contribution calendar for ${year}, ${shape.weeks} weeks`}
      >
        {shape.cells.map((cell, i) =>
          cell ? (
            <div
              key={cell.date}
              title={`${cell.date}: ${cell.count} contribution${cell.count === 1 ? '' : 's'}`}
              className="h-[11px] w-[11px] rounded-[2px]"
              style={{ background: HEAT_COLORS[contributionLevel(cell.count)] }}
            />
          ) : (
            <div key={`pad-${i}`} className="h-[11px] w-[11px]" aria-hidden="true" />
          ),
        )}
      </div>
    </div>
  );
}
