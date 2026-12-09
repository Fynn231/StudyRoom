import { useEffect, useRef } from "react";
import { amount, LOCKED_IN_AT } from "./unlocks.js";

const Lock = ({ open = false }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="currentColor" />
    <path
      d={open ? "M8 10.5V7a4 4 0 0 1 7.700-1.500" : "M8 10.5V8a4 4 0 0 1 8 0v2.5"}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    />
  </svg>
);

/** The header's way into Locked In: a teaser until enough studying opens it. */
export function LockedInButton({ studied, onEnter }: { studied: number; onEnter: () => void }) {
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const el = panel.current;
      if (!el?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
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
  if (studied >= LOCKED_IN_AT)
    return (
      <button className="locked-in-entry" aria-label="Switch to locked in mode" onClick={onEnter}>
        <Lock open />
        <span className="locked-in-label">Locked In</span>
      </button>
    );
  return (
    <details ref={panel} className="locked-in-teaser">
      <summary>
        <Lock />
        <span className="locked-in-label">Locked In</span>
      </summary>
      <div className="locked-in-card">
        <strong>A darker room for serious focus</strong>
        <p>
          Living atmospheres: a black hole, a total eclipse, rain on night glass and more. Each one
          reacts as your timer runs.
        </p>
        <progress max={LOCKED_IN_AT} value={studied} aria-label="Progress to Locked In" />
        <p>
          Study {amount(LOCKED_IN_AT - studied)} more to unlock it. Finished focus sessions count,
          and more studying opens more atmospheres.
        </p>
      </div>
    </details>
  );
}
