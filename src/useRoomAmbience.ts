import { useEffect, useRef, useState } from "react";
import { createAmbience, type AudioStatus } from "./ambienceAudio.js";
import { usePrivateStorage } from "./privateStorage.js";
import { TRACKS, trackIsOpen } from "./musicTracks.js";
import { STUDIED_KEY } from "./unlocks.js";
import { setPlaybackSession } from "./phone.js";
import { ownTrackId, readOwnTracks } from "./ownAudio.js";
import { SOUNDSCAPES, type SoundscapeId } from "./soundscapes.js";
export type RoomAudioPreference = {
  volume: number;
  muted: boolean;
  stopped: boolean;
  rain: boolean;
  rainVolume: number;
  track: string;
  /** Extra ambience layers and how loud each is. */
  mix: Partial<Record<SoundscapeId, number>>;
};
const KEY = "studyroom.ambience.v2";
const level = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1
    ? value
    : fallback;
// A saved choice must not play a room's song before that room is open on this device.
function savedStudy(storage: Pick<Storage, "getItem">): number {
  const value = Number(storage.getItem(STUDIED_KEY));
  return Number.isFinite(value) && value > 0 ? value : 0;
}
function showcaseOn(): boolean {
  try {
    return window.sessionStorage.getItem("studyroom.showcase") === "1";
  } catch {
    return false;
  }
}
export function readRoomAudioPreference(storage: Pick<Storage, "getItem">): RoomAudioPreference {
  const defaults: RoomAudioPreference = {
    volume: 0.3,
    muted: false,
    stopped: false,
    rain: false,
    rainVolume: 0.4,
    track: "terrace",
    mix: {},
  };
  try {
    const raw = storage.getItem(KEY),
      value = JSON.parse(raw ?? storage.getItem("studyroom.ambience.v1") ?? "null");
    if (!value || typeof value !== "object") return defaults;
    return {
      volume: level(value.volume, defaults.volume),
      muted: value.muted === true,
      stopped: raw !== null && value.stopped === true,
      rain: raw !== null && value.rain === true,
      rainVolume: level(value.rainVolume, defaults.rainVolume),
      track:
        TRACKS.some(
          (t) => t.id === value.track && trackIsOpen(t, savedStudy(storage), showcaseOn()),
        ) || readOwnTracks(storage).some((t) => ownTrackId(t.id) === value.track)
          ? value.track
          : defaults.track,
      mix: Object.fromEntries(
        SOUNDSCAPES.filter(({ id }) => level(value.mix?.[id], 0) > 0).map(({ id }) => [
          id,
          value.mix[id],
        ]),
      ),
    };
  } catch {
    return defaults;
  }
}
export function useRoomAmbience(locked: boolean) {
  const storage = usePrivateStorage();
  const [preference, setPreference] = useState(() => readRoomAudioPreference(storage));
  const preferenceRef = useRef(preference);
  const [status, setStatus] = useState<AudioStatus>("idle");
  const [storageError, setStorageError] = useState(false);
  const audio = useRef<ReturnType<typeof createAmbience> | null>(null);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  function getAudio() {
    if (!audio.current) {
      const controller = createAmbience();
      controller.subscribe(() => setStatus(controller.getStatus()));
      audio.current = controller;
    }
    return audio.current;
  }
  function apply(next: RoomAudioPreference) {
    const controller = getAudio();
    controller.volume(next.volume);
    controller.mute(next.muted);
    controller.rain(next.rain, next.rainVolume);
    controller.mix(next.mix);
    controller.track(next.track);
    controller.locked(lockedRef.current);
    return controller;
  }
  function save(next: RoomAudioPreference) {
    preferenceRef.current = next;
    setPreference(next);
    apply(next);
    try {
      storage.setItem(KEY, JSON.stringify(next));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }
  // Called synchronously by Continue and trusted interaction; never awaited by entry/timer.
  function prepare() {
    const next = preferenceRef.current;
    const audible =
      next.volume > 0 ||
      (next.rain && next.rainVolume > 0) ||
      Object.values(next.mix).some((value) => value > 0);
    if (!next.stopped && !next.muted && audible) {
      const controller = apply(next);
      const status = controller.getStatus();
      // A failed asset/unsupported device needs explicit Play, not a new fetch
      // and synchronous layout change on every unrelated pointer or key press.
      if (status !== "playing" && status !== "unavailable") void controller.play();
    }
  }
  useEffect(() => {
    apply(preferenceRef.current);
    prepare();
    const gesture = (event: Event) => {
      if (event.isTrusted) prepare();
    };
    document.addEventListener("pointerdown", gesture, { capture: true });
    document.addEventListener("keydown", gesture, { capture: true });
    return () => {
      document.removeEventListener("pointerdown", gesture, { capture: true });
      document.removeEventListener("keydown", gesture, { capture: true });
      audio.current?.dispose();
      audio.current = null;
    };
  }, []);
  useEffect(() => {
    audio.current?.locked(locked);
  }, [locked]);
  useEffect(() => {
    if (status !== "playing") return;
    setPlaybackSession(true);
    return () => setPlaybackSession(false);
  }, [status]);
  return {
    preference,
    status,
    storageError,
    prepare,
    change(next: Partial<RoomAudioPreference>) {
      save({ ...preferenceRef.current, ...next });
      prepare();
    },
    toggleMute() {
      const next = { ...preferenceRef.current, muted: !preferenceRef.current.muted };
      save(next);
      if (!next.muted) prepare();
    },
    play() {
      const next = { ...preferenceRef.current, stopped: false };
      save(next);
      if (!next.muted) void apply(next).play();
    },
    stop() {
      save({ ...preferenceRef.current, stopped: true });
      audio.current?.stop();
    },
  };
}
export type RoomAmbience = ReturnType<typeof useRoomAmbience>;
export function roomAudioMessage(status: AudioStatus, preference: RoomAudioPreference) {
  const name = TRACKS.find((t) => t.id === preference.track)?.name ?? "Your audio";
  if (preference.stopped) return "Room audio stopped. Press Play to start again.";
  if (preference.muted) return "Room audio muted.";
  if (status === "playing") return `${name} is playing.`;
  if (status === "loading") return "Preparing your music…";
  if (status === "unavailable")
    return "That music is unavailable. Try Play again; your timer is unaffected.";
  return "Sound is paused by your browser. Continue or press Play to try again.";
}
