import { useEffect, useRef } from "react";
import { MODES, type ModeId } from "./modes.js";
import { amount } from "./unlocks.js";

const Icon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path
      d="M12 3l2.4 5.6L20 9l-4.2 3.8L17 19l-5-3-5 3 1.200-6.200L4 9l5.600-.4Z"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
  </svg>
);

/** The header's way into the rooms: each one opens as you study. */
export function ModesMenu({
  studied,
  showcase,
  current,
  onEnter,
  onLeave,
}: {
  studied: number;
  showcase: boolean;
  current: ModeId | null;
  onEnter: (id: ModeId) => void;
  onLeave: () => void;
}) {
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const el = panel.current;
      if (!el?.open) return;
      // Check the event type, not `instanceof KeyboardEvent`: that global is missing outside a browser
      // (the jsdom unit tests) and differs across realms, so the old check threw a ReferenceError there.
      if (event.type === "keydown") {
        if ((event as KeyboardEvent).key !== "Escape") return;
        el.open = false;
        el.querySelector("summary")?.focus();
      } else if (!el.contains(event.target as Node)) el.open = false;
    };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close, true);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", close, true);
    };
  }, []);
  const next = MODES.find((m) => m.at > studied);
  const open = (at: number) => showcase || studied >= at;
  return (
    <details ref={panel} className="modes-menu">
      <summary>
        <Icon />
        <span className="modes-label">Modes</span>
      </summary>
      <div className="modes-card">
        <strong>Rooms to study in</strong>
        <p>
          Finished focus sessions open new rooms. {amount(studied)} studied so far
          {next ? `; ${amount(next.at - studied)} more opens ${next.name}.` : "."}
        </p>
        {current && (
          <button
            className="mode-item"
            onClick={() => {
              if (panel.current) panel.current.open = false;
              onLeave();
            }}
          >
            <strong>Back to normal</strong>
            <small>Leave this room</small>
          </button>
        )}
        {MODES.map((m) => (
          <button
            key={m.id}
            className="mode-item"
            aria-pressed={current === m.id}
            disabled={!open(m.at)}
            aria-label={open(m.at) ? `Enter ${m.name}` : undefined}
            onClick={() => {
              if (panel.current) panel.current.open = false;
              onEnter(m.id);
            }}
          >
            <i aria-hidden="true" style={{ background: m.accent }} />
            <span>
              <strong>{m.name}</strong>
              <small>
                {open(m.at) ? m.line : `Opens at ${amount(m.at)} · ${amount(m.at - studied)} to go`}
              </small>
            </span>
          </button>
        ))}
        <progress
          max={MODES[MODES.length - 1].at}
          value={Math.min(studied, MODES[MODES.length - 1].at)}
          aria-label="Progress to Locked In"
        />
      </div>
    </details>
  );
}
