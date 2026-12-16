import { useId, useState } from "react";
import { useCopy } from "./lockInCopy.js";
import { roomAudioMessage, type RoomAmbience } from "./useRoomAmbience.js";
import { TRACKS, trackIsOpen, trackOpensAt } from "./musicTracks.js";
import { MODES } from "./modes.js";
import { amount } from "./unlocks.js";
import {
  OWN_LIMIT,
  OWN_LIST_KEY,
  OWN_MAX_BYTES,
  deleteOwnFile,
  ownTrackId,
  readOwnTracks,
  saveOwnFile,
  type OwnTrack,
} from "./ownAudio.js";
import { usePrivateStorage } from "./privateStorage.js";
import { SOUNDSCAPES, type SoundscapeId } from "./soundscapes.js";

export function WelcomeSound({ room }: { room: RoomAmbience }) {
  return (
    <div className="welcome-sound">
      <button aria-pressed={room.preference.muted} onClick={room.toggleMute}>
        {room.preference.muted ? "Unmute room audio" : "Mute room audio"}
      </button>
      <p role="status" className="quiet-note">
        {roomAudioMessage(room.status, room.preference)}
      </p>
    </div>
  );
}

export function Ambience({
  room,
  studied = 0,
  showcase = false,
}: {
  room: RoomAmbience;
  studied?: number;
  showcase?: boolean;
}) {
  const { preference } = room;
  const storage = usePrivateStorage();
  const uid = useId();
  const c = useCopy();
  const [own, setOwn] = useState(() => readOwnTracks(storage));
  const [notice, setNotice] = useState("");
  const name =
    TRACKS.find((t) => t.id === preference.track)?.name ??
    own.find((t) => ownTrackId(t.id) === preference.track)?.name ??
    "Your audio";

  // Picking music is a request to hear it, even after Stop.
  function choose(track: string) {
    room.change({ track, stopped: false });
  }
  function keep(next: OwnTrack[]) {
    setOwn(next);
    storage.setItem(OWN_LIST_KEY, JSON.stringify(next));
  }
  async function add(file: File) {
    setNotice("");
    if (!file.type.startsWith("audio/")) return setNotice("Choose an audio file, such as an MP3.");
    if (file.size > OWN_MAX_BYTES)
      return setNotice("That file is over 12 MB. Choose a shorter one.");
    if (own.length >= OWN_LIMIT)
      return setNotice(`Remove one first: ${OWN_LIMIT} files is the most.`);
    const id = crypto.randomUUID();
    try {
      await saveOwnFile(id, file);
      keep([...own, { id, name: file.name.replace(/\.[^.]+$/, "").slice(0, 80) }]);
      choose(ownTrackId(id));
    } catch {
      setNotice("This browser could not keep that file.");
    }
  }
  async function remove(track: OwnTrack) {
    if (preference.track === ownTrackId(track.id)) room.change({ track: "terrace" });
    try {
      keep(own.filter((t) => t.id !== track.id));
      await deleteOwnFile(track.id);
    } catch {
      setNotice("This browser could not remove that file.");
    }
  }
  function layer(id: SoundscapeId, value: number) {
    const mix = { ...preference.mix, [id]: value };
    if (!value) delete mix[id];
    room.change({ mix, ...(value ? { stopped: false } : {}) });
  }
  const option = (id: string, title: string, note: string) => (
    <button
      type="button"
      key={id}
      className="track-option"
      aria-pressed={preference.track === id}
      onClick={() => choose(id)}
    >
      <strong>{title}</strong>
      <small>{note}</small>
    </button>
  );

  return (
    <section className="ambience-panel" aria-label="Room ambience" tabIndex={-1}>
      <p className="eyebrow">{c("musicSummary", "Music and room sound")}</p>
      <h2>{name}</h2>
      <div className="ambience-actions">
        <button
          className="primary"
          onClick={room.play}
          disabled={room.status === "playing" && !preference.stopped}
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
      <p role="status" className="quiet-note">
        {roomAudioMessage(room.status, preference)}
      </p>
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

      <h3 id={`${uid}-music`}>Choose your music</h3>
      <div className="track-list" role="group" aria-labelledby={`${uid}-music`}>
        {TRACKS.map((track) =>
          trackIsOpen(track, studied, showcase) ? (
            option(track.id, track.name, track.style)
          ) : (
            <button
              type="button"
              key={track.id}
              className="track-option"
              disabled
              aria-label={`${track.name}, ${MODES.find((m) => m.id === track.room)?.name} theme. Opens at ${amount(trackOpensAt(track))} of study`}
            >
              <strong>{MODES.find((m) => m.id === track.room)?.name} theme</strong>
              <small>Opens at {amount(trackOpensAt(track))} of study</small>
            </button>
          ),
        )}
        {own.map((track) => option(ownTrackId(track.id), track.name, "Your file"))}
      </div>
      <div className="own-audio">
        <label htmlFor={`${uid}-file`}>Add your own audio</label>
        <input
          id={`${uid}-file`}
          type="file"
          accept="audio/*"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void add(file);
          }}
        />
        <p className="quiet-note">
          Up to 12 MB each. Your files stay in this browser and are never uploaded.
        </p>
        {own.map((track) => (
          <button type="button" key={track.id} onClick={() => void remove(track)}>
            Remove {track.name}
          </button>
        ))}
        {notice && <p role="alert">{notice}</p>}
      </div>

      <h3>Layer the room</h3>
      <div className="sound-mix">
        <div className="sound-layer">
          <label className="storage-option">
            <input
              type="checkbox"
              checked={preference.rain}
              onChange={(e) => room.change({ rain: e.target.checked })}
            />
            Optional rain
          </label>
          <input
            type="range"
            aria-label="Rain volume"
            min="0"
            max="1"
            step=".01"
            value={preference.rainVolume}
            onChange={(e) => room.change({ rainVolume: Number(e.target.value) })}
          />
        </div>
        {SOUNDSCAPES.map(({ id, name }) => (
          <div className="sound-layer" key={id}>
            <label className="storage-option">
              <input
                type="checkbox"
                checked={!!preference.mix[id]}
                onChange={(e) => layer(id, e.target.checked ? 0.4 : 0)}
              />
              {name}
            </label>
            <input
              type="range"
              aria-label={`${name} volume`}
              min="0"
              max="1"
              step=".01"
              disabled={!preference.mix[id]}
              value={preference.mix[id] ?? 0.4}
              onChange={(e) => layer(id, Number(e.target.value))}
            />
          </div>
        ))}
      </div>
      {room.storageError && (
        <p role="status">Applied for this visit; device storage is unavailable.</p>
      )}
    </section>
  );
}
