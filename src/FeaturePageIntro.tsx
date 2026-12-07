import { useCopy } from "./lockInCopy.js";
import type { WorkspaceView } from "./WorkspaceNavigation.js";
// One heading and one sentence per page. Privacy details are explained where an
// action shares or sends something, not repeated at the top of every page.
const copy: Record<WorkspaceView, [string, string]> = {
  study: [
    "One thing at a time.",
    "Pick a length, write what you’ll work on, and start when you’re ready.",
  ],
  plan: [
    "Plan your next step.",
    "Break an intention into steps, pull in your notes, or lay out tasks around deadlines.",
  ],
  music: [
    "A soundtrack, on your terms.",
    "Play the original room score, add rain, or bring your own Spotify or Apple Music.",
  ],
  together: [
    "Company without a shared notebook.",
    "Start a room, share the code, and keep your own clock or join the room’s.",
  ],
  progress: ["Look back, gently.", "The sessions you’ve finished, and what helped."],
  guide: [
    "Find your way around.",
    "What each page is for. The walkthrough is here whenever you want it.",
  ],
};
export function FeaturePageIntro({ view }: { view: WorkspaceView }) {
  const c = useCopy();
  const [title, text] = copy[view];
  return (
    <header className={`feature-page-intro feature-page-intro-${view}`}>
      <p className="eyebrow">
        {view === "study" ? "A LITTLE SPACE TO BEGIN" : `YOUR STUDY ROOM / ${view.toUpperCase()}`}
      </p>
      <h1 tabIndex={-1} data-page-heading={view}>
        {view === "study" ? c("heroTitle", title) : title}
      </h1>
      <p>{text}</p>
    </header>
  );
}
