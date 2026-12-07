import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "./auth.js";
import { privateKey, STORED_EVENT } from "./privateStorage.js";
import { NO_PROGRESS, ProgressError } from "./progressMerge.js";
import { SESSIONS_KEY } from "./sessionRecords.js";
import { STUDY_PLANS_KEY } from "./savedStudyStore.js";
import {
  deleteCopy,
  loadCopy,
  readSyncState,
  syncProgress,
  withSyncLock,
  writeSyncState,
  type SyncAccount,
} from "./progressSyncStore.js";

/** Fired after another device's progress lands in this browser's storage. */
export const SYNCED_EVENT = "studyroom:progress-synced";
export function useProgressSynced(handler: () => void) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const run = () => latest.current();
    window.addEventListener(SYNCED_EVENT, run);
    return () => window.removeEventListener(SYNCED_EVENT, run);
  }, []);
}

type Sync = {
  /** "hidden": this site or connection can't offer sync. "ask": no choice made here yet. */
  phase: "hidden" | "ask" | "off" | "on";
  busy: boolean;
  message: string;
  failed: boolean;
  turnOn: () => void;
  turnOff: () => void;
  syncNow: () => void;
  deleteSynced: () => void;
};
const SyncContext = createContext<Sync | null>(null);
export const useProgressSync = () => useContext(SyncContext);
export const useSyncOn = () => useContext(SyncContext)?.phase === "on";

export function ProgressSyncProvider({ owner, children }: { owner: string; children: ReactNode }) {
  const { config, session } = useAuth();
  const current = useRef({ config, session });
  current.current = { config, session };
  const [phase, setPhase] = useState<Sync["phase"]>(() => {
    try {
      const state = readSyncState(window.localStorage, owner);
      return state && state !== "off" ? "on" : "hidden";
    } catch {
      return "hidden";
    }
  });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState({ message: "", failed: false });
  const controller = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Always the newest token, and only ever this account's.
  const account = useCallback((): SyncAccount => {
    const { config, session } = current.current;
    if (!config || session?.user.id !== owner) throw Error("Sign-in session changed");
    return { owner, url: config.url, anonKey: config.anonKey, token: session.access_token };
  }, [owner]);

  const run = useCallback(
    async (work: (signal: AbortSignal) => Promise<void>, failure: string) => {
      const signal = controller.current?.signal;
      if (!signal || signal.aborted) return;
      setBusy(true);
      try {
        await withSyncLock(owner, async () => {
          if (!signal.aborted) await work(signal);
        });
      } catch (e) {
        if (!signal.aborted)
          setNote({ message: e instanceof ProgressError ? e.message : failure, failed: true });
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    },
    [owner],
  );
  const syncNow = useCallback(() => {
    clearTimeout(timer.current);
    void run(async (signal) => {
      const result = await syncProgress(window.localStorage, owner, account, signal);
      if (signal.aborted) return;
      if (result.changed) window.dispatchEvent(new window.Event(SYNCED_EVENT));
      if (result.status === "synced") setNote({ message: "Progress synced.", failed: false });
      else {
        setPhase("off");
        if (result.status === "deleted")
          setNote({
            message:
              "The synced copy was deleted on another device, so sync is now off here. This device kept its progress.",
            failed: false,
          });
      }
      if (result.again) timer.current = setTimeout(syncNow, 2000);
    }, "Couldn’t sync just now. Your progress is safe on this device and will sync later.");
  }, [account, owner, run]);

  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    let state: ReturnType<typeof readSyncState>;
    try {
      state = readSyncState(window.localStorage, owner);
    } catch {
      return () => abort.abort();
    }
    if (state && state !== "off") syncNow();
    else
      // Only offer sync where it works.
      void (async () => {
        try {
          await loadCopy(account(), abort.signal);
        } catch (e) {
          if (!(e instanceof ProgressError)) return;
        }
        if (!abort.signal.aborted)
          setPhase((now) => (now === "hidden" ? (state === "off" ? "off" : "ask") : now));
      })();
    return () => {
      abort.abort();
      clearTimeout(timer.current);
    };
  }, [account, owner, syncNow]);

  useEffect(() => {
    if (phase !== "on") return;
    const keys = [SESSIONS_KEY, STUDY_PLANS_KEY].map((key) => privateKey(key, owner));
    const stored = (event: Event) => {
      if (!keys.includes((event as CustomEvent<string>).detail)) return;
      clearTimeout(timer.current);
      timer.current = setTimeout(syncNow, 2000);
    };
    let last = Date.now();
    const returned = () => {
      if (document.hidden || Date.now() - last < 30000) return;
      last = Date.now();
      syncNow();
    };
    window.addEventListener(STORED_EVENT, stored);
    window.addEventListener("online", syncNow);
    document.addEventListener("visibilitychange", returned);
    return () => {
      window.removeEventListener(STORED_EVENT, stored);
      window.removeEventListener("online", syncNow);
      document.removeEventListener("visibilitychange", returned);
    };
  }, [owner, phase, syncNow]);

  function turnOn() {
    try {
      writeSyncState(window.localStorage, owner, { copyId: null, base: NO_PROGRESS });
    } catch {
      setNote({ message: "This browser’s storage is full or blocked.", failed: true });
      return;
    }
    setPhase("on");
    setNote({ message: "", failed: false });
    syncNow();
  }
  function turnOff() {
    clearTimeout(timer.current);
    void run(async () => {
      writeSyncState(window.localStorage, owner, "off");
      setPhase("off");
      setNote({ message: "", failed: false });
    }, "Couldn’t save that choice on this device.");
  }
  function deleteSynced() {
    if (
      !window.confirm(
        "Delete the synced copy from your account? This device keeps its progress, and sync turns off on your devices.",
      )
    )
      return;
    clearTimeout(timer.current);
    void run(async (signal) => {
      await deleteCopy(account(), signal);
      if (await loadCopy(account(), signal)) throw Error("Deletion not confirmed");
      writeSyncState(window.localStorage, owner, "off");
      setPhase("off");
      setNote({ message: "Synced copy deleted. This device kept its progress.", failed: false });
    }, "Couldn’t confirm the synced copy was deleted. Try again.");
  }
  return (
    <SyncContext.Provider value={{ phase, busy, ...note, turnOn, turnOff, syncNow, deleteSynced }}>
      {children}
    </SyncContext.Provider>
  );
}

