// Review cards the person chose to keep. Device only: never synced, uploaded or sent to AI.
export const DECK_KEY = "studyroom.reviewDeck.v1";
export const MAX_CARDS = 500;
export const INTERVALS = [1, 3, 7, 14, 30];
export type ReviewCard = {
  id: string;
  question: string;
  answer: string;
  /** Times known in a row, up to INTERVALS.length. */
  box: number;
  due: number;
};
export type CardText = Pick<ReviewCard, "question" | "answer">;
export const MAX_QUESTION = 300;
export const MAX_ANSWER = 600;

const isText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;
export const isCardText = (value: unknown): value is CardText => {
  const card = value as CardText | null;
  return (
    !!card &&
    typeof card === "object" &&
    isText(card.question, MAX_QUESTION) &&
    isText(card.answer, MAX_ANSWER)
  );
};
const isCard = (value: unknown): value is ReviewCard => {
  const card = value as ReviewCard;
  return (
    isCardText(value) &&
    isText(card.id, 64) &&
    Number.isInteger(card.box) &&
    card.box >= 0 &&
    card.box <= INTERVALS.length &&
    Number.isSafeInteger(card.due)
  );
};
/** Null means the stored deck is unreadable, so callers must not overwrite it. */
export function readDeck(storage: Pick<Storage, "getItem">): ReviewCard[] | null {
  try {
    const value = JSON.parse(storage.getItem(DECK_KEY) ?? "[]");
    return Array.isArray(value) && value.length <= MAX_CARDS && value.every(isCard) ? value : null;
  } catch {
    return null;
  }
}
export function writeDeck(
  storage: Pick<Storage, "getItem" | "setItem">,
  deck: ReviewCard[],
): boolean {
  try {
    const raw = JSON.stringify(deck);
    storage.setItem(DECK_KEY, raw);
    return storage.getItem(DECK_KEY) === raw;
  } catch {
    return false;
  }
}
/** Adds cards due now, skipping exact repeats. Returns null if they would not all fit. */
export function addCards(deck: ReviewCard[], cards: CardText[], now: number): ReviewCard[] | null {
  const key = (card: CardText) => JSON.stringify([card.question.trim(), card.answer.trim()]);
  const have = new Set(deck.map(key));
  const added: ReviewCard[] = [];
  for (const card of cards) {
    if (!isCardText(card)) return null;
    if (have.has(key(card))) continue;
    have.add(key(card));
    added.push({
      id: crypto.randomUUID(),
      question: card.question.trim(),
      answer: card.answer.trim(),
      box: 0,
      due: now,
    });
  }
  const next = [...deck, ...added];
  return next.length > MAX_CARDS ? null : next;
}
/** Known cards return at the start of a later day; missed cards stay due and go to the back. */
export function gradeCard(
  deck: ReviewCard[],
  id: string,
  known: boolean,
  now: number,
): ReviewCard[] {
  const card = deck.find((c) => c.id === id);
  if (!card) return deck;
  if (!known) return [...deck.filter((c) => c.id !== id), { ...card, box: 0, due: now }];
  const box = Math.min(card.box + 1, INTERVALS.length);
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() + INTERVALS[box - 1]);
  return deck.map((c) => (c.id === id ? { ...c, box, due: day.getTime() } : c));
}
export const dueCards = (deck: ReviewCard[], now: number) => deck.filter((c) => c.due <= now);
/** One card per line, "question | answer". */
export function parseCardLines(text: string): { cards: CardText[]; badLine: number | null } {
  const cards: CardText[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const at = lines[i].indexOf("|");
    const card = { question: lines[i].slice(0, at).trim(), answer: lines[i].slice(at + 1).trim() };
    if (at < 0 || !isCardText(card)) return { cards, badLine: i + 1 };
    cards.push(card);
  }
  return { cards, badLine: null };
}
