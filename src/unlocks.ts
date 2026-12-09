import { loadSessions } from "./sessionRecords.js";

// What studying opens up. Counted from completed focus time on this device
// (or account), and never taken back when old history is trimmed or cleared.
export const STUDIED_KEY = "studyroom.studiedMinutes.v1";
export const LOCKED_IN_AT = 50;
export const ATMOSPHERE_AT = {
  "obsidian-static": 0,
  "ember-column": 0,
  "contour-drift": 0,
  undertow: 100,
  "shard-field": 100,
  "halftone-pulse": 180,
  "orbital-ash": 180,
  "wireframe-drift": 300,
  "frost-lattice": 300,
  "aurora-fold": 480,
  "signal-sweep": 480,
  "eclipse-bloom": 720,
  "midnight-rain": 1020,
  "deep-field": 1500,
  "event-horizon": 2100,
} as const;

export function studiedMinutes(storage: Pick<Storage, "getItem" | "setItem">): number {
  let saved = 0;
  try {
    const value = Number(storage.getItem(STUDIED_KEY));
    if (Number.isSafeInteger(value) && value > 0) saved = value;
  } catch {
    return 0;
  }
  // Half a minute of grace, so two 25-minute rounds always count as 50.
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

/** The next thing to open, and everything opened between two totals. */
export function unlockNews(before: number, after: number, names: Record<string, string>) {
  const all: Array<[number, string]> = [
    [LOCKED_IN_AT, "Locked In mode"],
    ...Object.entries(ATMOSPHERE_AT)
      .filter(([, at]) => at > 0)
      .map(([id, at]): [number, string] => [at, names[id] ?? id]),
  ];
  all.sort((a, b) => a[0] - b[0]);
  const opened = all.filter(([at]) => at > before && at <= after).map(([, name]) => name);
  const next = all.find(([at]) => at > after);
  return { opened, next: next ? { name: next[1], minutes: next[0] - after } : null };
}
