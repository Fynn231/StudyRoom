import { requestSignIn } from "./auth.js";

/** Shown to guests in place of a feature that needs an account. */
export function SignInPrompt({ children }: { children: string }) {
  return (
    <p className="quiet-note sign-in-prompt">
      {children}{" "}
      <button type="button" className="link-button" onClick={requestSignIn}>
        Sign in
      </button>
    </p>
  );
}
