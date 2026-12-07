import { RATE, lowpass, normalize, note, random, type Voice } from "./synth.js";

const SECONDS = 24;
const TAU = Math.PI * 2;
// Whole cycles per loop, so every swell meets itself at the seam.
const swell = (i: number, cycles: number, phase = 0) =>
  0.5 + 0.5 * Math.sin((TAU * cycles * i) / (SECONDS * RATE) + phase);
const buffer = () => new Float32Array(SECONDS * RATE);

function noise(rand: () => number, low: number, high = 0) {
  const data = buffer();
  for (let i = 0; i < data.length; i++) data[i] = rand() * 2 - 1;
  lowpass(data, low);
  if (high) {
    const floor = lowpass(data.slice(), high);
    for (let i = 0; i < data.length; i++) data[i] -= floor[i];
  }
  return normalize(data, 1);
}
function add(out: Float32Array, data: Float32Array, level: (i: number) => number) {
  for (let i = 0; i < out.length; i++) out[i] += data[i] * level(i);
}
// Short decaying clicks: fire crackle, cups.
function ticks(
  out: Float32Array,
  rand: () => number,
  count: number,
  loudness: number,
  seconds: number,
) {
  for (let n = 0; n < count; n++) {
    const from = Math.floor(rand() * out.length);
    const size = loudness * (0.2 + rand() * rand());
    for (let i = 0; i < seconds * RATE; i++)
      out[(from + i) % out.length] +=
        (rand() * 2 - 1) * size * Math.exp(-i / ((seconds / 6) * RATE));
  }
}
const chirp: Voice = {
  partials: [[1, 1]],
  attack: 0.01,
  decay: 0.12,
  release: 0.03,
  vibrato: 0.05,
};

const MAKERS = {
  ocean(rand: () => number) {
    const out = buffer();
    add(out, noise(rand, 700), (i) => 0.12 + 0.88 * swell(i, 3) ** 3);
    add(out, noise(rand, 3000, 900), (i) => 0.4 * swell(i, 3, -0.6) ** 6);
    return out;
  },
  fireplace(rand: () => number) {
    const out = buffer();
    add(out, noise(rand, 260), (i) => 0.5 + 0.2 * swell(i, 17) + 0.1 * swell(i, 41));
    ticks(out, rand, 260, 0.5, 0.012);
    ticks(out, rand, 26, 0.9, 0.04);
    return out;
  },
  forest(rand: () => number) {
    const out = buffer();
    add(out, noise(rand, 2400, 500), (i) => 0.12 + 0.2 * swell(i, 2) * swell(i, 5, 1));
    for (let call = 0; call < 16; call++) {
      const at = rand() * SECONDS;
      const midi = 90 + Math.floor(rand() * 14);
      const loud = 0.05 + rand() * 0.1;
      for (let k = 0; k < 2 + Math.floor(rand() * 4); k++)
        note(out, chirp, midi + (k % 2) * 3, at + k * 0.13, 0.07, loud);
    }
    return out;
  },
  cafe(rand: () => number) {
    const out = buffer();
    // Voices heard but never understood: narrow bands that rise and fall.
    for (const [low, high, a, b] of [
      [520, 220, 31, 67],
      [900, 420, 43, 89],
      [1400, 700, 53, 101],
    ])
      add(out, noise(rand, low, high), (i) => 0.18 + 0.5 * swell(i, a) * swell(i, b, 2));
    ticks(out, rand, 30, 0.35, 0.02);
    return out;
  },
  wind(rand: () => number) {
    const out = buffer();
    add(out, noise(rand, 500, 90), (i) => 0.2 + 0.8 * swell(i, 2) * swell(i, 3, 1.4));
    add(out, noise(rand, 1300, 600), (i) => 0.3 * swell(i, 5, 3) ** 4);
    return out;
  },
  brown(rand: () => number) {
    const out = buffer();
    add(out, noise(rand, 140), () => 1);
    return out;
  },
} satisfies Record<string, (rand: () => number) => Float32Array>;

export type SoundscapeId = keyof typeof MAKERS;
export const SOUNDSCAPES: Array<{ id: SoundscapeId; name: string }> = [
  { id: "ocean", name: "Ocean waves" },
  { id: "fireplace", name: "Fireplace" },
  { id: "forest", name: "Forest birds" },
  { id: "cafe", name: "Café murmur" },
  { id: "wind", name: "Wind" },
  { id: "brown", name: "Brown noise" },
];
export function soundscape(id: SoundscapeId) {
  return normalize(MAKERS[id](random(id.length * 7919 + id.charCodeAt(0))), 0.55);
}
