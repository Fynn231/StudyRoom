import { test } from "node:test";
import assert from "node:assert/strict";
import { builtInSteps, shareMinutes } from "../src/builtInPlan.js";
import { TRACKS, compose } from "../src/musicTracks.js";
import { SOUNDSCAPES, soundscape } from "../src/soundscapes.js";
import { readRoomAudioPreference } from "../src/useRoomAmbience.js";

test("the built-in plan recognises the kind of work and fits the focus length exactly", () => {
  const steps = builtInSteps("I'm gonna study for my BSCI 170 exam")!;
  assert.ok(steps.length >= 4);
  for (const total of [1, 3, 25, 50, 180]) {
    const minutes = shareMinutes(steps, total);
    assert.equal(
      minutes.reduce((a, b) => a + b, 0),
      total,
    );
    assert.ok(minutes.every((m) => m >= 1));
  }
  assert.equal(builtInSteps("tidy my desk"), null);
});

test("every built-in loop and ambience is audible and never clips", async () => {
  const check = (data: Float32Array, name: string) => {
    let peak = 0;
    for (const v of data) {
      assert.ok(Number.isFinite(v));
      peak = Math.max(peak, Math.abs(v));
    }
    assert.ok(peak > 0.3 && peak <= 0.71, `${name} peak ${peak}`);
  };
  for (const { id } of SOUNDSCAPES) check(soundscape(id), id);
  const lofi = TRACKS.find((t) => t.id === "paper-waltz")!;
  check(await compose(lofi.score!), lofi.id);
});

test("only known tracks and ambience layers are restored", () => {
  const saved = (value: object) =>
    readRoomAudioPreference({
      getItem: (key) => (key.endsWith("v2") ? JSON.stringify(value) : null),
    });
  assert.equal(saved({ track: "late-library" }).track, "late-library");
  assert.equal(saved({ track: "own:not-here" }).track, "terrace");
  assert.deepEqual(saved({ mix: { ocean: 0.5, nonsense: 1, wind: 7 } }).mix, { ocean: 0.5 });
});
