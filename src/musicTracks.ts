import { MODES } from "./modes.js";

export const ORIGINAL_SOUNDTRACK_TITLE = "Wind over the Reading Terrace";
export const ORIGINAL_SOUNDTRACK_URL = "/audio/whimsical-study-loop.mp3";

// Real recordings only. Sources and licences are listed in public/audio/CREDITS.md.
export type Track = {
  id: string;
  name: string;
  style: string;
  url: string;
  /** The room whose study time opens this track. Everything else is always available. */
  room?: string;
};

export const TRACKS: Track[] = [
  {
    id: "terrace",
    name: ORIGINAL_SOUNDTRACK_TITLE,
    style: "Original · strings",
    url: ORIGINAL_SOUNDTRACK_URL,
  },
  {
    id: "winter-blues",
    name: "Winter Blues",
    style: "HoliznaCC0 · lo-fi",
    url: "/audio/lofi-winter-blues.mp3",
  },
  {
    id: "first-snow",
    name: "First Snow",
    style: "HoliznaCC0 · lo-fi",
    url: "/audio/lofi-first-snow.mp3",
  },
  {
    id: "spring-at-last",
    name: "Spring At Last",
    style: "HoliznaCC0 · lo-fi",
    url: "/audio/lofi-spring-at-last.mp3",
  },
  {
    id: "april-showers",
    name: "April Showers",
    style: "HoliznaCC0 · lo-fi",
    url: "/audio/lofi-april-showers.mp3",
  },
  {
    id: "morning",
    name: "Morning Mood",
    style: "Grieg · orchestra",
    url: "/audio/grieg-morning.mp3",
  },
  {
    id: "andante",
    name: "Italian Andante",
    style: "Mendelssohn · orchestra",
    url: "/audio/mendelssohn-andante.mp3",
  },
  {
    id: "gymnopedie",
    name: "Gymnopédie No. 1",
    style: "Satie · piano",
    url: "/audio/satie-gymnopedie.mp3",
  },
  // Room themes: each opens with its room (see MODES) and is only ever offered, never autoplayed.
  {
    id: "cafe-cloud-dog",
    name: "A Cloud Dog named Sky",
    style: "HoliznaCC0 · Café theme",
    url: "/audio/cafe-cloud-dog.m4a",
    room: "cafe",
  },
  {
    id: "train-deja-vu",
    name: "Deja Vu",
    style: "HoliznaCC0 · Night Train theme",
    url: "/audio/train-deja-vu.m4a",
    room: "night-train",
  },
  {
    id: "observatory-dreams",
    name: "Dreams",
    style: "HoliznaCC0 · Observatory theme",
    url: "/audio/observatory-dreams.m4a",
    room: "observatory",
  },
  {
    id: "deepsea-where-its-safe",
    name: "Where It's Safe",
    style: "HoliznaCC0 · Deep Sea theme",
    url: "/audio/deepsea-where-its-safe.m4a",
    room: "deep-sea",
  },
  {
    id: "lighthouse-wicker-wind",
    name: "The Wind That Whistled Through The Wicker Chair",
    style: "HoliznaCC0 · Lighthouse theme",
    url: "/audio/lighthouse-wicker-wind.m4a",
    room: "lighthouse",
  },
];

/** Minutes of study that open a track; zero when it is always available. */
export function trackOpensAt(track: Track): number {
  return MODES.find((m) => m.id === track.room)?.at ?? 0;
}
export const trackIsOpen = (track: Track, studied: number, showcase = false) =>
  showcase || studied >= trackOpensAt(track);
export const tracksOpenedBetween = (before: number, after: number) =>
  TRACKS.filter((t) => trackOpensAt(t) > before && trackOpensAt(t) <= after);
