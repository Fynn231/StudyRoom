// Every built-in sound is generated here: no recordings, samples or licences.
// Buffers are circular, so notes and noise that run past the end wrap to the start.
export const RATE = 22050;
const TAU = Math.PI * 2;

export function random(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}
export const frequency = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

export type Voice = {
  /** [multiple of the fundamental, loudness] */
  partials: Array<[number, number]>;
  attack: number;
  /** Seconds to fall to a third of full loudness while held; Infinity sustains. */
  decay: number;
  release: number;
  vibrato?: number;
  /** A second, slightly detuned copy for warmth, in cents. */
  chorus?: number;
};

export function note(
  out: Float32Array,
  voice: Voice,
  midi: number,
  start: number,
  seconds: number,
  loudness: number,
) {
  const from = Math.round(start * RATE);
  const count = Math.round((seconds + voice.release) * RATE);
  const copies = voice.chorus ? [1, Math.pow(2, voice.chorus / 1200)] : [1];
  const base = frequency(midi);
  for (const copy of copies) {
    const phase = voice.partials.map(() => 0);
    for (let i = 0; i < count; i++) {
      const t = i / RATE;
      let level = Math.min(1, t / voice.attack) * Math.exp(-t / voice.decay);
      if (t > seconds) level *= Math.max(0, 1 - (t - seconds) / voice.release);
      const wobble = voice.vibrato ? 1 + voice.vibrato * Math.sin(TAU * 5.2 * t) : 1;
      let sample = 0;
      for (let k = 0; k < voice.partials.length; k++) {
        const [multiple, strength] = voice.partials[k];
        phase[k] += (TAU * base * copy * multiple * wobble) / RATE;
        sample += Math.sin(phase[k]) * strength;
      }
      out[(from + i) % out.length] += (sample * level * loudness) / copies.length;
    }
  }
}

/** One-pole low-pass, run twice around the loop so the seam is continuous. */
export function lowpass(data: Float32Array, hertz: number) {
  const a = 1 - Math.exp((-TAU * hertz) / RATE);
  let y = 0;
  for (let pass = 0; pass < 2; pass++)
    for (let i = 0; i < data.length; i++) {
      y += a * (data[i] - y);
      if (pass) data[i] = y;
    }
  return data;
}

/** A small circular room: three feedback echoes mixed under the dry signal. */
export function reverb(data: Float32Array, wet: number) {
  const dry = data.slice();
  for (const [seconds, feedback] of [
    [0.089, 0.62],
    [0.127, 0.55],
    [0.191, 0.5],
  ]) {
    const delay = Math.round(seconds * RATE);
    const line = new Float32Array(delay);
    for (let pass = 0; pass < 2; pass++)
      for (let i = 0; i < dry.length; i++) {
        const echo = line[i % delay];
        line[i % delay] = dry[i] + echo * feedback;
        if (pass) data[i] += (echo * wet) / 3;
      }
  }
  return data;
}

export function normalize(data: Float32Array, peak: number) {
  let max = 0;
  for (const v of data) max = Math.max(max, Math.abs(v));
  if (max > 0) for (let i = 0; i < data.length; i++) data[i] *= peak / max;
  return data;
}
