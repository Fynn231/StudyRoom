import { loadSessions } from "./sessionRecords.js";
import { LOCKED_IN_AT, MODES } from "./modes.js";

// What studying opens up. Counted from completed focus time on this device
// (or account), and never taken back when old history is trimmed or cleared.
export const STUDIED_KEY = "studyroom.studiedMinutes.v1";
export { LOCKED_IN_AT };

export function studiedMinutes(storage: Pick<Storage, "getItem" | "setItem">): number {
  let saved = 0;
  try {
    const value = Number(storage.getItem(STUDIED_KEY));
    if (Number.isSafeInteger(value) && value > 0) saved = value;
  } catch {
    return 0;
  }
  const total = Math.round(
    loadSessions(storage).sessions.reduce((sum, s) => sum + s.focusedMs, 0) / 60000,
  );
  if (total <= saved) return saved;
  try {
    storage.setItem(STUDIED_KEY, String(total));
  } catch {
    /* counted again next time */
  }
  return total;
}

export function amount(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
}

/** What just opened between two totals, and what comes next. */
export function unlockNews(before: number, after: number) {
  const opened = MODES.filter((m) => m.at > before && m.at <= after).map((m) => `${m.name} room`);
  const next = MODES.find((m) => m.at > after);
  return {
    opened,
    next: next ? { name: `the ${next.name} room`, minutes: next.at - after } : null,
  };
}
