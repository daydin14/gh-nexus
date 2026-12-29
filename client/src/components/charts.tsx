import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { HeatmapCell, LanguageSlice, WeekBucket } from '../lib/metrics';

const LANG_COLORS = ['#2f81f7', '#3fb950', '#d29922', '#bc8cff', '#f778ba', '#39c5cf', '#f0883e', '#8b949e'];

export function DeployChart({ data }: { data: WeekBucket[] }) {
  return (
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
            innerRadius={55}
            outerRadius={85}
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
    <div className="overflow-x-auto pb-1">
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
