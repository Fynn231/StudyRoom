import { parseSessions, type SessionRecord } from "./sessionRecords.js";
import { parseSavedPlans, SAVED_LIMITS, type SavedPlan } from "./savedStudyStore.js";

/** What progress sync carries. Reflections, notes, files and intentions are never included. */
export type Progress = { sessions: SessionRecord[]; plans: SavedPlan[] };
export const NO_PROGRESS: Progress = { sessions: [], plans: [] };
const MAX_SESSIONS = 200;

/** A problem the person can act on; the message is shown as written. */
export class ProgressError extends Error {}

// Postgres jsonb reorders keys, so rebuild every record in one fixed field order.
const cleanSession = (s: SessionRecord): SessionRecord => ({
  id: s.id,
  completedAt: s.completedAt,
  focusedMs: s.focusedMs,
  plannedMs: s.plannedMs,
  stepsDone: s.stepsDone,
  stepsTotal: s.stepsTotal,
  rating: s.rating,
  focusRating: s.focusRating,
});
const cleanPlan = (p: SavedPlan): SavedPlan => ({
  id: p.id,
  title: p.title,
  kind: p.kind,
  objectives: [...p.objectives],
  steps: p.steps.map((s) => ({
    id: s.id,
    title: s.title,
    instructions: s.instructions,
    minutes: s.minutes,
    done: s.done,
  })),
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
  keepUpdated: p.keepUpdated,
});
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** Newest first, the order the app stores and trims sessions in. */
export const newestFirst = (a: SessionRecord, b: SessionRecord) =>
  Date.parse(b.completedAt) - Date.parse(a.completedAt) || byId(a, b);

/** Reads stored values strictly: anything not fully understood throws. */
export function parseProgress(sessionsRaw: string | null, plansRaw: string | null): Progress {
  const { sessions, blocked } = parseSessions(sessionsRaw);
  if (blocked) throw new ProgressError("Session history can’t be read, so nothing was synced.");
  return {
    sessions: sessions.map(cleanSession).sort(newestFirst),
    plans: parseSavedPlans(plansRaw)
      .plans.map(cleanPlan)
      .sort((a, b) => a.createdAt - b.createdAt || byId(a, b)),
  };
}
export function parseSharedProgress(value: unknown): Progress {
  const data = value as { version?: unknown; sessions?: unknown; plans?: unknown } | null;
  if (
    !data ||
    data.version !== 1 ||
    !Array.isArray(data.sessions) ||
    !Array.isArray(data.plans) ||
    Object.keys(data).length !== 3
  )
    throw new ProgressError("Your synced copy needs a newer Study Room. Reload the page.");
  return parseProgress(
    JSON.stringify(data.sessions),
    JSON.stringify({ version: 1, plans: data.plans }),
  );
}
export const sameProgress = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Three-way merge by id. `base` is what both sides last agreed on, which is how a
 *  deletion (in base, gone from one side) differs from something new. */
function mergeItems<T extends { id: string }>(
  base: T[],
  local: T[],
  remote: T[],
  both: (base: T | undefined, local: T, remote: T) => T,
): T[] {
  const b = new Map(base.map((x) => [x.id, x]));
  const l = new Map(local.map((x) => [x.id, x]));
  const r = new Map(remote.map((x) => [x.id, x]));
  const out: T[] = [];
  for (const id of new Set([...l.keys(), ...r.keys()])) {
    const was = b.get(id),
      mine = l.get(id),
      theirs = r.get(id);
    if (mine && theirs) {
      if (was && sameProgress(mine, was)) out.push(theirs);
      else if (was && sameProgress(theirs, was)) out.push(mine);
      else out.push(both(was, mine, theirs));
    } else {
      // Present on one side only. An untouched item was deleted on the other side;
      // a new or since-edited one is kept, because losing work is worse than keeping it.
      const left = (mine ?? theirs)!;
      if (!was || !sameProgress(left, was)) out.push(left);
    }
  }
  return out;
}
const rating = (was: number | null | undefined, mine: number | null, theirs: number | null) =>
  mine === (was ?? null) ? theirs : mine;

export function mergeProgress(base: Progress, local: Progress, remote: Progress): Progress {
  const sessions = mergeItems(
    base.sessions,
    local.sessions,
    remote.sessions,
    (was, mine, theirs) => ({
      ...theirs,
      rating: rating(was?.rating, mine.rating, theirs.rating),
      focusRating: rating(was?.focusRating, mine.focusRating, theirs.focusRating),
    }),
  )
    .sort(newestFirst)
    .slice(0, MAX_SESSIONS);
  const plans = mergeItems(base.plans, local.plans, remote.plans, (_was, mine, theirs) =>
    theirs.updatedAt > mine.updatedAt ? theirs : mine,
  ).sort((a, b) => a.createdAt - b.createdAt || byId(a, b));
  // Never drop a plan to make room: the person chooses what goes.
  if (plans.length > SAVED_LIMITS.plans)
    throw new ProgressError(
      `Your devices have ${plans.length} different saved plans and the limit is ${SAVED_LIMITS.plans}. Delete ${plans.length - SAVED_LIMITS.plans} here, then sync again. Nothing was removed.`,
    );
  if (JSON.stringify({ version: 1, plans }).length > SAVED_LIMITS.payload)
    throw new ProgressError(
      "Your saved plans are too large together. Delete one here, then sync again. Nothing was removed.",
    );
  return { sessions, plans };
}
