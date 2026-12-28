import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { usePrivateKey, usePrivateStorage, STORED_EVENT } from "./privateStorage.js";
import {
  addCards,
  DECK_KEY,
  dueCards,
  gradeCard,
  MAX_ANSWER,
  MAX_CARDS,
  MAX_QUESTION,
  readDeck,
  writeDeck,
  type CardText,
  type ReviewCard,
} from "./reviewDeck.js";
import { MAX_NOTES, suggestCards } from "./cardMaker.js";
import { StageThumb } from "./StageScene.js";
import { METHODS, methodById, type MethodId } from "./studyMethods.js";

export function useReviewDeck() {
  const storage = usePrivateStorage(),
    key = usePrivateKey(DECK_KEY);
  const [deck, setDeck] = useState(() => readDeck(storage));
  useEffect(() => {
    const read = () => setDeck(readDeck(storage));
    const stored = (event: Event) => {
      if ((event as CustomEvent<string>).detail === key) read();
    };
    const other = (event: StorageEvent) => {
      if (event.key === key || event.key === null) read();
    };
    window.addEventListener(STORED_EVENT, stored);
    window.addEventListener("storage", other);
    return () => {
      window.removeEventListener(STORED_EVENT, stored);
      window.removeEventListener("storage", other);
    };
  }, [storage, key]);
  /** Always edits the stored copy, so two open tabs don't undo each other. */
  const change = useCallback(
    (edit: (deck: ReviewCard[]) => ReviewCard[] | null): string => {
      const current = readDeck(storage);
      if (!current) return "Your saved cards can’t be read, so nothing was changed.";
      const next = edit(current);
      if (!next) return `That didn’t fit. A deck holds up to ${MAX_CARDS} cards.`;
      return writeDeck(storage, next) ? "" : "This browser wouldn’t save the change.";
    },
    [storage],
  );
  const add = useCallback(
    (cards: CardText[]) => change((current) => addCards(current, cards, Date.now())),
    [change],
  );
  return { deck, change, add };
}
type Deck = ReturnType<typeof useReviewDeck>;

export function MethodPicker({
  method,
  onChoose,
}: {
  method: MethodId;
  onChoose: (id: MethodId) => void;
}) {
  return (
    <section className="method-picker" aria-label="Study method">
      {METHODS.map((m) => (
        <button
          key={m.id}
          type="button"
          aria-pressed={m.id === method}
          onClick={() => onChoose(m.id)}
        >
          <StageThumb method={m.id} />
          <span>
            <strong>{m.name}</strong>
            <small>{m.short}</small>
          </span>
        </button>
      ))}
    </section>
  );
}

function CardForm({
  deck,
  question = "Question",
  answer = "Answer",
  title = "Make a review card",
}: {
  deck: Deck;
  question?: string;
  answer?: string;
  title?: string;
}) {
  const id = useId();
  const [draft, setDraft] = useState({ question: "", answer: "" });
  const [message, setMessage] = useState("");
  return (
    <form
      className="card-form"
      onSubmit={(e) => {
        e.preventDefault();
        const error = deck.add([draft]);
        setMessage(error || "Saved. It’s waiting in Spaced Review.");
        if (!error) setDraft({ question: "", answer: "" });
      }}
    >
      <h3>{title}</h3>
      <label htmlFor={`${id}-q`}>{question}</label>
      <input
        id={`${id}-q`}
        value={draft.question}
        maxLength={MAX_QUESTION}
        autoComplete="off"
        onChange={(e) => setDraft({ ...draft, question: e.target.value })}
      />
      <label htmlFor={`${id}-a`}>{answer}</label>
      <textarea
        id={`${id}-a`}
        rows={2}
        value={draft.answer}
        maxLength={MAX_ANSWER}
        onChange={(e) => setDraft({ ...draft, answer: e.target.value })}
      />
      <button disabled={!draft.question.trim() || !draft.answer.trim()}>Save card</button>
      <p role="status" className="quiet-note">
        {message || "Cards are saved in this browser only."}
      </p>
    </form>
  );
}

