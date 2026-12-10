import { useEffect, useRef, useState } from "react";
import type { NoticeState } from "./endNotice.js";

// A kind nudge before focus: a web page cannot switch on Do Not Disturb, so it
// shows the quickest way on this device and lets the student start when ready.
export const SILENCE_KEY = "studyroom.silenceReminder.v1";
const LAST_KEY = "studyroom.silenceReminder.lastShown";
// Back-to-back sessions within this gap are not asked again.
const QUIET_GAP_MS = 3 * 60 * 60 * 1000;

export function shouldRemind(now = Date.now()): boolean {
  try {
    if (window.localStorage.getItem(SILENCE_KEY) === "off") return false;
    const last = Number(window.localStorage.getItem(LAST_KEY));
    return !(last > 0 && now - last < QUIET_GAP_MS);
  } catch {
    return true;
  }
}

export function deviceTip(ua = navigator.userAgent, touch = navigator.maxTouchPoints): string {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1))
    return "Swipe down from the top-right corner, tap Focus, then Do Not Disturb.";
  if (/Android/.test(ua)) return "Swipe down twice from the top and tap Do Not Disturb.";
  if (/Macintosh/.test(ua))
    return "Open Control Center in the menu bar, then Focus › Do Not Disturb. Do the same on your phone.";
  if (/Windows/.test(ua))
    return "Open notifications from the clock and turn on Do not disturb. Do the same on your phone.";
  return "Turn on Do Not Disturb, or put your phone face down and out of reach.";
}

export function SilenceReminder({
  minutes,
  onStart,
  onCancel,
  notice,
}: {
  notice?: { state: NoticeState; choose: (on: boolean) => Promise<void> };
  minutes: number | null;
  onStart: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const ready = useRef<HTMLButtonElement>(null);
  const [never, setNever] = useState(false);
  useEffect(() => {
    const el = dialog.current!;
    if (typeof el.showModal === "function" && !el.open) el.showModal();
    else el.setAttribute("open", "");
    // The dialog would focus the checkbox first; the way forward is the start button.
    ready.current?.focus();
    return () => {
      if (typeof el.close === "function") el.close();
      else el.removeAttribute("open");
    };
  }, []);
  // Close the dialog first: while it is open the page behind cannot take focus back.
  const leave = (then: () => void) => {
    const el = dialog.current;
    if (el?.open && typeof el.close === "function") el.close();
    then();
  };
  // Only a session started from here counts; closing it asks again next time.
  const finish = () => {
    try {
      window.localStorage.setItem(LAST_KEY, String(Date.now()));
      if (never) window.localStorage.setItem(SILENCE_KEY, "off");
    } catch {
      /* asked again next time */
    }
    leave(onStart);
  };
  return (
    <dialog
      ref={dialog}
      className="silence-reminder"
      aria-labelledby="silence-title"
      aria-describedby="silence-body"
      onCancel={(event) => {
        event.preventDefault();
        leave(onCancel);
      }}
    >
      <div className="silence-card">
        <svg className="silence-icon" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
          <rect
            x="6.5"
            y="2.5"
            width="11"
            height="19"
            rx="2.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path d="M14.6 8.4a3.2 3.2 0 1 1-3.9 4.2 3.6 3.6 0 0 0 3.9-4.2Z" fill="currentColor" />
        </svg>
        <p className="eyebrow">Before you begin</p>
        <h2 id="silence-title">
          {minutes ? `Give your phone the next ${minutes} minutes off` : "Give your phone a break"}
        </h2>
        <p id="silence-body">
          Messages can wait until the timer ends. Study Room can't switch on Do Not Disturb for you,
          but it only takes a second: {deviceTip()}
        </p>
        {notice && notice.state !== "unsupported" && (
          <>
            <label className="silence-never">
              <input
                type="checkbox"
                checked={notice.state === "on"}
                disabled={notice.state === "blocked"}
                onChange={(e) => void notice.choose(e.target.checked)}
              />
              Notify me when time's up
            </label>
            {notice.state === "blocked" && (
              <p className="quiet-note" role="status">
                Notifications are blocked for this site. You can allow them in your browser's site
                settings.
              </p>
            )}
          </>
        )}
        <label className="silence-never">
          <input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} />
          Don't remind me again
        </label>
        <div className="silence-actions">
          <button ref={ready} className="primary" onClick={finish}>
            I'm set, start focus
          </button>
          <button onClick={finish}>Start anyway</button>
        </div>
        <button
          className="silence-close"
          aria-label="Not yet, close"
          onClick={() => leave(onCancel)}
        >
          ×
        </button>
      </div>
    </dialog>
  );
}
