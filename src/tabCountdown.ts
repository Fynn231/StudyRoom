import { useEffect, useRef } from "react";

/** "24:31 · Study Room", or "Break 04:12 · Study Room". Pure, so it can be tested. */
export function tabTitle(base: string, leftMs: number, label = ""): string {
  const seconds = Math.max(0, Math.ceil(leftMs / 1000));
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  return `${label ? `${label} ` : ""}${clock} · ${base}`;
}

// A hidden tab slows its own timers to once a minute after a few minutes, which
// is exactly when this title matters. A worker's timer is not slowed that way.
export function everySecond(run: () => void): () => void {
  if (typeof Worker !== "undefined" && typeof Blob !== "undefined" && URL.createObjectURL) {
    try {
      const url = URL.createObjectURL(
        new Blob(["setInterval(() => postMessage(0), 1000)"], { type: "text/javascript" }),
      );
      const worker = new Worker(url);
      worker.onmessage = run;
      return () => {
        worker.terminate();
        URL.revokeObjectURL(url);
      };
    } catch {
      /* fall through to a plain timer */
    }
  }
  const timer = setInterval(run, 1000);
  return () => clearInterval(timer);
}

/** Shows the time left in the browser tab while a timer runs, and puts the title back after. */
export function useTabCountdown(base: string, leftMs: number | null, label = "") {
  const last = useRef({ at: performance.now(), left: leftMs ?? 0 });
  // Each render refreshes what the worker counts down from.
  last.current = { at: performance.now(), left: leftMs ?? 0 };
  const active = leftMs !== null;
  useEffect(() => {
    if (!active) {
      document.title = base;
      return;
    }
    const paint = () => {
      const { at, left } = last.current;
      document.title = tabTitle(base, left - (performance.now() - at), label);
    };
    paint();
    const stop = everySecond(paint);
    return () => {
      stop();
      document.title = base;
    };
  }, [active, base, label]);
}
