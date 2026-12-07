import { RATE, lowpass, normalize, note, random, reverb, type Voice } from "./synth.js";

export const ORIGINAL_SOUNDTRACK_TITLE = "Wind over the Reading Terrace";
export const ORIGINAL_SOUNDTRACK_URL = "/audio/whimsical-study-loop.mp3";

const keys: Voice = {
  partials: [
    [1, 1],
    [2, 0.28],
    [3, 0.07],
  ],
  attack: 0.012,
  decay: 1.1,
  release: 0.35,
  chorus: 7,
};
const bass: Voice = {
  partials: [
    [1, 1],
    [2, 0.18],
  ],
  attack: 0.02,
  decay: 1.6,
  release: 0.12,
};
const strings: Voice = {
  partials: [
    [1, 1],
    [2, 0.46],
    [3, 0.28],
    [4, 0.14],
    [5, 0.08],
  ],
  attack: 0.55,
  decay: Infinity,
  release: 0.9,
  vibrato: 0.0035,
  chorus: 9,
};
const piano: Voice = {
  partials: [
    [1, 1],
    [2, 0.4],
    [3, 0.16],
    [4, 0.06],
  ],
  attack: 0.006,
  decay: 0.9,
  release: 0.5,
};
const pluck: Voice = {
  partials: [
    [1, 1],
    [2, 0.5],
    [3, 0.25],
  ],
  attack: 0.004,
  decay: 0.22,
  release: 0.08,
};
const bell: Voice = {
  partials: [
    [1, 1],
    [2.76, 0.22],
  ],
  attack: 0.004,
  decay: 0.8,
  release: 0.6,
};

export type Score = {
  bpm: number;
  beats: number;
  /** One chord per bar, lowest note first (MIDI numbers). */
  chords: number[][];
  style: "lofi" | "strings" | "nocturne" | "waltz";
  seed: number;
};

function drum(out: Float32Array, at: number, kind: "kick" | "snare" | "hat", rand: () => number) {
  const from = Math.round(at * RATE);
  const seconds = kind === "kick" ? 0.22 : kind === "snare" ? 0.16 : 0.04;
  let phase = 0,
    last = 0;
  for (let i = 0; i < seconds * RATE; i++) {
    const t = i / RATE;
    const fade = Math.exp(-t / (seconds / 4));
    let v: number;
    if (kind === "kick") {
      phase += (2 * Math.PI * (48 + 70 * Math.exp(-t / 0.03))) / RATE;
      v = Math.sin(phase) * 0.42;
    } else {
      const noise = rand() * 2 - 1;
      v =
        (kind === "hat" ? noise - last : noise * 0.5 + last * 0.5) * (kind === "hat" ? 0.05 : 0.14);
      last = noise;
    }
    out[(from + i) % out.length] += v * fade;
  }
}

