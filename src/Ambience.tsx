import { roomAudioMessage, type RoomAmbience } from "./useRoomAmbience.js";
import { ORIGINAL_SOUNDTRACK_TITLE } from "./ambienceAudio.js";
export function WelcomeSound({ room }: { room: RoomAmbience }) {
  return (
    <div className="welcome-sound">
      <button aria-pressed={room.preference.muted} onClick={room.toggleMute}>
        {room.preference.muted ? "Unmute room audio" : "Mute room audio"}
      </button>
      <p role="status" className="quiet-note">
        {roomAudioMessage(room.status, room.preference, room.blocked)}
      </p>
    </div>
  );
}
export function Ambience({ room }: { room: RoomAmbience }) {
  const { preference } = room;
  return (
    <section className="ambience-panel" aria-label="Room ambience" tabIndex={-1}>
      <p className="eyebrow">ORIGINAL STUDY ROOM SOUNDTRACK</p>
      <h2>{ORIGINAL_SOUNDTRACK_TITLE}</h2>
      <p>
        An original orchestral study loop with strings, flute, oboe and piano. Add rain if you like.
      </p>
      <div className="ambience-actions">
        <button
          className="primary"
          onClick={room.play}
          disabled={room.blocked || (room.status === "playing" && !preference.stopped)}
        >
          Play room audio
        </button>
        <button onClick={room.stop} disabled={preference.stopped}>
          Stop room audio
        </button>
        <button aria-pressed={preference.muted} onClick={room.toggleMute}>
          {preference.muted ? "Unmute room audio" : "Mute room audio"}
        </button>
      </div>
      <label>
        Music volume
        <input
          type="range"
          min="0"
          max="1"
          step=".01"
          value={preference.volume}
          onChange={(e) => room.change({ volume: Number(e.target.value) })}
        />
      </label>
      <label className="storage-option">
        <input
          type="checkbox"
          checked={preference.rain}
          onChange={(e) => room.change({ rain: e.target.checked })}
        />
        Optional rain
      </label>
      <label>
        Rain volume
        <input
          type="range"
          min="0"
          max="1"
          step=".01"
          value={preference.rainVolume}
          onChange={(e) => room.change({ rainVolume: Number(e.target.value) })}
        />
      </label>
      <p role="status" className="quiet-note">
        {roomAudioMessage(room.status, preference, room.blocked)}
      </p>
      {room.storageError && (
        <p role="status">Applied for this visit; device storage is unavailable.</p>
      )}
    </section>
  );
}
