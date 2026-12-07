import { useEffect, useId, useState } from "react";
import { ProgressSyncControls, useProgressSync } from "./ProgressSync.js";
import { useAccountMode, useOptionalAuth } from "./auth.js";

/** Optional account controls: sign in to keep progress, or sign out. */
export function AccountSignIn() {
  const auth = useOptionalAuth();
  const mode = useAccountMode();
  const sync = useProgressSync();
  const id = useId();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const session = auth?.session ?? null;
  useEffect(() => {
    if (session) setMessage("");
  }, [session]);
  if (!auth || mode === "local") return null;
  async function run(action: () => Promise<void>, success = "") {
    setBusy(true);
    setMessage("");
    try {
      await action();
      setMessage(success);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Sign-in failed or link expired. Try again.");
    } finally {
      setBusy(false);
    }
  }
  if (mode === "account")
    return (
      <section className="account-sign-in" aria-label="Account">
        <p className="quiet-note">
          Signed in{auth.user?.email ? ` as ${auth.user.email}` : ""}. Your theme and cloud
          schedules follow you.
          {(!sync || sync.phase === "hidden") &&
            " Session history and study plans stay in this browser."}
        </p>
        <ProgressSyncControls />
        <button type="button" disabled={busy} onClick={() => void run(auth.signOut)}>
          Sign out
        </button>
        {(message || auth.error) && <p role="alert">{message || auth.error}</p>}
      </section>
    );
  return (
    <section className="account-sign-in" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`}>Sign in, if you like</h3>
      <p className="quiet-note">
        You’re studying as a guest, and your progress is saved in this browser. An account adds AI
        planning, Spotify, and a theme that follows you between devices.
      </p>
      {auth.error && <p role="alert">{auth.error}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const email = (e.currentTarget.elements.namedItem("email") as HTMLInputElement).value;
          void run(
            () => auth.signInWithEmail(email),
            "Check your email. Open the link in this browser.",
          );
        }}
      >
        <label htmlFor={`${id}-email`}>Email</label>
        <input id={`${id}-email`} name="email" type="email" required autoComplete="email" />
        <button disabled={busy}>Send magic link</button>
      </form>
      <button type="button" disabled={busy} onClick={() => void run(auth.signInWithGoogle)}>
        Continue with Google
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