/** Asks once per device. Nothing is uploaded until the person says yes. */
export function ProgressSyncOffer() {
  const sync = useProgressSync();
  if (sync?.phase !== "ask") return null;
  return (
    <section className="guest-import" aria-labelledby="progress-sync-heading">
      <h2 id="progress-sync-heading">Sync your progress?</h2>
      <p>
        Completed sessions and saved study plans will be stored in your account and follow you to
        other devices. Reflections, notes and imported files stay here.
      </p>
      <div className="guest-import-actions">
        <button className="primary" disabled={sync.busy} onClick={sync.turnOn}>
          Turn on sync
        </button>
        <button disabled={sync.busy} onClick={sync.turnOff}>
          Not now
        </button>
      </div>
      {sync.failed && <p role="alert">{sync.message}</p>}
    </section>
  );
}

export function ProgressSyncControls() {
  const sync = useProgressSync();
  if (!sync || sync.phase === "hidden") return null;
  const on = sync.phase === "on";
  return (
    <section className="progress-sync" aria-label="Progress sync">
      <p className="quiet-note">
        {on
          ? "Progress sync is on. Completed sessions and saved study plans follow you, and deleting one here deletes it everywhere you sync."
          : "Progress sync is off. Turn it on to see completed sessions and saved study plans on your other devices."}
      </p>
      <div className="guest-import-actions">
        {on ? (
          <>
            <button type="button" disabled={sync.busy} onClick={sync.syncNow}>
              {sync.busy ? "Syncing…" : "Sync now"}
            </button>
            <button type="button" disabled={sync.busy} onClick={sync.turnOff}>
              Turn off here
            </button>
          </>
        ) : (
          <button type="button" disabled={sync.busy} onClick={sync.turnOn}>
            Turn on sync
          </button>
        )}
        <button type="button" disabled={sync.busy} onClick={sync.deleteSynced}>
          Delete synced copy
        </button>
      </div>
      <p role={sync.failed ? "alert" : "status"}>{sync.message}</p>
    </section>
  );
}
