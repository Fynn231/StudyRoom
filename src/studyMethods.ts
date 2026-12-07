// The eight ways to study. Each has a rhythm, a room (StageScene) and a working tool (MethodTools).
export type MethodId =
  | "pomodoro"
  | "deep"
  | "recall"
  | "spaced"
  | "explain"
  | "problems"
  | "mixed"
  | "exam";
export type StudyMethod = {
  id: MethodId;
  name: string;
  minutes: number;
  rest: number;
  room: string;
  short: string;
  how: string;
};
export const METHODS: readonly StudyMethod[] = [
  {
    id: "pomodoro",
    name: "Pomodoro",
    minutes: 25,
    rest: 5,
    room: "Morning Conservatory",
    short: "Short rounds, real breaks",
    how: "Work for one round, then step away. Every fourth break is a long one. Good for getting started.",
  },
  {
    id: "deep",
    name: "Deep Focus",
    minutes: 50,
    rest: 10,
    room: "Night Observatory",
    short: "One long, quiet stretch",
    how: "One task, no switching. When a stray thought shows up, park it here and go back to work.",
  },
  {
    id: "recall",
    name: "Recall",
    minutes: 25,
    rest: 5,
    room: "Moonlit Library",
    short: "Write it from memory",
    how: "Close your notes and write down everything you remember. Then open them and find what you missed.",
  },
  {
    id: "spaced",
    name: "Spaced Review",
    minutes: 15,
    rest: 5,
    room: "Lantern Hill",
    short: "Review just before you forget",
    how: "Answer before you look. Cards you know come back in 1, 3, 7, 14, then 30 days. Cards you miss start over.",
  },
  {
    id: "explain",
    name: "Explain It",
    minutes: 25,
    rest: 5,
    room: "Chalk Classroom",
    short: "Teach it in plain words",
    how: "Explain the idea as if to someone new to it. Wherever you get stuck is what to study next.",
  },
  {
    id: "problems",
    name: "Problem Lab",
    minutes: 45,
    rest: 10,
    room: "Rainy Workshop",
    short: "Try first, learn from misses",
    how: "Try each problem before looking at a solution. When you miss one, write down why, and it comes back for review.",
  },
  {
    id: "mixed",
    name: "Mixed Practice",
    minutes: 45,
    rest: 10,
    room: "Clockwork Atelier",
    short: "Rotate between topics",
    how: "Switch between related topics instead of finishing one at a time. It feels harder, and it trains you to pick the right approach.",
  },
  {
    id: "exam",
    name: "Exam Practice",
    minutes: 60,
    rest: 10,
    room: "Quiet Hall",
    short: "Practice under real timing",
    how: "Notes away. Keep to the pace, skip what stalls you, and mark your answers when time is up.",
  },
];
export const METHOD_KEY = "studyroom.method.v1";
export const isMethod = (value: unknown): value is MethodId =>
  METHODS.some((method) => method.id === value);
export const methodById = (id: MethodId) => METHODS.find((method) => method.id === id)!;
export function readMethod(storage: Pick<Storage, "getItem">): MethodId {
  try {
    const value = storage.getItem(METHOD_KEY);
    return isMethod(value) ? value : "pomodoro";
  } catch {
    return "pomodoro";
  }
}
/** Every fourth Pomodoro break is a long one. */
export const restMinutes = (id: MethodId, round: number) =>
  id === "pomodoro" && round > 0 && round % 4 === 0 ? 15 : methodById(id).rest;
