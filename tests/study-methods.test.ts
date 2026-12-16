import { test } from "node:test";
import assert from "node:assert/strict";
import { METHODS, restMinutes } from "../src/studyMethods.js";
import {
  addCards,
  DECK_KEY,
  dueCards,
  gradeCard,
  MAX_CARDS,
  parseCardLines,
  readDeck,
} from "../src/reviewDeck.js";
import { classLink, readClassHash, type ClassSession } from "../src/classLink.js";
import { studyDays } from "../src/ProgressOverview.js";
import { cacheControl } from "../server/site.js";

const now = new Date(2026, 11, 7, 15, 30).getTime();
const card = { question: "Q", answer: "A" };
const day = (n: number) => new Date(2026, 11, 7 + n).getTime();

test("methods fit the timer, and every fourth Pomodoro break is long", () => {
  for (const m of METHODS) assert.ok(m.minutes >= 1 && m.minutes <= 180);
  assert.deepEqual(
    [1, 2, 3, 4, 5, 8].map((n) => restMinutes("pomodoro", n)),
    [5, 5, 5, 15, 5, 15],
  );
  assert.equal(restMinutes("deep", 4), 10);
});

test("known cards come back after 1, 3, 7, 14, then 30 days; a miss starts over", () => {
  let deck = addCards([], [card, { question: "Q2", answer: "A2" }], now)!;
  const id = deck[0].id;
  for (const days of [1, 3, 7, 14, 30, 30]) {
    deck = gradeCard(deck, id, true, now);
    assert.equal(deck[0].due, day(days));
  }
  assert.equal(dueCards(deck, now).length, 1);
  deck = gradeCard(deck, id, false, now);
  assert.equal(deck.at(-1)!.id, id, "a missed card goes to the back of the queue");
  assert.equal(deck.at(-1)!.box, 0);
  assert.equal(dueCards(deck, now).length, 2);
});

test("adding skips repeats and refuses to overflow; an unreadable deck is never treated as empty", () => {
  const deck = addCards([], [card, card], now)!;
  assert.equal(deck.length, 1);
  assert.equal(addCards(deck, [card], now)!.length, 1);
  const many = Array.from({ length: MAX_CARDS }, (_, i) => ({ question: `q${i}`, answer: "a" }));
  assert.equal(addCards(deck, many, now), null);
  const stored = (value: string | null) => ({
    getItem: (k: string) => (k === DECK_KEY ? value : null),
  });
  assert.deepEqual(readDeck(stored(null)), []);
  assert.equal(readDeck(stored("broken")), null);
  assert.equal(readDeck(stored('[{"question":"x"}]')), null);
});

test("card lines split on the first bar and report the line that is wrong", () => {
  assert.deepEqual(parseCardLines("a | b | c\n\n").cards, [{ question: "a", answer: "b | c" }]);
  assert.equal(parseCardLines("a | b\nno answer").badLine, 2);
  assert.equal(parseCardLines("a |").badLine, 1);
});

test("a class link round-trips any language inside the fragment and rejects tampering", () => {
  const session: ClassSession = {
    title: "Révision 復習 🧪",
    from: "BIO 101",
    method: "mixed",
    minutes: 40,
    note: "Bring paper",
    topics: ["Cells", "ADN"],
    cards: [card],
  };
  const url = new URL(classLink(session, "https://study.example")!);
  assert.equal(url.pathname + url.search, "/", "nothing is sent to the server");
  assert.deepEqual(readClassHash(url.hash), session);
  assert.equal(readClassHash(""), null);
  assert.equal(readClassHash("#access_token=x"), null);
  assert.equal(readClassHash(url.hash.slice(0, -9)), "invalid");
  for (const bad of [{ minutes: 999 }, { method: "x" }, { title: " " }, { cards: [{}] }])
    assert.equal(classLink({ ...session, ...bad } as ClassSession, "https://study.example"), null);
});

test("the progress chart ends with this week and totals each local day", () => {
  const record = (id: string, date: Date, minutes: number) => ({
    id,
    completedAt: date.toISOString(),
    focusedMs: minutes * 60000,
    plannedMs: minutes * 60000,
    stepsDone: 0,
    stepsTotal: 0,
    rating: null,
    focusRating: null,
  });
  const days = studyDays(
    [
      record("a", new Date(2026, 11, 7, 9), 25),
      record("b", new Date(2026, 11, 7, 14), 50),
      record("c", new Date(2026, 11, 6, 23, 50), 10),
    ],
    new Date(now),
  );
  assert.equal(days.length, 84);
  // December 7, 2026 is a Monday: first day of the last column.
  assert.deepEqual([days[77].minutes, days[77].level, days[76].minutes], [75, 3, 10]);
  assert.equal(days[78].future, true);
});

test("only content-hashed files and the soundtrack are cached; pages stay fresh", () => {
  assert.match(cacheControl("/assets/index-BsyyQg0g.js"), /immutable/);
  for (const path of [
    "/",
    "/index.html",
    "/sw.js",
    "/manifest.webmanifest",
    "/icon-192.png",
    "/icon-512.png",
    "/icon-maskable-512.png",
  ])
    assert.equal(
      cacheControl(path),
      "no-cache",
      `${path}: the service worker cannot install if its precache files are no-store`,
    );
  assert.equal(cacheControl("/api/config"), "no-store");
  assert.match(cacheControl("/audio/whimsical-study-loop.mp3"), /max-age=604800/);
  assert.match(cacheControl("/audio/cafe-cloud-dog.m4a"), /max-age=604800/);
  for (const path of ["/auth/confirm", "/apple-touch-icon.png"])
    assert.equal(cacheControl(path), "no-cache", path);
  for (const path of [
    "/assets/notes.js",
    "/spotify-connected.html",
    "/downloads/studyroom-focus-extension.zip",
  ])
    assert.equal(cacheControl(path), "no-store", path);
});
