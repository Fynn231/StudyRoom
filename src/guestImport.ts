import { privateKey } from "./privateStorage.js";
import { parseSessions, SESSIONS_KEY } from "./sessionRecords.js";
import { newestFirst } from "./progressMerge.js";
import { STUDY_PLANS_KEY } from "./savedStudyStore.js";
import { storageKey as HISTORY_KEY } from "./history.js";
import { DECK_KEY } from "./reviewDeck.js";
import { PROFILE_KEY } from "./profileModel.js";
import { MUSIC_PREFS_KEY } from "./musicPrefs.js";

/** Guest progress worth carrying into an account. Transient state (timer checkpoint,
 *  welcome flags) is deliberately excluded. */
export const IMPORTABLE_KEYS = [
  { key: SESSIONS_KEY, label: "completed sessions" },
  { key: STUDY_PLANS_KEY, label: "saved study plans" },
  { key: HISTORY_KEY, label: "reflection history" },
  { key: DECK_KEY, label: "review cards" },
  { key: PROFILE_KEY, label: "study profile" },
  { key: MUSIC_PREFS_KEY, label: "music preferences" },
  { key: "studyroom.lockedAtmosphere.v1", label: "LOCKED IN atmosphere" },
  { key: "studyroom.ambience.v2", label: "ambience settings" },
] as const;
export const IMPORT_DECISION_KEY = "studyroom.guestImport.v1";
const MAX_SESSIONS = 200;

/** Labels of guest data present on this device that the account doesn't already have
 *  (sessions count if any guest session is missing from the account). */
export function importableGuestData(storage: Storage, account: string): string[] {
  const labels: string[] = [];
  for (const { key, label } of IMPORTABLE_KEYS) {
    const guest = storage.getItem(privateKey(key, null));
    if (guest === null) continue;
    const mine = storage.getItem(privateKey(key, account));
    if (key === SESSIONS_KEY) {
      const g = parseSessions(guest);
      const m = parseSessions(mine);
      if (g.blocked || m.blocked) continue;
      const have = new Set(m.sessions.map((s) => s.id));
      if (g.sessions.some((s) => !have.has(s.id))) labels.push(label);
    } else if (mine === null) labels.push(label);
  }
  return labels;
}

/** Copy guest data into the account without overwriting anything the account has.
 *  Completed sessions merge by id (newest kept when over the cap). Guest copies stay. */
export function importGuestData(storage: Storage, account: string): void {
  for (const { key } of IMPORTABLE_KEYS) {
    const guest = storage.getItem(privateKey(key, null));
    if (guest === null) continue;
    const target = privateKey(key, account);
    const mine = storage.getItem(target);
    if (key === SESSIONS_KEY) {
      const g = parseSessions(guest);
      const m = parseSessions(mine);
      if (g.blocked || m.blocked) continue;
      const byId = new Map(m.sessions.map((s) => [s.id, s]));
      for (const s of g.sessions) if (!byId.has(s.id)) byId.set(s.id, s);
      const merged = [...byId.values()].sort(newestFirst).slice(0, MAX_SESSIONS);
      const raw = JSON.stringify(merged);
      storage.setItem(target, raw);
      if (storage.getItem(target) !== raw) throw Error("Import not confirmed");
    } else if (mine === null) {
      storage.setItem(target, guest);
      if (storage.getItem(target) !== guest) throw Error("Import not confirmed");
    }
  }
}