function NotesToCards({ deck }: { deck: Deck }) {
  const id = useId();
  const [notes, setNotes] = useState("");
  const [found, setFound] = useState<{ cards: CardText[]; extra: number } | null>(null);
  const [chosen, setChosen] = useState<boolean[]>([]);
  const [message, setMessage] = useState("");
  const notesBox = useRef<HTMLTextAreaElement>(null);
  const picked = found ? found.cards.filter((_, i) => chosen[i]) : [];
  return (
    <details className="card-maker">
      <summary>Make cards from your notes</summary>
      <p className="quiet-note">
        Paste class notes, lecture text or practice problems. The more of your own material you add,
        the better the cards fit your class. Your notes stay in this browser: nothing is uploaded or
        sent to AI.
      </p>
      <label htmlFor={`${id}-notes`}>Your notes</label>
      <textarea
        id={`${id}-notes`}
        ref={notesBox}
        rows={6}
        value={notes}
        maxLength={MAX_NOTES}
        placeholder={
          "Term: what it means\nThe heart is the organ that pumps blood.\nQuestion? | Answer"
        }
        onChange={(e) => {
          setNotes(e.target.value);
          setFound(null);
          setMessage("");
        }}
      />
      <button
        type="button"
        disabled={!notes.trim()}
        onClick={() => {
          const result = suggestCards(notes);
          setFound(result);
          setChosen(result.cards.map(() => true));
          setMessage("");
        }}
      >
        Find cards
      </button>
      {found && found.cards.length === 0 && (
        <p role="status" className="quiet-note">
          No cards found. Try lines like “Term: meaning”, “Question? | Answer”, or sentences like “X
          is …”.
        </p>
      )}
      {found && found.cards.length > 0 && (
        <div className="card-suggestions">
          <p role="status">
            Found {found.cards.length} {found.cards.length === 1 ? "card" : "cards"}
            {found.extra > 0 ? ` (${found.extra} more left out; save these, then paste again)` : ""}
            . Untick any that are wrong, and check the rest against your class material.
          </p>
          <ul>
            {found.cards.map((card, i) => (
              <li key={`${i}-${card.question}`}>
                <label>
                  <input
                    type="checkbox"
                    checked={!!chosen[i]}
                    onChange={(e) =>
                      setChosen(chosen.map((value, at) => (at === i ? e.target.checked : value)))
                    }
                  />
                  <span>
                    <strong>{card.question}</strong>
                    <span>{card.answer}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="primary"
            disabled={picked.length === 0}
            onClick={() => {
              const have = new Set(
                (deck.deck ?? []).map((c) => `${c.question.trim()}\n${c.answer.trim()}`),
              );
              const added = picked.filter(
                (c) => !have.has(`${c.question.trim()}\n${c.answer.trim()}`),
              ).length;
              const error = deck.add(picked);
              setMessage(
                error ||
                  (added === 0
                    ? "Those cards were already in your deck."
                    : `Saved ${added} ${added === 1 ? "card" : "cards"}.`),
              );
              if (!error) {
                setFound(null);
                setNotes("");
                notesBox.current?.focus();
              }
            }}
          >
            Save {picked.length} {picked.length === 1 ? "card" : "cards"}
          </button>
        </div>
      )}
      {notes.length >= MAX_NOTES && (
        <p className="quiet-note">
          Only the first {MAX_NOTES.toLocaleString()} characters are used. Paste the rest in a
          second batch.
        </p>
      )}
      <p role="status" className="quiet-note">
        {message}
      </p>
    </details>
  );
}

function ParkingLot() {
  const id = useId();
  const [thought, setThought] = useState("");
  const [parked, setParked] = useState<string[]>([]);
  return (
    <div>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!thought.trim()) return;
          setParked([...parked, thought.trim()]);
          setThought("");
        }}
      >
        <label htmlFor={`${id}-thought`}>Park a distracting thought</label>
        <div>
          <input
            id={`${id}-thought`}
            value={thought}
            maxLength={200}
            autoComplete="off"
            placeholder="Reply to Sam"
            onChange={(e) => setThought(e.target.value)}
          />
          <button>Park it</button>
        </div>
      </form>
      {parked.length > 0 && (
        <ul className="parked" aria-label="Parked thoughts">
          {parked.map((text, i) => (
            <li key={i}>
              <span>{text}</span>
              <button
                type="button"
                aria-label={`Done: ${text}`}
                onClick={() => setParked(parked.filter((_, n) => n !== i))}
              >
                Done
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RecallTool({ deck }: { deck: Deck }) {
  const id = useId();
  const [text, setText] = useState("");
  const [checking, setChecking] = useState(false);
  return (
    <div>
      <label htmlFor={`${id}-recall`}>Everything you remember, notes closed</label>
      <textarea
        id={`${id}-recall`}
        rows={6}
        value={text}
        readOnly={checking}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="button" disabled={!text.trim()} onClick={() => setChecking(!checking)}>
        {checking ? "Keep writing" : "Check against my notes"}
      </button>
      {checking && (
        <>
          <p>Open your notes and compare. Each thing you left out is worth a card.</p>
          <CardForm deck={deck} title="Save something you missed" />
        </>
      )}
    </div>
  );
}

function SpacedTool({ deck }: { deck: Deck }) {
  const [shown, setShown] = useState<string | null>(null);
  const [error, setError] = useState("");
  const cards = deck.deck;
  if (!cards)
    return (
      <p role="alert" className="error">
        Your saved cards can’t be read in this browser. Nothing was overwritten.
      </p>
    );
  const due = dueCards(cards, Date.now());
  const card = due[0];
  const grade = (known: boolean) => {
    setError(deck.change((current) => gradeCard(current, card.id, known, Date.now())));
    setShown(null);
  };
  const next = cards.length ? Math.min(...cards.map((c) => c.due)) : 0;
  return (
    <div>
      {card ? (
        <section className="review-card" aria-label="Card to review">
          <p className="quiet-note">{due.length} due now</p>
          <p className="review-question">{card.question}</p>
          {shown === card.id ? (
            <>
              <p className="review-answer" role="status">
                {card.answer}
              </p>
              <div className="button-row">
                <button type="button" className="primary" onClick={() => grade(true)}>
                  I knew it
                </button>
                <button type="button" onClick={() => grade(false)}>
                  Missed it
                </button>
              </div>
            </>
          ) : (
            <button type="button" onClick={() => setShown(card.id)}>
              Show answer
            </button>
          )}
        </section>
      ) : (
        <p role="status">
          {cards.length
            ? `You’re caught up. Next review: ${new Date(next).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}.`
            : "No cards yet. Make your first one below."}
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <CardForm deck={deck} />
      <NotesToCards deck={deck} />
      {cards.length > 0 && (
        <details className="deck-list">
          <summary>All cards ({cards.length})</summary>
          <ul>
            {cards.map((c) => (
              <li key={c.id}>
                <span>{c.question}</span>
                <button
                  type="button"
                  aria-label={`Delete card: ${c.question}`}
                  onClick={() =>
                    setError(deck.change((current) => current.filter((x) => x.id !== c.id)))
                  }
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => {
              if (window.confirm(`Delete all ${cards.length} cards? This can’t be undone.`))
                setError(deck.change(() => []));
            }}
          >
            Delete all cards
          </button>
        </details>
      )}
    </div>
  );
}

function ExplainTool({ deck }: { deck: Deck }) {
  const id = useId();
  const [text, setText] = useState("");
  return (
    <div>
      <label htmlFor={`${id}-explain`}>Explain it to someone who’s never heard of it</label>
      <textarea
        id={`${id}-explain`}
        rows={6}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <ul className="prompts">
        <li>Did you use a term without saying what it means?</li>
        <li>Can you give an everyday example?</li>
        <li>Can you say why it’s true, not just that it is?</li>
      </ul>
      <CardForm deck={deck} title="Save where you got stuck" />
    </div>
  );
}

function ProblemTool({ deck }: { deck: Deck }) {
  const [score, setScore] = useState({ solved: 0, missed: 0 });
  return (
    <div>
      <div className="button-row">
        <button type="button" onClick={() => setScore({ ...score, solved: score.solved + 1 })}>
          Solved one
        </button>
        <button type="button" onClick={() => setScore({ ...score, missed: score.missed + 1 })}>
          Missed one
        </button>
      </div>
      <p role="status">
        {score.solved} solved, {score.missed} missed
      </p>
      <CardForm
        deck={deck}
        title="Learn from a miss"
        question="The problem"
        answer="What went wrong, and what works"
      />
    </div>
  );
}

function MixedTool({
  elapsedMs,
  durationMs,
  preset,
}: {
  elapsedMs: number;
  durationMs: number;
  preset: string[];
}) {
  const id = useId();
  const [text, setText] = useState(preset.join("\n"));
  useEffect(() => {
    if (preset.length) setText(preset.join("\n"));
  }, [preset]);
  const [turn, setTurn] = useState({ index: 0, since: 0 });
  const topics = text
    .split("\n")
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 12);
  // Two passes through the list per session, but never under five minutes a turn.
  const block = Math.max(5, Math.round(durationMs / 60000 / Math.max(1, topics.length * 2)));
  const since = elapsedMs < turn.since ? 0 : turn.since;
  const ready = elapsedMs - since >= block * 60000;
  return (
    <div>
      <label htmlFor={`${id}-topics`}>Topics to rotate, one per line</label>
      <textarea
        id={`${id}-topics`}
        rows={4}
        value={text}
        placeholder={"Derivatives\nIntegrals\nLimits"}
        onChange={(e) => setText(e.target.value)}
      />
      {topics.length > 1 ? (
        <div className="now-topic">
          <p>
            Now: <strong>{topics[turn.index % topics.length]}</strong>
          </p>
          <p role="status">
            {ready
              ? "Finish the problem you’re on, then switch."
              : `Switch about every ${block} minutes.`}
          </p>
          <button
            type="button"
            className={ready ? "primary" : undefined}
            onClick={() => setTurn({ index: turn.index + 1, since: elapsedMs })}
          >
            Next: {topics[(turn.index + 1) % topics.length]}
          </button>
        </div>
      ) : (
        <p className="quiet-note">Add at least two topics.</p>
      )}
    </div>
  );
}

function ExamTool({
  deck,
  elapsedMs,
  durationMs,
}: {
  deck: Deck;
  elapsedMs: number;
  durationMs: number;
}) {
  const id = useId();
  const [value, setValue] = useState("20");
  const [missed, setMissed] = useState<number[]>([]);
  const [marking, setMarking] = useState(false);
  const count = /^\d{1,3}$/.test(value) && +value >= 1 && +value <= 100 ? +value : null;
  const each = count ? durationMs / count : 0;
  const pace = `${Math.floor(each / 60000)}:${String(Math.floor((each % 60000) / 1000)).padStart(2, "0")}`;
  const wrong = missed.filter((n) => count !== null && n <= count).length;
  return (
    <div>
      <label htmlFor={`${id}-count`}>How many questions?</label>
      <input
        id={`${id}-count`}
        type="number"
        min="1"
        max="100"
        value={value}
        aria-invalid={count === null}
        onChange={(e) => setValue(e.target.value)}
      />
      {count === null ? (
        <p role="alert" className="error">
          Enter a whole number from 1 to 100.
        </p>
      ) : (
        <>
          <p>
            {pace} per question.{" "}
            {elapsedMs > 0 && elapsedMs < durationMs && (
              <strong>
                Aim to be on question {Math.min(count, Math.floor(elapsedMs / each) + 1)}.
              </strong>
            )}
          </p>
          <button type="button" aria-expanded={marking} onClick={() => setMarking(!marking)}>
            {marking ? "Hide marking" : "Mark my answers"}
          </button>
          {marking && (
            <>
              <p>Select each question you got wrong.</p>
              <div className="mark-grid" role="group" aria-label="Questions you got wrong">
                {Array.from({ length: count }, (_, i) => i + 1).map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-label={`Question ${n}`}
                    aria-pressed={missed.includes(n)}
                    onClick={() =>
                      setMissed(missed.includes(n) ? missed.filter((m) => m !== n) : [...missed, n])
                    }
                  >
                    {n}
                  </button>
                ))}
              </div>
              <p role="status">
                <strong>
                  {count - wrong} of {count} right
                </strong>
              </p>
              <CardForm deck={deck} title="Save one you got wrong" />
            </>
          )}
        </>
      )}
    </div>
  );
}

export function MethodTool({
  method,
  elapsedMs,
  durationMs,
  topics,
}: {
  method: MethodId;
  elapsedMs: number;
  durationMs: number;
  topics: string[];
}) {
  const deck = useReviewDeck();
  const m = methodById(method);
  // Every tool stays mounted, so switching methods never loses what you typed.
  const tools: [MethodId[], ReactNode][] = [
    [["pomodoro", "deep"], <ParkingLot />],
    [["recall"], <RecallTool deck={deck} />],
    [["spaced"], <SpacedTool deck={deck} />],
    [["explain"], <ExplainTool deck={deck} />],
    [["problems"], <ProblemTool deck={deck} />],
    [["mixed"], <MixedTool elapsedMs={elapsedMs} durationMs={durationMs} preset={topics} />],
    [["exam"], <ExamTool deck={deck} elapsedMs={elapsedMs} durationMs={durationMs} />],
  ];
  return (
    <section className="method-tool" aria-labelledby="method-tool-title">
      <h2 id="method-tool-title">{m.name}</h2>
      <p>{m.how}</p>
      {tools.map(([ids, tool]) => (
        <div key={ids[0]} hidden={!ids.includes(method)}>
          {tool}
        </div>
      ))}
    </section>
  );
}
