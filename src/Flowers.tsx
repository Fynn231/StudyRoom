import { memo, useId, useRef, type CSSProperties } from "react";
import type { FlowerEffect } from "./Appearance.js";
import { DAHLIAS, dahliaPetals } from "./dahlia.js";
import { useNaturalMotion } from "./naturalMotion.js";

// Autumn keeps its reviewed 64-body field; Juliette and Moon retain 48 original bodies.
export const NORMAL_SCENERY_COUNT = 64;
const SCATTER: Array<[number, number]> = Array.from({ length: NORMAL_SCENERY_COUNT }, (_, i) => {
  const seed = (salt: number) => {
    const n = Math.sin((i + 1) * 127.1 + salt * 311.7) * 43758.5453;
    return (n - Math.floor(n)) * 100;
  };
  return [seed(1), seed(2)];
});

const BLOOMS = SCATTER.slice(0, 48).map((_, i) => {
  const variety = DAHLIAS[i % DAHLIAS.length];
  return { variety, petals: dahliaPetals(variety, i * 0.61) };
});

// Original five-point silhouette: softened tips alternate with deep, rounded valleys.
// Keep this artwork independent of the existing placement and motion owner.
const MOON_STAR =
  "M19.1 3.9 Q20 2.1 20.9 3.9 L24.2 12.8 Q24.7 13.5 25.6 13.6 L35.4 14 Q37.2 14.5 35.8 15.8 L28.2 21.5 Q27.6 22.4 27.9 23.3 L30.6 32.8 Q30.6 34.7 29 33.7 L20.9 28.2 Q20 27.8 19.1 28.2 L11 33.7 Q9.4 34.7 9.4 32.8 L12.1 23.3 Q12.4 22.4 11.8 21.5 L4.2 15.8 Q2.8 14.5 4.6 14 L14.4 13.6 Q15.3 13.5 15.8 12.8 Z";

const MAPLE_LEAF =
  "M7 33L10 26L3 23L9 20L5 12L13 14L14 6L20 12L26 2L27 12L36 8L32 17L38 21L30 24L33 31L23 29L17 36L15 30Z";
const OAK_LEAF =
  "M6 35C8 30 4 28 8 25C3 22 7 16 13 19C10 12 17 8 21 13C20 6 28 3 31 8C37 5 39 11 34 14C39 18 34 24 29 21C32 28 25 32 21 28C21 35 13 37 11 32Z";
const LEAF_TONES = [
  ["#f7c25c", "#e08a2e", "#a85a22"],
  ["#ef8a4c", "#c2492b", "#842a1e"],
  ["#f6d675", "#d9a033", "#97661f"],
  ["#d9604a", "#a32f2a", "#641a1c"],
];

// Star positions for the Moon atmosphere (used only when kind === 'moon')
const STARS: Array<{ x: number; y: number; s: number }> = [
  { x: 5, y: 9, s: 2.0 },
  { x: 16, y: 26, s: 2.8 },
  { x: 27, y: 43, s: 3.6 },
  { x: 38, y: 60, s: 2.0 },
  { x: 49, y: 77, s: 2.8 },
  { x: 60, y: 94, s: 3.6 },
  { x: 71, y: 11, s: 2.0 },
  { x: 82, y: 28, s: 2.8 },
  { x: 93, y: 45, s: 3.6 },
  { x: 4, y: 62, s: 2.0 },
  { x: 15, y: 79, s: 2.8 },
  { x: 26, y: 96, s: 3.6 },
  { x: 37, y: 13, s: 2.0 },
  { x: 48, y: 30, s: 2.8 },
  { x: 59, y: 47, s: 3.6 },
  { x: 70, y: 64, s: 2.0 },
  { x: 81, y: 81, s: 2.8 },
  { x: 92, y: 98, s: 3.6 },
  { x: 3, y: 15, s: 2.0 },
  { x: 14, y: 32, s: 3.0 },
  { x: 25, y: 49, s: 3.6 },
  { x: 36, y: 66, s: 2.0 },
  { x: 47, y: 83, s: 3.6 },
  { x: 58, y: 0, s: 4.0 },
];

