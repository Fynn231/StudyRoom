import { test } from "node:test";
import assert from "node:assert/strict";
import { MODES } from "../src/modes.js";
import { LOCKED_IN_AT, STUDIED_KEY, studiedMinutes, unlockNews } from "../src/unlocks.js";
import { SESSIONS_KEY } from "../src/sessionRecords.js";

const session = (id: string, focusedMs: number) => ({
  id,
  completedAt: "2026-12-08T10:00:00.000Z",
  focusedMs,
  plannedMs: focusedMs,
  stepsDone: 0,
  stepsTotal: 0,
  rating: null,
  focusRating: null,
});
const store = () => {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
};

test("studied time adds up and is kept when history is cleared", () => {
  const s = store();
  assert.equal(studiedMinutes(s), 0);
  s.setItem(SESSIONS_KEY, JSON.stringify([session("a", 1499800), session("b", 1500000)]));
  assert.equal(studiedMinutes(s), 50);
  s.removeItem(SESSIONS_KEY);
  assert.equal(studiedMinutes(s), 50);
  assert.equal(s.getItem(STUDIED_KEY), "50");
});

test("rooms open in order of study time and Locked In is the last", () => {
  const times = MODES.map((m) => m.at);
  assert.deepEqual(
    times,
    [...times].sort((x, y) => x - y),
  );
  assert.equal(MODES[MODES.length - 1].id, "locked-in");
  assert.equal(LOCKED_IN_AT, 3600);
  const news = unlockNews(170, 190);
  assert.deepEqual(news.opened, ["Café room"]);
  assert.deepEqual(news.next, { name: "the Night Train room", minutes: 290 });
  assert.equal(unlockNews(3500, 3700).next, null);
});
