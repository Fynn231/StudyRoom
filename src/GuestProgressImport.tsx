import { useState } from "react";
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
}: {
  account: string;
  onImported: () => void;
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
  if (!state) return null;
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
      <h2 id="guest-import-heading">Bring your guest progress into your account?</h2>
      <p>
        This device has {state.labels.join(", ")} from studying as a guest. Bringing it in copies it
        to your account without replacing anything already there.
      </p>
      <div className="guest-import-actions">
        <button className="primary" onClick={() => decide("imported")}>
          Bring it in
        </button>
        <button onClick={() => decide("declined")}>No thanks</button>
      </div>
      {state.error && <p role="alert">{state.error}</p>}
    </section>
  );
}
