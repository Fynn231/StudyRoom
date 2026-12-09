import type { CSSProperties } from "react";
import type { SceneName } from "./ThemeScene.js";
import type { Copy } from "./lockInCopy.js";

// The rooms a student opens by studying. Locked In is the last one.
export const MODES = [
  {
    id: "cafe",
    name: "Café",
    line: "Warm light, steam on the glass.",
    at: 180,
    scene: "cafe",
    background: "linear-gradient(180deg,#1a0f0a,#2b1810 60%,#3a2214)",
    timer: "#fbe9d0",
    accent: "#e8a766",
  },
  {
    id: "night-train",
    name: "Night Train",
    line: "Watch the dark roll by until dawn.",
    at: 480,
    scene: "train",
    background: "#060814",
    timer: "#e8ecff",
    accent: "#9db4ff",
  },
  {
    id: "observatory",
    name: "Observatory",
    line: "Draw a constellation, one session at a time.",
    at: 900,
    scene: "observatory",
    background: "#04060d",
    timer: "#eaf0ff",
    accent: "#a9bfff",
  },
  {
    id: "deep-sea",
    name: "Deep Sea",
    line: "Sink further the longer you stay.",
    at: 1500,
    scene: "abyss",
    background: "linear-gradient(180deg,#03202f,#010a14 75%)",
    timer: "#d9f6ff",
    accent: "#6fe0d0",
  },
  {
    id: "lighthouse",
    name: "Lighthouse",
    line: "Ride out the storm until it clears.",
    at: 2400,
    scene: "lighthouse",
    background: "linear-gradient(180deg,#0a1220,#0c1826 60%,#0b1a24)",
    timer: "#fff2d6",
    accent: "#ffc66d",
  },
  {
    id: "locked-in",
    name: "Locked In",
    line: "Nothing else, for now. Fifteen atmospheres to choose from.",
    at: 3600,
    scene: null,
    background: "#06070a",
    timer: "#e8ece9",
    accent: "#9fb3a8",
  },
] as const satisfies ReadonlyArray<{
  id: string;
  name: string;
  line: string;
  at: number;
  scene: SceneName | null;
  background: string;
  timer: string;
  accent: string;
}>;
export type ModeId = (typeof MODES)[number]["id"];
export const LOCKED_IN_AT = MODES[MODES.length - 1].at;
export const modeById = (id: string) => MODES.find((m) => m.id === id) ?? MODES[MODES.length - 1];
export const isModeId = (id: unknown): id is ModeId => MODES.some((m) => m.id === id);

export function modeStyle(id: ModeId): CSSProperties {
  const m = modeById(id);
  return {
    "--locked-background": m.background,
    "--locked-timer": m.timer,
    "--locked-accent": m.accent,
  } as CSSProperties;
}

// A light touch of the room's own words; everything else keeps the normal copy.
const COPY: Record<string, Record<string, string>> = {
  cafe: {
    focusEyebrowRunning: "STEAM ON THE GLASS",
    focusEyebrowIdle: "A TABLE BY THE WINDOW",
    statusRunning: "Brewing",
    statusReady: "Order something warm",
    statusComplete: "Last sip",
    captionIdle: "Settle in. Begin when your drink arrives.",
    captionRunning: "Stay a while. The evening can wait.",
    appearanceSummary: "Room",
  },
  "night-train": {
    focusEyebrowRunning: "THE DARK ROLLS BY",
    focusEyebrowIdle: "NEXT STOP: DAWN",
    statusRunning: "Under way",
    statusReady: "Boarding",
    statusComplete: "Arrived",
    captionIdle: "Find a seat by the window.",
    captionRunning: "Rails, lamps, and one thing to finish.",
    appearanceSummary: "Room",
  },
  observatory: {
    focusEyebrowRunning: "TRACING THE SKY",
    focusEyebrowIdle: "THE DOME IS OPEN",
    statusRunning: "Observing",
    statusReady: "Dome open",
    statusComplete: "Constellation complete",
    captionIdle: "One session, one constellation.",
    captionRunning: "Each star you reach is a minute well spent.",
    appearanceSummary: "Room",
  },
  "deep-sea": {
    focusEyebrowRunning: "DESCENDING",
    focusEyebrowIdle: "AT THE SURFACE",
    statusRunning: "Diving",
    statusReady: "Ready to dive",
    statusComplete: "Depth reached",
    captionIdle: "Take a breath. Then go down.",
    captionRunning: "Quieter the deeper you go.",
    appearanceSummary: "Room",
  },
  lighthouse: {
    focusEyebrowRunning: "RIDING OUT THE STORM",
    focusEyebrowIdle: "THE LAMP IS LIT",
    statusRunning: "Keeping watch",
    statusReady: "Lamp lit",
    statusComplete: "Skies clear",
    captionIdle: "Keep the light on. Begin when you're ready.",
    captionRunning: "Weather passes. The work stays.",
    appearanceSummary: "Room",
  },
};
export const modeCopy =
  (id: ModeId): Copy =>
  (key, normal) =>
    COPY[id]?.[key] ?? normal;
