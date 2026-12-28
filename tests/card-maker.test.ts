import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_SUGGESTED, suggestCards } from "../src/cardMaker.js";
import { isCardText, MAX_ANSWER } from "../src/reviewDeck.js";

test("finds cards from labelled lines, bullets and question | answer lines", () => {
  const { cards, extra } = suggestCards(
    [
      "Biology notes",
      "- Mitosis: cell division that makes two identical cells",
      "2. Osmosis - water moving across a membrane toward more solute",
      "What organelle makes energy? | The mitochondrion",
    ].join("\n"),
  );
  assert.equal(extra, 0);
  assert.deepEqual(cards, [
    {
      question: "What is Mitosis?",
      answer: "cell division that makes two identical cells",
    },
    {
      question: "What is Osmosis?",
      answer: "water moving across a membrane toward more solute",
    },
    { question: "What organelle makes energy?", answer: "The mitochondrion" },
  ]);
});

test("finds definitions inside sentences and skips vague ones", () => {
  const { cards } = suggestCards(
    "The heart is the organ that pumps blood around the body. It is very important to remember. This is the part we covered on Tuesday in lecture.",
  );
  assert.deepEqual(cards, [
    {
      question: "What is the heart?",
      answer: "The heart is the organ that pumps blood around the body.",
    },
  ]);
});

test("pairs a question line with the line after it, with or without Q:/A: labels", () => {
  const { cards } = suggestCards(
    ["Q: What is 2 + 2?", "A: 4", "Why is the sky blue?", "Air scatters blue light most."].join(
      "\n",
    ),
  );
  assert.deepEqual(cards, [
    { question: "What is 2 + 2?", answer: "4" },
    { question: "Why is the sky blue?", answer: "Air scatters blue light most." },
  ]);
});

test("every suggestion is a valid card, repeats are dropped and the list is capped", () => {
  const lines = Array.from(
    { length: MAX_SUGGESTED + 7 },
    (_, i) => `Term${i}: meaning of term ${i}`,
  );
  const { cards, extra } = suggestCards([...lines, lines[0]].join("\n"));
  assert.equal(cards.length, MAX_SUGGESTED);
  assert.equal(extra, 7);
  assert.ok(cards.every(isCardText));
  assert.equal(new Set(cards.map((c) => c.question)).size, cards.length);
  const long = suggestCards(`Big: ${"x".repeat(MAX_ANSWER + 5)}`);
  assert.deepEqual(long.cards, [], "an answer over the card limit is not suggested");
});

test("ordinary prose and empty input make no cards, and huge input stays fast", () => {
  assert.deepEqual(suggestCards(""), { cards: [], extra: 0 });
  assert.deepEqual(suggestCards("hello there\nsee you at 3"), { cards: [], extra: 0 });
  const started = Date.now();
  suggestCards(`${"a ".repeat(30000)}\n${"is ".repeat(9000)}`);
  assert.ok(Date.now() - started < 1000);
});

test("a sentence with an early colon does not become a nonsense card, and answers keep their text", () => {
  assert.deepEqual(
    suggestCards("Photosynthesis is the process: plants convert light into sugar.").cards.map(
      (c) => c.question,
    ),
    ["What is Photosynthesis?"],
  );
  assert.deepEqual(suggestCards("Who wrote it?\nA. Smith proposed the idea.").cards, [
    { question: "Who wrote it?", answer: "A. Smith proposed the idea." },
  ]);
});
