import { privateKey } from "./privateStorage.js";
import { SESSIONS_KEY } from "./sessionRecords.js";
import { STUDY_PLANS_KEY } from "./savedStudyStore.js";
import {
  mergeProgress,
  NO_PROGRESS,
  parseProgress,
  parseSharedProgress,
  ProgressError,
  sameProgress,
  type Progress,
} from "./progressMerge.js";

export type SyncAccount = { owner: string; url: string; anonKey: string; token: string };
export type SyncedCopy = { copyId: string; revision: number; data: Progress };
export const SYNC_KEY = "studyroom.progressSync.v1";
/** The table isn't installed on this site, so sync isn't offered. */
export class SyncUnavailable extends Error {}

// ---- This device's choice, plus the last version it agreed on with the account. ----
type SyncState = { on: true; copyId: string | null; base: Progress };
export function readSyncState(storage: Storage, owner: string): SyncState | "off" | null {
  const raw = storage.getItem(privateKey(SYNC_KEY, owner));
  if (raw === null || raw === "off") return raw;
  try {
    const value = JSON.parse(raw);
    return {
      on: true,
      copyId: typeof value.copyId === "string" ? value.copyId : null,
      base: parseSharedProgress(value.base),
    };
  } catch {
    // Still on, but with nothing agreed: the next merge only adds, never deletes.
    return { on: true, copyId: null, base: NO_PROGRESS };
  }
}
export function writeSyncState(
  storage: Storage,
  owner: string,
  state: "off" | { copyId: string | null; base: Progress },
) {
  storage.setItem(
    privateKey(SYNC_KEY, owner),
    state === "off"
      ? "off"
      : JSON.stringify({ copyId: state.copyId, base: { version: 1, ...state.base } }),
  );
}
const readLocal = (storage: Storage, owner: string) =>
  parseProgress(
    storage.getItem(privateKey(SESSIONS_KEY, owner)),
    storage.getItem(privateKey(STUDY_PLANS_KEY, owner)),
  );
function writeLocal(storage: Storage, owner: string, before: Progress, next: Progress) {
  const put = (key: string, value: string | null) => {
    const target = privateKey(key, owner);
    if (value === null) storage.removeItem(target);
    else storage.setItem(target, value);
    if (storage.getItem(target) !== value) throw Error("Local save not confirmed");
  };
  const sessions = !sameProgress(before.sessions, next.sessions);
  const plans = !sameProgress(before.plans, next.plans);
  if (sessions) put(SESSIONS_KEY, next.sessions.length ? JSON.stringify(next.sessions) : null);
  if (plans)
    put(
      STUDY_PLANS_KEY,
      next.plans.length ? JSON.stringify({ version: 1, plans: next.plans }) : null,
    );
  return sessions || plans;
}

// ---- The account's copy. Uses the person's own token; row-level security is the boundary. ----
async function request(
  account: SyncAccount,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  signal: AbortSignal,
  match: SyncedCopy | null = null,
  data?: Progress,
): Promise<SyncedCopy | null> {
  const base = new URL(account.url);
  if (base.protocol !== "https:" || base.username || base.password)
    throw Error("Invalid account endpoint");
  const url = new URL("/rest/v1/studyroom_progress", base);
  url.searchParams.set("select", "copy_id,revision,data");
  if (method !== "POST") url.searchParams.set("user_id", `eq.${account.owner}`);
  if (match) {
    url.searchParams.set("copy_id", `eq.${match.copyId}`);
    url.searchParams.set("revision", `eq.${match.revision}`);
  }
  const response = await fetch(url, {
    method,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    headers: {
      apikey: account.anonKey,
      Authorization: `Bearer ${account.token}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    ...(data
      ? {
          body: JSON.stringify({
            ...(method === "POST" ? { user_id: account.owner } : {}),
            data: { version: 1, ...data },
          }),
        }
      : {}),
  });
  if (response.status === 404) throw new SyncUnavailable("Progress sync is not installed");
  if (method === "POST" && response.status === 409) return null; // another device created it first
  if (!response.ok) throw Error("Progress sync request failed");
  const rows: unknown = await response.json();
  if (!Array.isArray(rows) || rows.length > 1) throw Error("Invalid progress response");
  if (!rows.length) return null;
  const row = rows[0];
  if (typeof row?.copy_id !== "string" || !Number.isSafeInteger(row.revision))
    throw Error("Invalid progress response");
  return {
    copyId: row.copy_id,
    revision: row.revision,
    // Deleting must work even for a copy this version can't read.
    data: method === "DELETE" ? NO_PROGRESS : parseSharedProgress(row.data),
  };
}
export const loadCopy = (account: SyncAccount, signal: AbortSignal) =>
  request(account, "GET", signal);
export const deleteCopy = (account: SyncAccount, signal: AbortSignal) =>
  request(account, "DELETE", signal);

/** One tab at a time per account; the revision check covers other devices. */
export async function withSyncLock<T>(owner: string, run: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  return locks ? await locks.request(`studyroom-progress-${owner}`, run) : run();
}

export type SyncResult = { status: "off" | "deleted" | "synced"; changed: boolean; again: boolean };
/** Brings this device and the account to the same progress. Safe to repeat at any point. */
export async function syncProgress(
  storage: Storage,
  owner: string,
  account: () => SyncAccount,
  signal: AbortSignal,
): Promise<SyncResult> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const copy = await loadCopy(account(), signal);
    signal.throwIfAborted();
    const state = readSyncState(storage, owner);
    if (!state || state === "off") return { status: "off", changed: false, again: false };
    if (!copy && state.copyId) {
      // Someone deleted the synced copy. That is not a request to erase this device.
      writeSyncState(storage, owner, "off");
      return { status: "deleted", changed: false, again: false };
    }
    const local = readLocal(storage, owner);
    const remote = copy?.data ?? NO_PROGRESS;
    // A different copy shares no history with this device, so only add.
    const base = copy && copy.copyId === state.copyId ? state.base : NO_PROGRESS;
    const merged = mergeProgress(base, local, remote);
    let saved = copy;
    if (!copy) saved = await request(account(), "POST", signal, null, merged);
    else if (!sameProgress(merged, remote))
      saved = await request(account(), "PATCH", signal, copy, merged);
    signal.throwIfAborted();
    if (!saved) continue; // another device got there first: read again and re-merge
    if (!sameProgress(saved.data, merged)) throw Error("Progress save not confirmed");
    // Keep anything finished or ticked here while the request was in flight.
    const now = readLocal(storage, owner);
    const next = sameProgress(now, local) ? merged : mergeProgress(local, now, merged);
    const changed = writeLocal(storage, owner, now, next);
    writeSyncState(storage, owner, { copyId: saved.copyId, base: merged });
    return { status: "synced", changed, again: !sameProgress(next, merged) };
  }
  throw new ProgressError("Another device is syncing right now. Try again in a moment.");
}