// Lets the page stay responsive while a loop is being written.
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function compose({ bpm, beats, chords: phrase, style, seed }: Score) {
  // Played twice: the second time a melody joins, so the loop takes longer to come round.
  const chords = [...phrase, ...phrase];
  const beat = 60 / bpm;
  const bar = beat * beats;
  const out = new Float32Array(Math.round(bar * chords.length * RATE));
  const rand = random(seed);
  const hiss = new Float32Array(out.length);
  for (const [index, chord] of chords.entries()) {
    const at = index * bar;
    const [root, ...upper] = chord;
    if (style === "lofi") {
      for (const hit of [0, 2.5])
        upper.forEach((midi, k) =>
          note(out, keys, midi, at + hit * beat + k * 0.018, beat * 1.4, hit ? 0.07 : 0.1),
        );
      note(out, bass, root - 12, at, beat * 1.6, 0.22);
      note(out, bass, root - 5, at + beat * 2.5, beat, 0.16);
      for (let b = 0; b < beats; b++) {
        drum(out, at + b * beat, b % 2 ? "snare" : "kick", rand);
        drum(out, at + (b + 0.58) * beat, "hat", rand);
      }
      if (rand() > 0.4)
        note(out, bell, upper[Math.floor(rand() * upper.length)] + 12, at + beat * 3, beat, 0.05);
    } else if (style === "strings") {
      upper.forEach((midi) => note(out, strings, midi, at, bar, 0.07));
      note(out, strings, root - 12, at, bar, 0.11);
      for (let b = 0; b < beats; b += 2)
        note(out, strings, upper[(index + b) % upper.length] + 12, at + b * beat, beat * 1.8, 0.05);
    } else if (style === "nocturne") {
      upper.forEach((midi) => note(out, strings, midi, at, bar, 0.03));
      const roll = [root, upper[0], upper[1], upper[2], upper[1], upper[0]];
      roll.forEach((midi, k) =>
        note(out, piano, midi, at + (k * bar) / roll.length, beat * 1.4, k ? 0.1 : 0.15),
      );
      if (index % 2) note(out, piano, upper[2] + 12, at + beat * 1.5, beat * 2, 0.1);
    } else {
      note(out, pluck, root - 12, at, beat * 0.6, 0.3);
      for (const b of [1, 2])
        upper.forEach((midi) => note(out, pluck, midi, at + b * beat, beat * 0.4, 0.09));
      upper.forEach((midi) => note(out, strings, midi, at, bar, 0.025));
      note(out, bell, upper[(index * 2) % upper.length] + 12, at, beat * 2, 0.07);
    }
    if (index >= phrase.length) {
      const tune = [upper[2], upper[1], upper[(index * 3) % upper.length]];
      const voice = style === "lofi" ? bell : style === "strings" ? strings : piano;
      const loud = style === "lofi" ? 0.045 : style === "strings" ? 0.045 : 0.07;
      tune.forEach((midi, k) =>
        note(out, voice, midi + 12, at + (k * bar) / 3 + beat * 0.25, bar / 3.4, loud),
      );
    }
    await breathe();
  }
  if (style === "lofi") {
    // Tape softness, with the faint crackle of an old record.
    lowpass(out, 3200);
    for (let i = 0; i < hiss.length; i++)
      hiss[i] = (rand() * 2 - 1) * 0.004 + (rand() > 0.9996 ? (rand() - 0.5) * 0.22 : 0);
    for (let i = 0; i < out.length; i++) out[i] += hiss[i];
  } else {
    lowpass(out, 4600);
    reverb(out, style === "waltz" ? 0.3 : 0.55);
  }
  return normalize(out, 0.7);
}

const Cmaj9 = [48, 64, 67, 71, 74];
const Am9 = [45, 60, 64, 67, 71];
const Dm9 = [50, 65, 69, 72, 76];
const G13 = [43, 65, 69, 71, 76];
const Fmaj7 = [53, 64, 69, 72, 76];
const Em7 = [52, 62, 67, 71, 74];
const D = [50, 66, 69, 74];
const A = [45, 64, 69, 73];
const Bm = [47, 66, 71, 74];
const Fsm = [54, 66, 69, 73];
const G = [43, 67, 71, 74];
const Am = [45, 60, 64, 69];
const E = [52, 59, 64, 68];
const F = [41, 60, 65, 69];
const C = [48, 60, 64, 67];
const Dm = [50, 62, 65, 69];

export type Track = { id: string; name: string; style: string; score?: Score };
export const TRACKS: Track[] = [
  { id: "terrace", name: ORIGINAL_SOUNDTRACK_TITLE, style: "Orchestral" },
  {
    id: "late-library",
    name: "Late Library",
    style: "Lo-fi",
    score: {
      bpm: 74,
      beats: 4,
      style: "lofi",
      seed: 11,
      chords: [Fmaj7, Em7, Dm9, Cmaj9, Fmaj7, Em7, Am9, G13],
    },
  },
  {
    id: "night-bus",
    name: "Night Bus Home",
    style: "Lo-fi",
    score: {
      bpm: 66,
      beats: 4,
      style: "lofi",
      seed: 23,
      chords: [Am9, Dm9, G13, Cmaj9, Fmaj7, Dm9, Em7, Am9],
    },
  },
  {
    id: "morning-margins",
    name: "Morning Margins",
    style: "Lo-fi",
    score: {
      bpm: 84,
      beats: 4,
      style: "lofi",
      seed: 37,
      chords: [Cmaj9, Am9, Dm9, G13, Em7, Am9, Dm9, G13],
    },
  },
  {
    id: "long-hall",
    name: "The Long Hall",
    style: "Strings",
    score: {
      bpm: 56,
      beats: 4,
      style: "strings",
      seed: 41,
      chords: [D, A, Bm, Fsm, G, D, G, A],
    },
  },
  {
    id: "lamp-nocturne",
    name: "Lamplight Nocturne",
    style: "Piano and strings",
    score: {
      bpm: 60,
      beats: 3,
      style: "nocturne",
      seed: 53,
      chords: [Am, F, C, E, Am, Dm, E, Am],
    },
  },
  {
    id: "paper-waltz",
    name: "Paper Waltz",
    style: "Pizzicato strings",
    score: {
      bpm: 96,
      beats: 3,
      style: "waltz",
      seed: 67,
      chords: [C, Am, Dm, G, C, F, Dm, G],
    },
  },
];
