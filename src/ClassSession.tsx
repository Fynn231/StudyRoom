import { useId, useState } from "react";
import { classLink, MAX_CLASS_CARDS, MAX_TOPICS, type ClassSession } from "./classLink.js";
import { parseCardLines } from "./reviewDeck.js";
import { useReviewDeck } from "./MethodTools.js";
import { METHODS, methodById, type MethodId } from "./studyMethods.js";

/** Shown when someone opens a class link. Nothing is applied until they choose to. */
export function ClassInvite({
  session,
  onUse,
  onDismiss,
}: {
  session: ClassSession | "invalid";
  onUse: (session: ClassSession) => void;
  onDismiss: () => void;
}) {
  const { add } = useReviewDeck();
  const [keep, setKeep] = useState(true);
  const [error, setError] = useState("");
  if (session === "invalid")
    return (
      <section className="class-invite" role="alert">
        <p>This class link is incomplete or damaged. Ask for it to be sent again.</p>
        <button type="button" onClick={onDismiss}>
          Dismiss
        </button>
      </section>
    );
  const m = methodById(session.method);
  return (
    <section className="class-invite" aria-labelledby="class-invite-title">
      <p className="eyebrow">A STUDY SESSION FOR YOU</p>
      <h2 id="class-invite-title">{session.title}</h2>
      {session.from && <p className="quiet-note">The link says it’s from {session.from}.</p>}
      <p>
        {m.name}, {session.minutes} minutes
        {session.topics.length > 0 && `. Topics: ${session.topics.join(", ")}`}
      </p>
      {session.note && <p className="class-note">{session.note}</p>}
      {session.cards.length > 0 && (
        <label className="storage-option">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          Save {session.cards.length} review {session.cards.length === 1 ? "card" : "cards"} in this
          browser
        </label>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="button-row">
        <button
          type="button"
          className="primary"
          onClick={() => {
            const failed = keep && session.cards.length ? add(session.cards) : "";
            if (failed) setError(failed);
            else onUse(session);
          }}
        >
          Set up this session
        </button>
        <button type="button" onClick={onDismiss}>
          No thanks
        </button>
      </div>
      <p className="quiet-note">
        Your timer won’t start until you start it. Whoever made this link can’t see your work.
      </p>
    </section>
  );
}

/** For professors, TAs and tutors: a ready-made session as a link, with no accounts or roster. */
export function ClassBuilder() {
  const id = useId();
  const [draft, setDraft] = useState({
    title: "",
    from: "",
    method: "recall" as MethodId,
    minutes: "25",
    note: "",
    topics: "",
    cards: "",
  });
  const [link, setLink] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const set = (change: Partial<typeof draft>) => {
    setDraft({ ...draft, ...change });
    setLink("");
    setMessage("");
    setError("");
  };
  async function make() {
    setMessage("");
    const { cards, badLine } = parseCardLines(draft.cards);
    const topics = draft.topics
      .split("\n")
      .map((t) => t.trim())
      .filter(Boolean);
    const problem =
      badLine !== null
        ? `Review card line ${badLine} needs a question, then |, then an answer.`
        : cards.length > MAX_CLASS_CARDS
          ? `Use up to ${MAX_CLASS_CARDS} review cards.`
          : topics.length > MAX_TOPICS || topics.some((t) => t.length > 60)
            ? `Use up to ${MAX_TOPICS} topics, 60 characters each.`
            : !/^\d{1,3}$/.test(draft.minutes) || +draft.minutes < 1 || +draft.minutes > 180
              ? "Enter 1 to 180 minutes."
              : "";
    const made = problem
      ? null
      : classLink(
          {
            title: draft.title.trim(),
            from: draft.from.trim(),
            method: draft.method,
            minutes: +draft.minutes,
            note: draft.note.trim(),
            topics,
            cards,
          },
          window.location.origin,
        );
    if (!made) {
      setError(problem || "That’s too much for one link. Shorten the cards or instructions.");
      return;
    }
    setLink(made);
    try {
      await navigator.clipboard.writeText(made);
      setMessage("Link copied. Paste it anywhere your students will see it.");
    } catch {
      setMessage("Link ready. Copy it from the box below.");
    }
  }
  return (
    <section className="class-builder" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Teaching a class or study group?</h2>
      <p>
        Build a study session and share it as a link. Students open it and get your method, topics
        and review cards. They don’t need accounts, and you can’t see their work.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void make();
        }}
      >
        <div>
          <label htmlFor={`${id}-name`}>Session title</label>
          <input
            id={`${id}-name`}
            required
            maxLength={100}
            value={draft.title}
            placeholder="Midterm 1 review"
            onChange={(e) => set({ title: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor={`${id}-from`}>From (optional)</label>
          <input
            id={`${id}-from`}
            maxLength={60}
            value={draft.from}
            placeholder="BIO 101"
            onChange={(e) => set({ from: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor={`${id}-method`}>Method</label>
          <select
            id={`${id}-method`}
            value={draft.method}
            onChange={(e) => {
              const method = e.target.value as MethodId;
              set({ method, minutes: String(methodById(method).minutes) });
            }}
          >
            {METHODS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-minutes`}>Minutes</label>
          <input
            id={`${id}-minutes`}
            type="number"
            min="1"
            max="180"
            value={draft.minutes}
            onChange={(e) => set({ minutes: e.target.value })}
          />
        </div>
        <div className="wide">
          <label htmlFor={`${id}-note`}>Instructions (optional)</label>
          <textarea
            id={`${id}-note`}
            rows={2}
            maxLength={500}
            value={draft.note}
            onChange={(e) => set({ note: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor={`${id}-topics`}>Topics, one per line (optional)</label>
          <textarea
            id={`${id}-topics`}
            rows={4}
            value={draft.topics}
            onChange={(e) => set({ topics: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor={`${id}-cards`}>Review cards, one per line (optional)</label>
          <textarea
            id={`${id}-cards`}
            rows={4}
            value={draft.cards}
            placeholder="What does ATP store? | Energy"
            onChange={(e) => set({ cards: e.target.value })}
          />
        </div>
        <button className="primary" disabled={!draft.title.trim()}>
          Copy class link
        </button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <p role="status">{message}</p>
      {link && <input aria-label="Class link" readOnly value={link} />}
      <p className="quiet-note">
        Everything you enter is inside the link, including the answers, so anyone who has it can
        read them.
      </p>
    </section>
  );
}
