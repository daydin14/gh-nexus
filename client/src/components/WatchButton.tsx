import { useState } from 'react';
import { isWatched, WATCHLIST_CAP } from '../lib/metrics';
import { useStore } from '../stores/store';

/** Pin/unpin a username on the watchlist. Used on Lookup and dashboard headers. */
export default function WatchButton({
  username,
  className = 'btn btn-sm btn-outline',
}: {
  username: string;
  className?: string;
}) {
  const watchlist = useStore((s) => s.watchlist);
  const toggleWatch = useStore((s) => s.toggleWatch);
  const [note, setNote] = useState<string | null>(null);
  const watched = isWatched(watchlist, username);

  return (
    <span className="inline-flex items-center gap-2">
      <button
        className={`${className} ${watched ? 'btn-primary' : ''}`}
        aria-pressed={watched}
        title={watched ? `Remove @${username} from the watchlist` : `Watch @${username}`}
        onClick={() => {
          const result = toggleWatch(username);
          setNote(
            result === 'full'
              ? `Watchlist is full (${WATCHLIST_CAP} max) — remove someone first.`
              : null,
          );
        }}
      >
        {watched ? '📌 Watching' : '☆ Watch'}
      </button>
      {note && <span className="text-xs text-warning">{note}</span>}
    </span>
  );
}
