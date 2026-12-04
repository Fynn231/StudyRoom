import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { inviteCode } from "./invite.js";
import { cancelToolNavigation, useToolNavigation } from "./useToolNavigation.js";

export const workspaceViews = ["study", "plan", "music", "together", "progress", "guide"] as const;
export type WorkspaceView = (typeof workspaceViews)[number];
export function readWorkspaceView(search: string): WorkspaceView {
  const values = new URLSearchParams(search).getAll("view");
  return values.length === 1 && workspaceViews.includes(values[0] as WorkspaceView)
    ? (values[0] as WorkspaceView)
    : "study";
}
function resolveWorkspaceView(search: string): WorkspaceView {
  const url = new URL(window.location.href);
  url.search = search;
  return !url.searchParams.has("view") && inviteCode(url) ? "together" : readWorkspaceView(search);
}
// Never serialize unrelated parameters: invalid literal room tokens must stay invalid.
export function workspaceURL(view: WorkspaceView) {
  const parts = (window.location.search ? window.location.search.slice(1).split("&") : []).filter(
    (part) => {
      try {
        return decodeURIComponent(part.split("=")[0].replace(/\+/g, " ")) !== "view";
      } catch {
        return true;
      }
    },
  );
  parts.push(`view=${view}`);
  return `${window.location.pathname}?${parts.join("&")}${window.location.hash}`;
}
export function useWorkspaceNavigation() {
  const [view, setView] = useState(() => resolveWorkspaceView(window.location.search));
  const openTool = useToolNavigation();
  const epoch = useRef(0);
  const transition = useRef<ViewTransition | null>(null);
  const arrival = useRef<Animation | null>(null);
  const releaseInput = useRef(() => {});
  const settlePending = useRef<(() => void) | null>(null);
  function cancelPageTransition() {
    epoch.current++;
    settlePending.current = null;
    transition.current?.skipTransition();
    transition.current = null;
    arrival.current?.cancel();
    arrival.current = null;
    releaseInput.current();
  }
  useEffect(() => cancelPageTransition, []);
  function navigate(next: WorkspaceView, push = true) {
    cancelToolNavigation();
    cancelPageTransition();
    const current = epoch.current;
    // History already records an accepted destination before native updates
    // commit. Compare its resolved route, not the potentially stale view state.
    if (push && resolveWorkspaceView(window.location.search) !== next)
      window.history.pushState(null, "", workspaceURL(next));
    // Page changes reset the viewport inside the snapshot update. Tool/guide
    // reveals below deliberately keep their existing cancellable smooth scroll.
    let focusAllowed = true;
    const input = () => {
      focusAllowed = false;
    };
    const events = [
      "pointerdown",
      "wheel",
      "touchstart",
      "keydown",
      "focusin",
      "visibilitychange",
    ] as const;
    events.forEach((event) => document.addEventListener(event, input, true));
    const release = () =>
      events.forEach((event) => document.removeEventListener(event, input, true));
    releaseInput.current = release;
    const apply = () => {
      if (current !== epoch.current) return;
      settlePending.current = null;
      flushSync(() => setView(next));
      window.scrollTo?.({ top: 0, left: 0, behavior: "instant" });
      if (focusAllowed) openTool(`[data-page-heading="${next}"]`, { scroll: false, reveal: false });
      release();
    };
    // Dismissal accepts the destination already written to history, but must
    // commit it before choosing a visible return-focus target. Skipping a
    // native transition alone does not prevent its deferred update callback.
    settlePending.current = () => {
      focusAllowed = false;
      apply();
      cancelPageTransition();
    };
    const animate =
      !document.hidden && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (
      animate &&
      document.startViewTransition &&
      window.CSS?.supports("selector(:active-view-transition-type(workspace))")
    ) {
      try {
        const active = document.startViewTransition({ update: apply, types: ["workspace"] });
        transition.current = active;
        void active.ready.catch(() => {});
        void active.finished
          .finally(() => {
            if (transition.current === active) transition.current = null;
            release();
          })
          .catch(() => {});
        return;
      } catch {
        /* Older implementations retain the immediate, no-scroll fallback. */
      }
    }
    apply();
    if (animate) {
      arrival.current =
        document
          .getElementById("main")
          ?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: "ease-out" }) ??
        null;
    }
  }
  useEffect(() => {
    const settle = () => settlePending.current?.();
    const pop = () => navigate(resolveWorkspaceView(window.location.search), false);
    const reveal = (event: Event) => {
      const target = document.querySelector<HTMLElement>((event as CustomEvent<string>).detail);
      const next = target?.closest<HTMLElement>("[data-workspace-view]")?.dataset.workspaceView;
      if (next && workspaceViews.includes(next as WorkspaceView)) {
        cancelPageTransition();
        if (readWorkspaceView(window.location.search) !== next)
          window.history.pushState(null, "", workspaceURL(next as WorkspaceView));
        flushSync(() => setView(next as WorkspaceView));
      }
    };
    window.addEventListener("popstate", pop);
    window.addEventListener("studyroom:settle-page-navigation", settle);
    window.addEventListener("studyroom:reveal-tool", reveal);
    return () => {
      window.removeEventListener("popstate", pop);
      window.removeEventListener("studyroom:settle-page-navigation", settle);
      window.removeEventListener("studyroom:reveal-tool", reveal);
    };
  }, [view]);
  return { view, navigate };
}
export function WorkspaceNavigation({
  view,
  onNavigate,
}: {
  view: WorkspaceView;
  onNavigate: (view: WorkspaceView) => void;
}) {
  return (
    <nav className="workspace-navigation" aria-label="Workspace">
      {workspaceViews.map((id) => (
        <a
          key={id}
          href={workspaceURL(id)}
          aria-current={view === id ? "page" : undefined}
          onClick={(event) => {
            if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
              return;
            event.preventDefault();
            onNavigate(id);
          }}
        >
          {id[0].toUpperCase() + id.slice(1)}
        </a>
      ))}
    </nav>
  );
}
export function WorkspaceSection({
  active,
  view,
  children,
  className = "",
}: {
  active: WorkspaceView;
  view: WorkspaceView;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`workspace-section ${className}`}
      data-workspace-view={view}
      hidden={active !== view}
      inert={active !== view ? true : undefined}
    >
      {children}
    </div>
  );
}
