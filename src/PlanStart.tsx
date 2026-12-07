import { useEffect, useId, useState } from "react";
import { useAccountMode } from "./auth.js";
import { usePrivateKey, usePrivateStorage, STORED_EVENT } from "./privateStorage.js";
import { SYNCED_EVENT } from "./ProgressSync.js";
import { parseSavedPlans, STUDY_PLANS_KEY, type SavedPlan } from "./savedStudyStore.js";

/** The saved plan touched last, if it still has something left to do. */
function useUnfinishedPlan(): SavedPlan | null {
  const storage = usePrivateStorage(),
    key = usePrivateKey(STUDY_PLANS_KEY);
  const [plan, setPlan] = useState<SavedPlan | null>(null);
  useEffect(() => {
    const read = () => {
      try {
        const { plans } = parseSavedPlans(storage.getItem(STUDY_PLANS_KEY));
        const open = plans.filter((p) => p.steps.some((s) => !s.done));
        setPlan(open.sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null);
      } catch {
        setPlan(null); // Saved study plans explains unreadable data
      }
    };
    const stored = (event: Event) => {
      if ((event as CustomEvent<string>).detail === key) read();
    };
    read();
    window.addEventListener(STORED_EVENT, stored);
    window.addEventListener("storage", read);
    window.addEventListener(SYNCED_EVENT, read);
    return () => {
      window.removeEventListener(STORED_EVENT, stored);
      window.removeEventListener("storage", read);
      window.removeEventListener(SYNCED_EVENT, read);
    };
  }, [storage, key]);
  return plan;
}

/** Top of the Plan page: write what you want done, or continue the last saved plan. */
export function PlanStart({
  draft,
  onDraft,
  onPlan,
  error,
}: {
  draft: string;
  onDraft: (text: string) => void;
  onPlan: () => void;
  error: string;
}) {
  const id = useId();
  const mode = useAccountMode();
  const plan = useUnfinishedPlan();
  const done = plan?.steps.filter((s) => s.done).length ?? 0;
  return (
    <div className="plan-start">
      <form
        className="plan-start-card"
        onSubmit={(e) => {
          e.preventDefault();
          onPlan();
        }}
      >
        <label htmlFor={`${id}-goal`}>What do you want to get done?</label>
        <textarea
          id={`${id}-goal`}
          rows={2}
          maxLength={240}
          value={draft}
          placeholder="Finish the chapter 4 problem set"
          aria-describedby={`${id}-help`}
          onChange={(e) => onDraft(e.target.value)}
        />
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="plan-start-actions">
          <button className="primary" disabled={!draft.trim()}>
            Break it into steps
          </button>
          <p className="quiet-note" id={`${id}-help`}>
            {mode === "account"
              ? "Uses free AI. Only this sentence and your focus length are sent."
              : "This is also your session intention on Study."}
          </p>
        </div>
      </form>
      {plan && (
        <section className="plan-start-card" aria-label="Continue a saved plan">
          <p className="plan-start-label">Pick up where you left off</p>
          <progress
            max={plan.steps.length}
            value={done}
            aria-label={`${done} of ${plan.steps.length} saved steps finished`}
          />
          <p className="quiet-note">
            Next: {plan.steps.find((s) => !s.done)!.title} ({done} of {plan.steps.length} finished)
          </p>
          <button
            type="button"
            onClick={() => {
              const library = document.querySelector<HTMLDetailsElement>(".saved-study-plans");
              if (library) library.open = true;
              window.dispatchEvent(
                new window.CustomEvent("studyroom:resume-last-plan", { detail: plan.id }),
              );
            }}
          >
            Continue “{plan.title}”
          </button>
        </section>
      )}
    </div>
  );
}
