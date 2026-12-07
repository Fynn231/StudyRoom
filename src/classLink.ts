import { isCardText, type CardText } from "./reviewDeck.js";
import { isMethod, type MethodId } from "./studyMethods.js";
// A whole study session inside a link. Everything lives after the "#", which browsers
// never send to a server, so there is no account, roster or stored class data.
export type ClassSession = {
  title: string;
  from: string;
  method: MethodId;
  minutes: number;
  note: string;
  topics: string[];
  cards: CardText[];
};
export const CLASS_HASH = "#session=";
export const MAX_CLASS_CARDS = 20;
export const MAX_TOPICS = 8;
const MAX_LINK = 12000;
const text = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length <= max;
export function isClassSession(value: unknown): value is ClassSession {
  const s = value as ClassSession | null;
  return (
    !!s &&
    typeof s === "object" &&
    text(s.title, 100) &&
    !!s.title.trim() &&
    text(s.from, 60) &&
    isMethod(s.method) &&
    Number.isInteger(s.minutes) &&
    s.minutes >= 1 &&
    s.minutes <= 180 &&
    text(s.note, 500) &&
    Array.isArray(s.topics) &&
    s.topics.length <= MAX_TOPICS &&
    s.topics.every((t) => text(t, 60) && !!t.trim()) &&
    Array.isArray(s.cards) &&
    s.cards.length <= MAX_CLASS_CARDS &&
    s.cards.every(isCardText)
  );
}
/** Null when the session is invalid or too long to travel reliably in a link. */
export function classLink(session: ClassSession, origin: string): string | null {
  if (!isClassSession(session)) return null;
  const bytes = new TextEncoder().encode(JSON.stringify(session));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const code = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return code.length > MAX_LINK ? null : `${origin}/${CLASS_HASH}${code}`;
}
export function readClassHash(hash: string): ClassSession | "invalid" | null {
  if (!hash.startsWith(CLASS_HASH)) return null;
  const code = hash.slice(CLASS_HASH.length);
  if (code.length > MAX_LINK) return "invalid";
  try {
    const binary = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return isClassSession(value) ? value : "invalid";
  } catch {
    return "invalid";
  }
}
