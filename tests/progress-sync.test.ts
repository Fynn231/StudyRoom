import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mergeProgress, NO_PROGRESS, parseProgress, type Progress } from "../src/progressMerge.js";
import {
  deleteCopy,
  readSyncState,
  syncProgress,
  SyncUnavailable,
  writeSyncState,
} from "../src/progressSyncStore.js";
import { privateKey } from "../src/privateStorage.js";
import { saveSession, SESSIONS_KEY } from "../src/sessionRecords.js";
import { STUDY_PLANS_KEY } from "../src/savedStudyStore.js";

const OWNER = "11111111-1111-4111-8111-111111111111";
const account = () => ({
  owner: OWNER,
  url: "https://synthetic.supabase.co",
  anonKey: "synthetic",
  token: "synthetic-token",
});
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const session = (id: string, minute = 0, extra = {}) => ({
  id,
  completedAt: new Date(Date.UTC(2026, 11, 1, 0, minute)).toISOString(),
  focusedMs: 1_500_000,
  plannedMs: 1_500_000,
  stepsDone: 0,
  stepsTotal: 0,
  rating: null as number | null,
  focusRating: null as number | null,
  ...extra,
});
const plan = (n: number, extra = {}) => ({
  id: uuid(n),
  title: `Plan ${n}`,
  kind: "deterministic" as const,
  objectives: [],
  steps: [{ id: uuid(900 + n), title: "Step", instructions: "", minutes: null, done: false }],
  createdAt: n,
  updatedAt: n,
  keepUpdated: true,
  ...extra,
});
function device() {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  } as Storage;
  return {
    storage,
    get: () =>
      parseProgress(
        storage.getItem(privateKey(SESSIONS_KEY, OWNER)),
        storage.getItem(privateKey(STUDY_PLANS_KEY, OWNER)),
      ),
    set(p: Partial<Progress>) {
      const next = { ...this.get(), ...p };
      storage.setItem(privateKey(SESSIONS_KEY, OWNER), JSON.stringify(next.sessions));
      storage.setItem(
        privateKey(STUDY_PLANS_KEY, OWNER),
        JSON.stringify({ version: 1, plans: next.plans }),
      );
    },
    on: () => writeSyncState(storage, OWNER, { copyId: null, base: NO_PROGRESS }),
    sync: () => syncProgress(storage, OWNER, account, new AbortController().signal),
    ids() {
      const p = this.get();
      return [...p.sessions.map((s) => s.id), ...p.plans.map((x) => x.title)];
    },
  };
}
// Minimal PostgREST stand-in, including jsonb's habit of reordering keys.
const shuffle = (v: any): any =>
  Array.isArray(v)
    ? v.map(shuffle)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .reverse()
            .map((k) => [k, shuffle(v[k])]),
        )
      : v;
