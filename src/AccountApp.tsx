import { useState } from "react";
import { App } from "./App.js";
import { sessionIdentity, useAuth } from "./auth.js";
import { GuestProgressImport } from "./GuestProgressImport.js";
import { ProgressSyncOffer, ProgressSyncProvider } from "./ProgressSync.js";
import { StorageAccountProvider } from "./privateStorage.js";
export function AccountApp() {
  const { config, session } = useAuth();
  // Guests (and the local dev server) keep device-only progress under "local".
  const signedIn = !!(config?.required && session);
  const key = signedIn ? sessionIdentity(session) : "local";
  // Imported data is read on mount, so remount the workspace after an import.
  const [imports, setImports] = useState(0);
  return (
    <StorageAccountProvider key={`${key}:${imports}`} account={signedIn ? session!.user.id : null}>
      {signedIn ? (
        <ProgressSyncProvider owner={session!.user.id}>
          <GuestProgressImport
            account={session!.user.id}
            onImported={() => setImports((n) => n + 1)}
          >
            <ProgressSyncOffer />
          </GuestProgressImport>
          <App welcome />
        </ProgressSyncProvider>
      ) : (
        <App welcome />
      )}
    </StorageAccountProvider>
  );
}
