import { ORIGINAL_SOUNDTRACK_URL, TRACKS, compose, type Score } from "./musicTracks.js";
import { loadOwnFile } from "./ownAudio.js";
import { createAmbienceGraph } from "./rain.js";
import { soundscape, type SoundscapeId } from "./soundscapes.js";
import { RATE } from "./synth.js";
export { ORIGINAL_SOUNDTRACK_TITLE, ORIGINAL_SOUNDTRACK_URL } from "./musicTracks.js";
export { createAmbienceGraph } from "./rain.js";

function toBuffer(context: BaseAudioContext, data: Float32Array) {
  const buffer = context.createBuffer(1, data.length, RATE);
  buffer.getChannelData(0).set(data);
  return buffer;
}
// Writing a loop takes a second or two, so it happens off the main thread where it can.
function composeAway(score: Score): Promise<Float32Array> {
  if (typeof Worker === "undefined") return compose(score);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./composeWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => {
      worker.terminate();
      resolve(data as Float32Array);
    };
    worker.onerror = () => {
      worker.terminate();
      reject(Error("Music could not be prepared"));
    };
    worker.postMessage(score);
  });
}
async function loadTrack(id: string, context: BaseAudioContext, signal: AbortSignal) {
  if (id.startsWith("own:")) return context.decodeAudioData(await loadOwnFile(id.slice(4)));
  const score = TRACKS.find((track) => track.id === id)?.score;
  if (score) return toBuffer(context, await composeAway(score));
  const response = await fetch(ORIGINAL_SOUNDTRACK_URL, { signal });
  if (!response.ok) throw Error("Soundtrack unavailable");
  return context.decodeAudioData(await response.arrayBuffer());
}
export type AudioStatus = "idle" | "loading" | "playing" | "suspended" | "unavailable";
export function createAmbience(factory = () => new AudioContext()) {
  let context: AudioContext | null = null;
  let music: AudioBufferSourceNode | null = null;
  let master: GainNode | null = null;
  let rain: ReturnType<typeof createAmbienceGraph> | null = null;
  let loading: Promise<void> | null = null;
  let abort: AbortController | null = null;
  let generation = 0,
    disposed = false,
    wanted = false;
  let volume = 0.3,
    muted = false,
    locked = false,
    rainOn = false,
    rainVolume = 0.4,
    trackId = "terrace";
  let mix: Partial<Record<SoundscapeId, number>> = {};
  const layers = new Map<SoundscapeId, { gain: GainNode; source: AudioBufferSourceNode }>();
  let status: AudioStatus = "idle";
  const listeners = new Set<() => void>();
  const publish = (next: AudioStatus) => {
    if (status === next) return;
    status = next;
    listeners.forEach((listener) => listener());
  };
  function fade(node: GainNode | null, level: number, seconds: number) {
    if (!context || !node) return;
    const gain = node.gain,
      now = context.currentTime;
    // Hold the instantaneous gain, not a sampled pre-resume zero or prior target.
    if (typeof gain.cancelAndHoldAtTime === "function") gain.cancelAndHoldAtTime(now);
    else {
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
    }
    gain.setTargetAtTime(level, now, seconds / 4);
  }
  function update(seconds = 0.15) {
    const attenuation = muted || !wanted ? 0 : locked ? 0.28 : 1;
    fade(master, volume * attenuation, seconds);
    if (rainOn && context && !rain && wanted) rain = createAmbienceGraph(context);
    fade(rain?.master ?? null, rainOn ? rainVolume * attenuation : 0, seconds);
    for (const [id, level] of Object.entries(mix) as Array<[SoundscapeId, number]>) {
      if (!layers.has(id) && level > 0 && context && wanted) {
        const gain = context.createGain();
        gain.gain.value = 0;
        gain.connect(context.destination);
        const source = context.createBufferSource();
        source.buffer = toBuffer(context, soundscape(id));
        source.loop = true;
        source.connect(gain);
        source.start();
        layers.set(id, { gain, source });
      }
    }
    for (const [id, layer] of layers) fade(layer.gain, (mix[id] ?? 0) * attenuation, seconds);
  }
  function sync() {
    if (!wanted || disposed) return;
    publish(context?.state === "running" && music ? "playing" : loading ? "loading" : "suspended");
    update(0.8);
  }
  function release(immediate = false) {
    generation++;
    abort?.abort();
    abort = null;
    loading = null;
    const old = context,
      source = music,
      oldRain = rain,
      gain = master,
      oldLayers = [...layers.values()];
    for (const layer of oldLayers) fade(layer.gain, 0, 0.12);
    layers.clear();
    if (old) old.onstatechange = null;
    fade(gain, 0, 0.12);
    fade(oldRain?.master ?? null, 0, 0.12);
    context = null;
    music = null;
    master = null;
    rain = null;
    const close = () => {
      try {
        source?.stop();
        source?.disconnect();
        oldRain?.stop();
        gain?.disconnect();
        for (const layer of oldLayers) {
          layer.source.stop();
          layer.gain.disconnect();
        }
      } catch {
        /* already stopped */
      }
      if (old) void old.close().catch(() => {});
    };
    if (immediate) close();
    else setTimeout(close, 150);
  }
  async function bounded<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
    let timer: number | ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<undefined>((resolve) => {
          timer = setTimeout(resolve, ms);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    getStatus: () => status,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    // resume is invoked before the first await, within the caller's trusted gesture.
    async play() {
      if (disposed) return false;
      wanted = true;
      let run = generation;
      try {
        if (!context || context.state === "closed") {
          release(true);
          run = generation;
          context = factory();
          master = context.createGain();
          master.gain.value = 0;
          master.connect(context.destination);
          context.onstatechange = sync;
        }
        const current = context;
        run = generation;
        const resumed = current.resume().catch(() => {});
        if (!music && !loading) {
          abort = new AbortController();
          const signal = abort.signal;
          publish("loading");
          loading = (async () => {
            const wantedTrack = trackId;
            const buffer = await loadTrack(wantedTrack, current, signal);
            if (disposed || !wanted || run !== generation || wantedTrack !== trackId) return;
            music = current.createBufferSource();
            music.buffer = buffer;
            music.loop = true;
            music.connect(master!);
            music.start();
          })();
        }
        const ready = loading;
        if (ready) {
          const completed = await bounded(
            ready.then(() => true),
            8000,
          );
          if (!completed && run === generation) throw Error("Soundtrack timed out");
        }
        await bounded(resumed, 650);
        if (run !== generation || disposed || !wanted) return false;
        loading = null;
        sync();
        return status === "playing";
      } catch {
        if (!disposed && wanted && run === generation) {
          release(true);
          publish("unavailable");
        }
        return false;
      }
    },
    volume(value: number) {
      volume = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
      update();
    },
    mute(value: boolean) {
      muted = value;
      update();
    },
    rain(enabled: boolean, value = rainVolume) {
      rainOn = enabled;
      rainVolume = Math.max(0, Math.min(1, value));
      update();
    },
    mix(value: Partial<Record<SoundscapeId, number>>) {
      mix = { ...value };
      update();
    },
    // Switching rebuilds the graph, so a half-loaded earlier choice can never start late.
    track(id: string) {
      if (id === trackId) return;
      trackId = id;
      if (!context) return;
      const resume = wanted;
      release();
      publish("idle");
      if (resume) void this.play();
    },
    locked(value: boolean) {
      locked = value;
      update(1.8);
    },
    stop() {
      wanted = false;
      release();
      publish("idle");
    },
    dispose() {
      disposed = true;
      wanted = false;
      release(true);
      listeners.clear();
    },
  };
}
