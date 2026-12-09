// The plan offered when free AI cannot answer. It runs on the device and only
// recognises the kind of work; it knows nothing about the subject.
export type BuiltInStep = { title: string; checkpoint: string; share: number };

const KINDS: Array<[RegExp, BuiltInStep[]]> = [
  // First, so a cover letter is not treated as an essay.
  [
    /\b(job (apps?|applications?|hunt(ing)?|search)|apply(ing)? (to|for)|internships?|(my|a) resume|cover letters?)\b/i,
    [
      {
        title: "Pick the roles to apply for in this session",
        checkpoint: "A short list with a link for each.",
        share: 0.12,
      },
      {
        title: "Read the first posting and note what it asks for",
        checkpoint: "3 requirements, each matched to something you have done.",
        share: 0.18,
      },
      {
        title: "Tailor your resume and answers, then check every claim is true",
        checkpoint: "1 application ready, with nothing invented or overstated.",
        share: 0.35,
      },
      {
        title: "Submit it and do the next one the same way",
        checkpoint: "Each sent application reread once before sending.",
        share: 0.25,
      },
      {
        title: "Record what you sent and when to follow up",
        checkpoint: "1 line per application.",
        share: 0.1,
      },
    ],
  ],
  [
    /\b(exam|test|quiz|midterm|finals?)\b/i,
    [
      {
        title: "List the topics that will be on it and star the shakiest",
        checkpoint: "A topic list with at least 1 starred weak spot.",
        share: 0.12,
      },
      {
        title: "Close your notes and write what you remember about a starred topic",
        checkpoint: "1 page from memory, with the gaps marked.",
        share: 0.28,
      },
      {
        title: "Check the gaps against your notes and fix them in your own words",
        checkpoint: "Every marked gap has a corrected sentence.",
        share: 0.2,
      },
      {
        title: "Answer practice questions without looking",
        checkpoint: "At least 5 attempts, each checked.",
        share: 0.28,
      },
      {
        title: "Write what to review next time",
        checkpoint: "3 items or fewer for the next session.",
        share: 0.12,
      },
    ],
  ],
  [
    /\b(essay|paper|report|write|writing|draft|thesis)\b/i,
    [
      {
        title: "Write your main point in one sentence",
        checkpoint: "1 sentence someone could disagree with.",
        share: 0.15,
      },
      {
        title: "Outline the sections and the evidence for each",
        checkpoint: "Every section has 1 piece of support or a note that it is missing.",
        share: 0.2,
      },
      {
        title: "Draft one section without editing as you go",
        checkpoint: "1 complete rough section.",
        share: 0.5,
      },
      {
        title: "Reread it once and note the next section",
        checkpoint: "1 fix made and 1 next action written.",
        share: 0.15,
      },
    ],
  ],
  [
    /\b(problem|homework|assignment|math|calculus|physics|chemistry|p-?set|code|coding)\b/i,
    [
      {
        title: "Pick the problems for this session",
        checkpoint: "A numbered list that fits the time.",
        share: 0.1,
      },
      {
        title: "Try the first one fully before looking anything up",
        checkpoint: "A written attempt, even if unfinished.",
        share: 0.35,
      },
      {
        title: "Check it, then write down where you got stuck",
        checkpoint: "1 sentence naming the step that failed or worked.",
        share: 0.15,
      },
      {
        title: "Do the next problems using that fix",
        checkpoint: "At least 1 more problem attempted and checked.",
        share: 0.4,
      },
    ],
  ],
  [
    /\b(read|reading|chapter|textbook|article|lecture)\b/i,
    [
      {
        title: "Skim the headings and write 3 questions",
        checkpoint: "3 questions you expect it to answer.",
        share: 0.15,
      },
      {
        title: "Read one part, then close it and summarise",
        checkpoint: "A few sentences from memory.",
        share: 0.55,
      },
      {
        title: "Answer your questions without looking",
        checkpoint: "Each answered, or marked to revisit.",
        share: 0.3,
      },
    ],
  ],
];

export function builtInSteps(goal: string): BuiltInStep[] | null {
  return KINDS.find(([pattern]) => pattern.test(goal))?.[1] ?? null;
}

/** Whole minutes that add up to the budget exactly, at least one per step. */
export function shareMinutes(steps: BuiltInStep[], total: number): number[] {
  const kept = steps.slice(0, Math.max(1, Math.min(steps.length, total)));
  const whole = kept.reduce((sum, step) => sum + step.share, 0);
  const spare = total - kept.length;
  const minutes = kept.map((step) => 1 + Math.floor((step.share / whole) * spare));
  let left = total - minutes.reduce((a, b) => a + b, 0);
  for (let i = 0; left > 0; i = (i + 1) % minutes.length, left--) minutes[i]++;
  return minutes;
}
