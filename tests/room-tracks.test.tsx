import assert from "node:assert/strict";
import test from "node:test";
import { MODES } from "../src/modes.js";
import { readRoomAudioPreference } from "../src/useRoomAmbience.js";
import { TRACKS, trackIsOpen, tracksOpenedBetween } from "../src/musicTracks.js";

test("every room except Locked In has a theme track that opens with the room", () => {
  const themed = MODES.filter((m) => m.id !== "locked-in");
  for (const mode of themed) {
    const track = TRACKS.find((t) => t.room === mode.id);
    assert.ok(track, `${mode.name} has a theme`);
    assert.equal(trackIsOpen(track, mode.at - 1), false, `${mode.name} stays closed early`);
    assert.equal(trackIsOpen(track, mode.at), true, `${mode.name} opens on time`);
    assert.equal(trackIsOpen(track, 0, true), true, "the showcase opens everything");
  }
  assert.ok(
    TRACKS.filter((t) => !t.room).every((t) => trackIsOpen(t, 0)),
    "older tracks stay open",
  );
});

test("crossing a room's threshold offers exactly that room's track", () => {
  const cafe = MODES.find((m) => m.id === "cafe")!;
  assert.deepEqual(
    tracksOpenedBetween(cafe.at - 10, cafe.at + 5).map((t) => t.room),
    ["cafe"],
  );
  assert.deepEqual(tracksOpenedBetween(cafe.at, cafe.at + 5), []);
});

test("the track list has unique ids and files that exist", async () => {
  const { existsSync } = await import("node:fs");
  const root = new URL("../public", import.meta.url).pathname;
  assert.equal(new Set(TRACKS.map((t) => t.id)).size, TRACKS.length);
  for (const t of TRACKS) assert.ok(existsSync(root + t.url), t.url);
});

test("a saved room track stays closed until its room opens", () => {
  const saved = JSON.stringify({ track: "cafe-cloud-dog" });
  const store = (studied?: string) => ({
    getItem: (key: string) =>
      key === "studyroom.ambience.v2"
        ? saved
        : key === "studyroom.studiedMinutes.v1"
          ? (studied ?? null)
          : null,
  });
  assert.equal(readRoomAudioPreference(store()).track, "terrace");
  assert.equal(readRoomAudioPreference(store("179")).track, "terrace");
  assert.equal(readRoomAudioPreference(store("180")).track, "cafe-cloud-dog");
});
