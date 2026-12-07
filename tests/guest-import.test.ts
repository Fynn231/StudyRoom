import { test } from "node:test";
import assert from "node:assert/strict";
import { importableGuestData, importGuestData } from "../src/guestImport.js";
import { privateKey } from "../src/privateStorage.js";
import { SESSIONS_KEY } from "../src/sessionRecords.js";
import { STUDY_PLANS_KEY } from "../src/savedStudyStore.js";
import { PROFILE_KEY } from "../src/profileModel.js";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
    clear: () => data.clear(),
    key: (i) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
}
const session = (id: string, completedAt: string) => ({
  id,
  completedAt,
  focusedMs: 1_500_000,
  plannedMs: 1_500_000,
  stepsDone: 1,
  stepsTotal: 2,
  rating: null,
  focusRating: null,
});
const ACCOUNT = "synthetic-account";

test("nothing to offer when the device has no guest progress", () => {
  assert.deepEqual(importableGuestData(memoryStorage(), ACCOUNT), []);
});

test("offers guest data the account lacks; sessions count only when some are new", () => {
  const s = memoryStorage();
  s.setItem(SESSIONS_KEY, JSON.stringify([session("g1", "2026-12-01T10:00:00.000Z")]));
  s.setItem(PROFILE_KEY, '{"displayName":"Synthetic"}');
  s.setItem(privateKey(PROFILE_KEY, ACCOUNT), '{"displayName":"Account"}');
  assert.deepEqual(importableGuestData(s, ACCOUNT), ["completed sessions"]);
  s.setItem(
    privateKey(SESSIONS_KEY, ACCOUNT),
    JSON.stringify([session("g1", "2026-12-01T10:00:00.000Z")]),
  );
  assert.deepEqual(
    importableGuestData(s, ACCOUNT),
    [],
    "already-imported sessions are not offered",
  );
});

test("import merges sessions by id, never overwrites account data, and keeps the guest copy", () => {
  const s = memoryStorage();
  const guestSessions = JSON.stringify([
    session("shared", "2026-12-01T09:00:00.000Z"),
    session("guest-only", "2026-12-02T09:00:00.000Z"),
  ]);
  s.setItem(SESSIONS_KEY, guestSessions);
  s.setItem(
    privateKey(SESSIONS_KEY, ACCOUNT),
    JSON.stringify([
      session("shared", "2026-12-01T09:00:00.000Z"),
      session("acct", "2026-11-30T09:00:00.000Z"),
    ]),
  );
  s.setItem(STUDY_PLANS_KEY, '{"guest":"plans"}');
  s.setItem(PROFILE_KEY, '{"guest":"profile"}');
  s.setItem(privateKey(PROFILE_KEY, ACCOUNT), '{"account":"profile"}');
  importGuestData(s, ACCOUNT);
  const merged = JSON.parse(s.getItem(privateKey(SESSIONS_KEY, ACCOUNT))!);
  assert.deepEqual(
    merged.map((r: { id: string }) => r.id),
    ["guest-only", "shared", "acct"],
    "merged by id, newest first like saveSession, no duplicates",
  );
  assert.equal(s.getItem(privateKey(STUDY_PLANS_KEY, ACCOUNT)), '{"guest":"plans"}');
  assert.equal(s.getItem(privateKey(PROFILE_KEY, ACCOUNT)), '{"account":"profile"}');
  assert.equal(s.getItem(SESSIONS_KEY), guestSessions, "guest copy stays on the device");
});

test("corrupt session data on either side is skipped, not merged or overwritten", () => {
  const s = memoryStorage();
  s.setItem(SESSIONS_KEY, "not json");
  s.setItem(
    privateKey(SESSIONS_KEY, ACCOUNT),
    JSON.stringify([session("a", "2026-12-01T09:00:00.000Z")]),
  );
  assert.deepEqual(importableGuestData(s, ACCOUNT), []);
  importGuestData(s, ACCOUNT);
  assert.equal(JSON.parse(s.getItem(privateKey(SESSIONS_KEY, ACCOUNT))!).length, 1);
});
