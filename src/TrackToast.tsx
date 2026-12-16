import type { Track } from "./musicTracks.js";

/**
 * A quiet note in the corner when studying opens a room's theme song. It only offers:
 * nothing plays, and whatever the student is listening to keeps going, until they ask.
 */
export function TrackToast({
  tracks,
  onPlay,
  onClose,
}: {
  tracks: Track[];
  onPlay: (track: Track) => void;
  onClose: () => void;
}) {
  const track = tracks[0];
  if (!track) return null;
  const more = tracks.length - 1;
  return (
    <aside className="track-toast" role="status" aria-live="polite">
      <p className="eyebrow">New track unlocked</p>
      <strong>{track.name}</strong>
      <small>
        {track.style}
        {more > 0 ? ` · ${more} more in Music` : ""}
      </small>
      <div>
        <button type="button" className="primary" onClick={() => onPlay(track)}>
          Play it now
        </button>
        <button type="button" onClick={onClose}>
          Maybe later
        </button>
      </div>
    </aside>
  );
}