export const Flowers = memo(function Flowers({
  effect,
  suspended = false,
}: {
  effect: Exclude<FlowerEffect, "none">;
  suspended?: boolean;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const moonId = useId();
  const kind = effect.startsWith("moon-")
    ? "moon"
    : effect.startsWith("leaves-")
      ? "leaves"
      : "flowers";
  useNaturalMotion(layer, effect.endsWith("falling"), suspended, kind);

  // Render starfield for Moon mode
  const stars =
    kind === "moon" ? (
      <div
        className="moon-stars"
        aria-hidden="true"
        style={{ position: "absolute", inset: 0, overflow: "hidden" }}
      >
        {STARS.map((star, i) => (
          <svg
            key={i}
            className="star"
            viewBox="-1.2 -1.2 2.4 2.4"
            focusable="false"
            style={
              {
                position: "absolute",
                width: "var(--s)",
                height: "var(--s)",
                left: `${star.x}%`,
                top: `${star.y}%`,
                "--s": `${star.s}px`,
                "--c": "#f6df9d", // warm bright star colour
              } as CSSProperties
            }
          >
            <path
              d={MOON_STAR}
              transform="scale(.055) translate(-20 -20)"
              fill="var(--c)"
              stroke="#67818f"
              strokeWidth="1"
            />
          </svg>
        ))}
      </div>
    ) : null;

  return (
    <div
      ref={layer}
      className="flower-layer natural-flowers"
      aria-hidden="true"
      data-kind={kind}
      data-falling={effect.endsWith("falling")}
    >
      {SCATTER.slice(0, kind === "leaves" ? NORMAL_SCENERY_COUNT : 48).map(([x, y], i) => (
        <svg
          key={i}
          className="flower"
          viewBox={kind === "flowers" ? "-1.7 -1.7 3.4 3.4" : "0 0 40 40"}
          focusable="false"
          style={
            {
              "--x": `${x}%`,
              "--size": `${kind === "flowers" ? 42 + (Math.floor(i / 2) % 4) * 7 : 28 + (Math.floor(i / 2) % 4) * 4}px`,
              "--duration": `${24 + (i % 7) * 3}s`,
              "--delay": `${-i * 7}s`,
              "--rest": `${y}vh`,
            } as CSSProperties
          }
        >
          {kind === "flowers" ? (
            <>
              {BLOOMS[i].petals.map((petal, n) => (
                <path
                  key={n}
                  d={petal.d}
                  fill={petal.fill}
                  stroke="#5a19282e"
                  strokeWidth=".02"
                  strokeLinejoin="round"
                />
              ))}
              <ellipse cx="0" cy="0" rx=".145" ry=".13" fill={BLOOMS[i].variety.heart} />
            </>
          ) : kind === "moon" ? (
            <>
              <defs>
                <linearGradient
                  id={`${moonId}-moon-${i}`}
                  gradientUnits="userSpaceOnUse"
                  x1="10"
                  y1="7"
                  x2="29"
                  y2="34"
                >
                  <stop offset="0" stopColor="#fffbee" />
                  <stop
                    offset=".38"
                    stopColor={Math.floor(i / 2) % 4 === 0 ? "#f6df9d" : "#edf4ef"}
                  />
                  <stop
                    offset=".72"
                    stopColor={Math.floor(i / 2) % 4 === 0 ? "#dfc482" : "#c7d8d8"}
                  />
                  <stop
                    offset="1"
                    stopColor={Math.floor(i / 2) % 4 === 0 ? "#b39b64" : "#8faab7"}
                  />
                </linearGradient>
              </defs>
              <path
                d={MOON_STAR}
                fill={`url(#${moonId}-moon-${i})`}
                stroke="#67818f"
                strokeWidth=".7"
                strokeLinejoin="round"
              />
              <path
                d="M20 19.5 L27.1 22.6 L29.3 32.2 L20 26.6 L10.7 32.2 L13.2 22.6 Z"
                fill={Math.floor(i / 2) % 4 === 0 ? "#a58d57" : "#7898a7"}
                opacity=".22"
              />
              <path
                d="M5.4 14.9 L14.7 14.5 Q15.9 14.3 16.5 13.2 L20 4.8 L23.6 13.8"
                fill="none"
                stroke="#fffdf0"
                strokeWidth=".85"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity=".85"
              />
            </>
          ) : (
            <>
              <defs>
                <linearGradient id={`leaf-shade-${i}`} x1="0" y1="0" x2="1" y2=".8">
                  <stop offset="0" stopColor={LEAF_TONES[Math.floor(i / 2) % 4][0]} />
                  <stop offset=".55" stopColor={LEAF_TONES[Math.floor(i / 2) % 4][1]} />
                  <stop offset="1" stopColor={LEAF_TONES[Math.floor(i / 2) % 4][2]} />
                </linearGradient>
              </defs>
              <path
                d={Math.floor(i / 2) % 2 ? OAK_LEAF : MAPLE_LEAF}
                fill={`url(#leaf-shade-${i})`}
                stroke="#805436"
                strokeWidth="1"
              />
              <path
                d="M7 32Q13 17 30 9"
                fill="none"
                stroke="#f6dcaa"
                strokeWidth=".7"
                opacity=".75"
              />
              <path
                d="M5 35L29 11M14 26L12 18M20 20L29 21"
                fill="none"
                stroke="#805436"
                strokeWidth="1.3"
              />
            </>
          )}
        </svg>
      ))}
      {stars}
    </div>
  );
});

export default Flowers;