let row: { copy_id: string; revision: number; data: any } | null, copies: number, writes: number;
let beforeWrite: (() => unknown) | null, missing: boolean;
const realFetch = globalThis.fetch;
beforeEach(() => {
  row = null;
  copies = writes = 0;
  beforeWrite = null;
  missing = false;
  globalThis.fetch = (async (input: URL, init: RequestInit) => {
    if (missing) return Response.json({}, { status: 404 });
    const { searchParams: q } = new URL(input);
    if (init.method !== "POST") assert.equal(q.get("user_id"), `eq.${OWNER}`);
    if (init.method === "POST" || init.method === "PATCH") {
      const hook = beforeWrite;
      beforeWrite = null;
      await hook?.();
    }
    const body = init.body ? JSON.parse(String(init.body)) : null;
    let result = row;
    if (init.method === "POST") {
      if (row) return Response.json({}, { status: 409 });
      result = row = { copy_id: `copy-${++copies}`, revision: 1, data: shuffle(body.data) };
      writes++;
    } else if (init.method === "PATCH") {
      if (
        !row ||
        q.get("copy_id") !== `eq.${row.copy_id}` ||
        q.get("revision") !== `eq.${row.revision}`
      )
        return Response.json([]);
      result = row = { ...row, revision: row.revision + 1, data: shuffle(body.data) };
      writes++;
    } else if (init.method === "DELETE") row = null;
    return Response.json(result ? [result] : []);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});
async function pair(p: Partial<Progress>) {
  const a = device(),
    b = device();
  a.set(p);
  a.on();
  b.on();
  await a.sync();
  await b.sync();
  return [a, b] as const;
}

test("nothing is written to the account or device until sync is on", async () => {
  const a = device();
  a.set({ sessions: [session("a")] });
  assert.equal((await a.sync()).status, "off");
  assert.equal(writes, 0);
});

test("two devices with separate progress end up with all of it, and repeats write nothing", async () => {
  const a = device(),
    b = device();
  a.set({ sessions: [session("a", 1)], plans: [plan(1)] });
  b.set({ sessions: [session("b", 2)], plans: [plan(2)] });
  a.on();
  b.on();
  await a.sync();
  await b.sync();
  assert.equal((await a.sync()).changed, true);
  assert.deepEqual(a.ids(), ["b", "a", "Plan 1", "Plan 2"]);
  assert.deepEqual(b.ids(), a.ids());
  const count = writes;
  assert.equal((await a.sync()).changed, false);
  await b.sync();
  assert.equal(writes, count);
});

test("a deletion reaches the other device and does not come back", async () => {
  const [a, b] = await pair({ sessions: [session("a")], plans: [plan(1), plan(2)] });
  a.set({ sessions: [], plans: [plan(2)] });
  await a.sync();
  await b.sync();
  await a.sync();
  assert.deepEqual(b.ids(), ["Plan 2"]);
  assert.deepEqual(a.ids(), ["Plan 2"]);
});

test("an edit beats a deletion, the newer edit wins, and ratings combine", async () => {
  const [a, b] = await pair({ sessions: [session("s")], plans: [plan(1), plan(2)] });
  a.set({
    sessions: [session("s", 0, { rating: 5 })],
    plans: [plan(2, { title: "Older", updatedAt: 50 })],
  });
  b.set({
    sessions: [session("s", 0, { focusRating: 3 })],
    plans: [
      plan(1, { title: "Edited", updatedAt: 60 }),
      plan(2, { title: "Newer", updatedAt: 70 }),
    ],
  });
  await a.sync();
  await b.sync();
  await a.sync();
  assert.deepEqual(a.ids(), ["s", "Edited", "Newer"]);
  assert.deepEqual(b.ids(), a.ids());
  assert.equal(a.get().sessions[0].rating, 5);
  assert.equal(a.get().sessions[0].focusRating, 3);
});

test("a write racing another device re-merges instead of overwriting, on create and update", async () => {
  for (const started of [false, true]) {
    row = null;
    const a = device(),
      b = device();
    a.on();
    b.on();
    if (started) {
      await a.sync();
      await b.sync();
    }
    a.set({ sessions: [session("a", 1)] });
    b.set({ sessions: [session("b", 2)] });
    beforeWrite = () => b.sync();
    await a.sync();
    assert.deepEqual(a.ids(), ["b", "a"]);
    assert.equal(row!.data.sessions.length, 2);
  }
});

test("a session finished while a sync is in flight is kept and sent next", async () => {
  const a = device();
  a.set({ sessions: [session("first", 1)] });
  a.on();
  beforeWrite = () => a.set({ sessions: [session("second", 2), session("first", 1)] });
  assert.equal((await a.sync()).again, true);
  assert.deepEqual(a.ids(), ["second", "first"]);
  await a.sync();
  assert.equal(row!.data.sessions.length, 2);
});

test("deleting the synced copy turns other devices off without erasing them", async () => {
  const [a, b] = await pair({ sessions: [session("a")], plans: [plan(1)] });
  await deleteCopy(account(), new AbortController().signal);
  assert.equal((await b.sync()).status, "deleted");
  assert.equal(readSyncState(b.storage, OWNER), "off");
  assert.equal(row, null, "not uploaded again");
  // A new, empty copy is not "everything was deleted" to a device that knew the old one.
  const c = device();
  c.on();
  await c.sync();
  await a.sync();
  assert.deepEqual(a.ids(), ["a", "Plan 1"]);
});

test("too many plans stops with instructions and changes nothing", async () => {
  const a = device(),
    b = device();
  a.set({ plans: Array.from({ length: 15 }, (_, i) => plan(i + 1)) });
  b.set({ plans: Array.from({ length: 10 }, (_, i) => plan(i + 101)) });
  a.on();
  b.on();
  await a.sync();
  await assert.rejects(b.sync(), /Delete 5 here/);
  assert.equal(b.get().plans.length, 10);
  assert.equal(row!.data.plans.length, 15);
  b.set({ plans: b.get().plans.slice(5) });
  await b.sync();
  assert.equal(b.get().plans.length, 20);
});

test("unreadable data on either side is never overwritten", async () => {
  const [a] = await pair({ sessions: [session("a")] });
  const key = privateKey(STUDY_PLANS_KEY, OWNER);
  a.storage.setItem(key, "{BAD");
  const count = writes;
  await assert.rejects(a.sync());
  assert.equal(a.storage.getItem(key), "{BAD");
  a.storage.removeItem(key);
  row!.data = { version: 2 };
  await assert.rejects(a.sync(), /newer Study Room/);
  assert.equal(writes, count);
  assert.deepEqual(a.ids(), ["a"]);
});

test("a site without the table reports sync as unavailable", async () => {
  missing = true;
  const a = device();
  a.on();
  await assert.rejects(a.sync(), SyncUnavailable);
});

test("merged history keeps the newest 200, and the next finished session is kept too", () => {
  const many = (from: number) =>
    Array.from({ length: 150 }, (_, i) => session(`s${from + i}`, from + i));
  const merged = mergeProgress(
    NO_PROGRESS,
    { sessions: many(0), plans: [] },
    { sessions: many(150), plans: [] },
  );
  assert.equal(merged.sessions.length, 200);
  assert.equal(merged.sessions[0].id, "s299");
  const a = device();
  a.storage.setItem(SESSIONS_KEY, JSON.stringify(merged.sessions));
  saveSession(session("new", 999), a.storage);
  const ids = JSON.parse(a.storage.getItem(SESSIONS_KEY)!).map((s: { id: string }) => s.id);
  assert.deepEqual([ids.length, ids[0], ids[1]], [200, "new", "s299"]);
});
