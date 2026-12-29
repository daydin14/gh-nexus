import type { ReactNode } from 'react';

/** Friendly empty state — explains why a board is empty instead of blank charts. */
export function EmptyState({
  icon = '📭',
  title,
  children,
}: {
  icon?: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="card mt-6 bg-base-200 shadow-sm">
      <div className="card-body items-center px-4 py-10 text-center">
        <div className="text-4xl" aria-hidden="true">{icon}</div>
        <h2 className="card-title text-base">{title}</h2>
        {children && (
          <div className="max-w-md text-sm text-base-content/70">{children}</div>
        )}
      </div>
    </div>
  );
}

function Bar({ className }: { className: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

export function KpiSkeletonRow({ count = 4 }: { count?: number }) {
  return (
    <section
      className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4"
      role="status"
      aria-label="Loading metrics"
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-box bg-base-200 p-4 shadow-sm">
          <Bar className="h-3 w-2/3" />
          <Bar className="mt-3 h-8 w-1/2" />
          <Bar className="mt-3 h-3 w-3/4" />
        </div>
      ))}
    </section>
  );
}

export function ChartSkeleton({ label = 'Loading chart' }: { label?: string }) {
  return (
    <section className="card mt-6 bg-base-200 shadow-sm" role="status" aria-label={label}>
      <div className="card-body p-4">
        <Bar className="h-4 w-56 max-w-full" />
        <div className="mt-4 flex h-52 items-end gap-2" aria-hidden="true">
          {[35, 55, 40, 70, 50, 85, 60, 45, 75, 55, 90, 65].map((h, i) => (
            <div key={i} className="skeleton flex-1" style={{ height: `${h}%` }} />
          ))}
        </div>
        <Bar className="mt-4 h-3 w-2/3" />
      </div>
    </section>
  );
}

export function TableSkeleton({ rows = 5, label = 'Loading table' }: { rows?: number; label?: string }) {
  return (
    <div className="mt-3 rounded-box bg-base-200 p-4 shadow-sm" role="status" aria-label={label}>
      <Bar className="h-4 w-1/3" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="mt-3 flex items-center gap-3" aria-hidden="true">
          <Bar className="h-4 flex-1" />
          <Bar className="h-4 w-16 shrink-0" />
          <Bar className="hidden h-4 w-20 shrink-0 sm:block" />
          <Bar className="hidden h-4 w-14 shrink-0 md:block" />
        </div>
      ))}
    </div>
  );
}

export function CardGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div
      className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
      role="status"
      aria-label="Loading repositories"
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-box bg-base-200 p-4 shadow-sm">
          <Bar className="h-4 w-1/2" />
          <Bar className="mt-3 h-3 w-full" />
          <Bar className="mt-2 h-3 w-3/4" />
          <div className="mt-4 flex gap-2" aria-hidden="true">
            <Bar className="h-5 w-16" />
            <Bar className="h-5 w-20" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Full-page skeleton shown while a lazy route chunk / snapshot loads. */
export function BoardSkeleton({ label = 'Loading dashboard' }: { label?: string }) {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6" role="status" aria-label={label}>
      <div className="flex flex-wrap items-center gap-4">
        <div className="skeleton h-14 w-14 shrink-0 rounded-full" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <Bar className="h-6 w-64 max-w-full" />
          <Bar className="mt-2 h-3 w-80 max-w-full" />
        </div>
        <Bar className="h-8 w-20" />
      </div>
      <div className="mt-5 flex gap-4 border-b border-base-300 pb-3" aria-hidden="true">
        <Bar className="h-4 w-20" />
        <Bar className="h-4 w-16" />
        <Bar className="hidden h-4 w-36 sm:block" />
        <Bar className="hidden h-4 w-28 sm:block" />
      </div>
      <KpiSkeletonRow count={4} />
      <ChartSkeleton label={label} />
      <TableSkeleton rows={4} label={label} />
      <p className="mt-4 text-center text-sm text-base-content/60">{label}…</p>
    </main>
  );
}
