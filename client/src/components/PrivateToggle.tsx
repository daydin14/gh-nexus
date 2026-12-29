import { useStore } from '../stores/store';
import { StatusChip } from './ui';

/**
 * Eye toggle for private repositories. Only meaningful when the snapshot
 * actually contains private repos (token owner view); renders a clear
 * "Public view" indicator when private data is hidden.
 */
export default function PrivateToggle({ hasPrivate }: { hasPrivate: boolean }) {
  const showPrivate = useStore((s) => s.settings.showPrivate);
  const setShowPrivate = useStore((s) => s.setShowPrivate);
  if (!hasPrivate) return null;
  return (
    <span className="flex items-center gap-2">
      {!showPrivate && (
        <StatusChip
          tone="warning"
          label="Public view"
          title="Private repositories are hidden everywhere: charts, KPIs, boards, and exports"
        />
      )}
      <button
        className="btn btn-sm btn-outline"
        onClick={() => setShowPrivate(!showPrivate)}
        aria-pressed={showPrivate}
        title={showPrivate
          ? 'Hide private repositories everywhere (public view — safe for screensharing)'
          : 'Show private repositories again'}
      >
        {showPrivate ? '👁 Private on' : '🙈 Private off'}
      </button>
    </span>
  );
}
