import { useEffect, useRef, useState } from "react";
import { everySecond } from "./tabCountdown.js";

// An opt-in system notification when focus or a break ends while the student
// is in another tab or app. Only the on/off choice is stored.
export const NOTICE_KEY = "studyroom.endNotice.v1";

export type NoticeState = "unsupported" | "blocked" | "off" | "on";

const supported = () => typeof window !== "undefined" && "Notification" in window;

export function noticeState(): NoticeState {
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  let chosen = false;
  try {
    chosen = window.localStorage.getItem(NOTICE_KEY) === "on";
  } catch {
    /* not chosen */
  }
  return chosen && Notification.permission === "granted" ? "on" : "off";
}

/** The switch, asking the browser's permission only when the student turns it on. */
export function useNoticeChoice() {
  const [state, setState] = useState<NoticeState>(noticeState);
  // Permission can change in the browser's site settings while the page is open;
  // coming back to the tab fires focus, and some browsers also report the change.
  useEffect(() => {
    const refresh = () => setState(noticeState());
    window.addEventListener("focus", refresh);
    let status: PermissionStatus | null = null;
    void navigator.permissions
      ?.query({ name: "notifications" as PermissionName })
      .then((s) => {
        status = s;
        s.addEventListener("change", refresh);
      })
      .catch(() => {});
    return () => {
      window.removeEventListener("focus", refresh);
      status?.removeEventListener("change", refresh);
    };
  }, []);
  async function choose(on: boolean) {
    if (!supported()) return;
    if (on && Notification.permission === "default") {
      try {
        await Notification.requestPermission();
      } catch {
        /* treated as not granted */
      }
    }
    try {
      if (on && Notification.permission === "granted")
        window.localStorage.setItem(NOTICE_KEY, "on");
      else window.localStorage.removeItem(NOTICE_KEY);
    } catch {
      /* this visit only */
    }
    setState(noticeState());
  }
  return { state, choose };
}

export function noticeText(kind: "focus" | "break", minutes: number | null) {
  return kind === "focus"
    ? {
        title: "Focus complete",
        body: minutes
          ? `${minutes} ${minutes === 1 ? "minute" : "minutes"} done. Take a break when you're ready.`
          : "Nice work. Take a break when you're ready.",
      }
    : { title: "Break's over", body: "Ready for the next round?" };
}

/** Android Chrome only shows notifications from a service worker; others take either. */
export async function showNotice(text: { title: string; body: string }) {
  const options = { body: text.body, tag: "studyroom-timer", icon: "/icon-192.png" };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration?.active) {
      await registration.showNotification(text.title, options);
      return;
    }
  } catch {
    /* fall back to a page notification */
  }
  try {
    const note = new Notification(text.title, options);
    note.onclick = () => {
      window.focus();
      note.close();
    };
  } catch {
    /* this browser cannot notify from here */
  }
}

/**
 * Sends one notification per countdown when it reaches zero, if the page is out
 * of sight. `ended` is the app's own word that the countdown finished, so a pause
 * or a classmate's reset near the end is never mistaken for it.
 */
export function useEndNotice(
  leftMs: number | null,
  kind: "focus" | "break",
  minutes: number | null,
  ended: boolean,
) {
  const last = useRef({ at: performance.now(), left: leftMs ?? Infinity });
  if (leftMs !== null) last.current = { at: performance.now(), left: leftMs };
  // Keep the wording of the countdown that was running: when focus ends, the app
  // has already moved on to its break wording by the time this sends.
  const text = useRef(noticeText(kind, minutes));
  if (leftMs !== null) text.current = noticeText(kind, minutes);
  const run = useRef({ id: 0, sent: 0 });
  const send = () => {
    if (!run.current.id || run.current.sent === run.current.id) return;
    run.current.sent = run.current.id;
    if (document.visibilityState !== "hidden" || noticeState() !== "on") return;
    void showNotice(text.current);
  };
  const active = leftMs !== null;
  useEffect(() => {
    if (!active) return;
    run.current.id++;
    // A hidden tab slows its own timers; the worker ticker keeps this on time.
    return everySecond(() => {
      if (last.current.left - (performance.now() - last.current.at) <= 0) send();
    });
  }, [active, kind]);
  useEffect(() => {
    if (ended) send();
  }, [ended]);
}
