import { useState, type ReactNode } from "react";
import { privateKey } from "./privateStorage.js";
import { IMPORT_DECISION_KEY, importableGuestData, importGuestData } from "./guestImport.js";

function deviceStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Asks once, after sign-in, whether to bring this device's guest progress into the account. */
export function GuestProgressImport({
  account,
  onImported,
  children,
}: {
  account: string;
  onImported: () => void;
  /** Shown once there is nothing to ask here, so two cards never overlap. */
  children?: ReactNode;
}) {
  const [state, setState] = useState<{ labels: string[]; error: string } | null>(() => {
    const storage = deviceStorage();
    if (!storage) return null;
    try {
      if (storage.getItem(privateKey(IMPORT_DECISION_KEY, account)) !== null) return null;
      const labels = importableGuestData(storage, account);
      return labels.length ? { labels, error: "" } : null;
    } catch {
      return null;
    }
  });
  if (!state) return <>{children}</>;
  function decide(choice: "imported" | "declined") {
    const storage = deviceStorage();
    try {
      if (!storage) throw Error();
      if (choice === "imported") importGuestData(storage, account);
      storage.setItem(privateKey(IMPORT_DECISION_KEY, account), choice);
      setState(null);
      if (choice === "imported") onImported();
    } catch {
      setState(
        (s) =>
          s && {
            ...s,
            error: "Couldn’t copy your guest progress. Nothing was changed; try again.",
          },
      );
    }
  }
  return (
    <section className="guest-import" role="region" aria-labelledby="guest-import-heading">
      <h2 id="guest-import-heading">Keep your guest progress?</h2>
      <p>
        This device has {state.labels.join(", ")} from studying as a guest. Copy it over so you see
        it while signed in here? It stays in this browser, and nothing is replaced.
      </p>
      <div className="guest-import-actions">
        <button className="primary" onClick={() => decide("imported")}>
          Copy it over
        </button>
        <button onClick={() => decide("declined")}>No thanks</button>
      </div>
      {state.error && <p role="alert">{state.error}</p>}
    </section>
  );
}
