// Suggests review cards from notes the person pasted. Runs in the browser with plain rules:
// no AI, no upload, nothing stored here. The person checks every suggestion before saving.
import { isCardText, MAX_ANSWER, MAX_QUESTION, type CardText } from "./reviewDeck.js";

export const MAX_NOTES = 20000;
export const MAX_SUGGESTED = 40;
const MAX_LINE = 600;

const bullet = /^\s*(?:[-*•·]|\d{1,3}[.)])\s+/;
const pronoun = /^(?:it|this|that|these|those|they|there|he|she|we|which|who|what|you|i)$/i;
const article = /^(?:the|a|an)\s+/i;
const defines =
  /^(.{2,80}?)\s+(?:is defined as|are defined as|refers to|means|is|are)\s+(.{12,})$/i;
const labelled = /^([^:|]{2,60}?)(?::|\s[-–—]\s)\s*(.{8,})$/;

const words = (text: string) => text.trim().split(/\s+/).length;
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();
/** A term is a short phrase, not a clause or a link. */
const isTerm = (term: string) =>
  words(term) <= 6 &&
  !/[.!?;,]$/.test(term.trim()) &&
  !/https?:|www\./i.test(term) &&
  !/\b(?:is|are|means|refers to)\b/i.test(term);

/** "Term: meaning", "Term - meaning" */
function fromLabel(line: string): CardText | null {
  const match = labelled.exec(line);
  if (!match) return null;
  const term = tidy(match[1]);
  if (!isTerm(term)) return null;
  return { question: `What is ${term}?`, answer: tidy(match[2]) };
}

/** "The mitochondrion is the part of a cell that makes energy." */
function fromSentence(sentence: string): CardText | null {
  if (sentence.length < 25 || sentence.length > MAX_ANSWER) return null;
  const match = defines.exec(sentence);
  if (!match) return null;
  const term = tidy(match[1]);
  const bare = term.replace(article, "");
  if (!isTerm(term) || pronoun.test(bare.split(" ")[0]) || /\b(?:and|but|if|when)\b/i.test(bare))
    return null;
  const asked = article.test(term) ? term[0].toLowerCase() + term.slice(1) : term;
  return { question: `What is ${asked}?`, answer: tidy(sentence) };
}

/** Looks at pasted notes and returns up to MAX_SUGGESTED cards, plus how many more were found. */
export function suggestCards(notes: string): { cards: CardText[]; extra: number } {
  const lines = notes
    .slice(0, MAX_NOTES)
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(bullet, "").trim())
    .filter(Boolean);
  const found: CardText[] = [];
  const seen = new Set<string>();
  const keep = (card: CardText | null) => {
    if (!card || !isCardText(card)) return;
    const key = card.question.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    found.push(card);
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > MAX_LINE) {
      // A pasted paragraph: look at its sentences one at a time.
      for (const sentence of line.split(/(?<=[.!?])\s+(?=[A-Z0-9“"])/)) {
        if (sentence.length <= MAX_LINE) keep(fromSentence(sentence));
      }
      continue;
    }
    const bar = line.indexOf("|");
    if (bar > 0) {
      keep({ question: line.slice(0, bar).trim(), answer: line.slice(bar + 1).trim() });
      continue;
    }
    const asked = /^(?:q(?:uestion)?\s*:\s*)?(.+\?)$/i.exec(line);
    const reply = lines[i + 1] ? /^(?:a(?:nswer)?\s*:\s*)?(.+)$/i.exec(lines[i + 1]) : null;
    if (asked && reply && !reply[1].endsWith("?") && asked[1].length <= MAX_QUESTION) {
      keep({ question: asked[1].trim(), answer: reply[1].trim() });
      i++;
      continue;
    }
    const before = found.length;
    keep(fromLabel(line));
    if (found.length > before) continue;
    for (const sentence of line.split(/(?<=[.!?])\s+(?=[A-Z0-9“"])/)) keep(fromSentence(sentence));
  }
  return { cards: found.slice(0, MAX_SUGGESTED), extra: Math.max(0, found.length - MAX_SUGGESTED) };
}
