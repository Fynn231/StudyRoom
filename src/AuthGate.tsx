import { useEffect, useState, type ReactNode } from "react";
import { authFetch, requestSignIn, sessionIdentity, useAuth } from "./auth.js";
function LiveSessionGate({ children }: { children: ReactNode }) {
  const { session, signOut } = useAuth();
  const [state, setState] = useState<"checking" | "live" | "blocked">("checking");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true,
      pending = false;
    const controller = new AbortController();
    const check = async () => {
      if (pending) return;
      pending = true;
      try {
        const response = await authFetch("/api/session", {
          cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(7000)]),
        });
        // Only a definite "not signed in" closes an open workspace. A network blip or
        // busy server must never take someone's timer and drafts away.
        if (active)
          setState((now) =>
            response.ok ? "live" : response.status === 401 || now !== "live" ? "blocked" : now,
          );
      } catch {
        if (active) setState((now) => (now === "live" ? now : "blocked"));
      } finally {
        pending = false;
      }
    };
    void check();
    const timer = setInterval(() => void check(), 30000);
    const visible = () => {
      if (!document.hidden) void check();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      active = false;
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [session?.access_token, retry]);
  if (state === "checking")
    return (
      <section className="auth-panel">
        <p className="eyebrow">STUDY ROOM</p>
        <p role="status">Opening your room…</p>
      </section>
    );
  if (state === "blocked")
    return (
      <section className="auth-panel">
        <p role="alert">
          Your sign-in session expired or couldn’t be checked. Retry, or continue as a guest and
          sign in again from Profile.
        </p>
        <button
          onClick={() => {
            setState("checking");
            setRetry((n) => n + 1);
          }}
        >
          Retry session check
        </button>
        <button onClick={() => void signOut().catch(() => {})}>Continue as guest</button>
      </section>
    );
  return <>{children}</>;
}
/** A failed or expired sign-in must be visible, not hidden in the closed Profile panel. */
function GuestAuthNotice({ message }: { message: string }) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  return (
    <div className="guest-auth-notice" role="alert">
      <p>{message} You’re continuing as a guest.</p>
      <div>
        <button type="button" onClick={requestSignIn}>
          Sign in again
        </button>
        <button type="button" onClick={() => setDismissed(true)}>
          Dismiss
        </button>
      </div>
    </div>
  );
}
export function AuthGate({ children }: { children?: ReactNode }) {
  const { config, session, error, loading } = useAuth();
  if (loading)
    return (
      <section className="auth-panel">
        <p className="eyebrow">STUDY ROOM</p>
        <h1>A little space to begin.</h1>
        <p role="status">Loading Study Room…</p>
      </section>
    );
  if (!config)
    return (
      <section className="auth-panel">
        <h1>Let’s try again.</h1>
        <p role="alert">{error || "Study Room configuration unavailable. Reload to retry."}</p>
        <button onClick={() => window.location.reload()}>Reload Study Room</button>
      </section>
    );
  // Signing in is optional: guests use everything that runs in the browser.
  // A signed-in session must still be live before account-scoped data shows.
  if (!config.required) return <>{children}</>;
  if (!session)
    return (
      <>
        {error && <GuestAuthNotice message={error} />}
        {children}
      </>
    );
  return <LiveSessionGate key={sessionIdentity(session)}>{children}</LiveSessionGate>;
}
