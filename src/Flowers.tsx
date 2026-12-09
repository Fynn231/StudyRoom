import { memo, useId, useRef, type CSSProperties } from "react";
import type { FlowerEffect } from "./Appearance.js";
import { DAHLIAS, dahliaPetals } from "./dahlia.js";
import { LEAF_SHAPES, MOONFLOWER, MOONFLOWER_RIM, MOONFLOWER_VEINS } from "./gardenArt.js";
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

// Lit side, middle, shadow, vein.
const LEAF_TONES = [
  ["#ffd873", "#ee9423", "#b4561b", "#7a3a14"],
  ["#ff9455", "#d0402a", "#8a1f1c", "#ffbf8a"],
  ["#fff09a", "#e8b822", "#ab7a12", "#8a5f10"],
  ["#f0604a", "#a81f2c", "#5e0f22", "#f59a86"],
];
// Bodies are drawn in matching pairs, one for each side. A ginkgo only turns gold.
const leafShape = (i: number) => Math.floor(i / 2) % 4;
const leafTone = (i: number) => (leafShape(i) === 2 ? 2 : (leafShape(i) + Math.floor(i / 8)) % 4);
// White, blue, lilac and moon-gold blooms.
const MOON_TONES = [
  ["#ffffff", "#e9f2ff", "#b9cdf2", "#7f97cc"],
  ["#fbfdff", "#cfe6ff", "#8fb8ee", "#5a82c4"],
  ["#fffaff", "#e8dcff", "#bba8ec", "#8672be"],
  ["#fffdf0", "#fff0bd", "#efd27c", "#bb9a48"],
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
                "--s": `${star.s * 2.6}px`,
                animationDelay: `${-i * 0.7}s`,
                animationDuration: `${3.4 + (i % 5)}s`,
                "--c": i % 3 ? "#eef4ff" : "#ffe9ad",
              } as CSSProperties
            }
          >
            <path
              d="M0-1.15C.1-.3.3-.1 1.15 0C.3.1.1.3 0 1.15C-.1.3-.3.1-1.15 0C-.3-.1-.1-.3 0-1.15Z"
              fill="var(--c)"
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
                <radialGradient
                  id={`${moonId}-moon-${i}`}
                  gradientUnits="userSpaceOnUse"
                  cx="20"
                  cy="20"
                  r="19"
                >
                  {MOON_TONES[Math.floor(i / 2) % 4].map((tone, n) => (
                    <stop key={tone} offset={[0, 0.4, 0.78, 1][n]} stopColor={tone} />
                  ))}
                </radialGradient>
              </defs>
              <path d={MOONFLOWER} fill={`url(#${moonId}-moon-${i})`} />
              <path d={MOONFLOWER_VEINS} fill="#ffffff" opacity=".75" />
              <path
                d={MOONFLOWER_RIM}
                fill="none"
                stroke="#ffffff"
                strokeWidth=".7"
                strokeLinecap="round"
                opacity=".9"
              />
              <circle cx="20" cy="20" r="2.3" fill="#ffe49a" />
            </>
          ) : (
            <>
              <defs>
                <linearGradient id={`leaf-shade-${i}`} x1="0" y1="0" x2="1" y2=".9">
                  {LEAF_TONES[leafTone(i)].slice(0, 3).map((tone, n) => (
                    <stop key={tone} offset={[0, 0.52, 1][n]} stopColor={tone} />
                  ))}
                </linearGradient>
              </defs>
              <path d={LEAF_SHAPES[leafShape(i)].blade} fill={`url(#leaf-shade-${i})`} />
              <path
                d={LEAF_SHAPES[leafShape(i)].veins}
                fill="none"
                stroke={LEAF_TONES[leafTone(i)][3]}
                strokeWidth=".75"
                strokeLinecap="round"
                opacity=".8"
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
