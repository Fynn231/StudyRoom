// Dahlia geometry shared by the falling blooms (SVG) and the garden (canvas).
// A bloom has radius 1.5: rings of pointed, folded petals closing into a tight heart.
export const DAHLIAS = [
  { name: "coral", outer: ["#e8695c", "#ee7b66"], inner: ["#f6a07d", "#fbbd93"], heart: "#b8473f" },
  { name: "blush", outer: ["#e98fac", "#ef9fb8"], inner: ["#f7bfcd", "#fcd8de"], heart: "#c25a7e" },
  { name: "wine", outer: ["#7d1f45", "#8e2850"], inner: ["#a93a62", "#c05578"], heart: "#4f0f2c" },
  {
    name: "apricot",
    outer: ["#ee9b4f", "#f3ab5d"],
    inner: ["#f9c778", "#fddc98"],
    heart: "#c0692b",
  },
  { name: "cream", outer: ["#f0c9b4", "#f5d6c1"], inner: ["#fbe7d3", "#fff3e4"], heart: "#d08f6c" },
  { name: "plum", outer: ["#9a4f9c", "#a95fab"], inner: ["#c181c1", "#d7a4d5"], heart: "#6b2d70" },
] as const;
export type DahliaVariety = (typeof DAHLIAS)[number];

export type Petal = { d: string; fill: string };

const RINGS = [
  { count: 13, reach: 1.5, width: 0.3, tone: ["outer", 0] },
  { count: 13, reach: 1.22, width: 0.26, tone: ["outer", 1] },
  { count: 11, reach: 0.94, width: 0.22, tone: ["inner", 0] },
  { count: 8, reach: 0.66, width: 0.18, tone: ["inner", 1] },
  { count: 6, reach: 0.4, width: 0.13, tone: ["inner", 0] },
] as const;

// `open` runs 0 (tight bud) to 1 (full bloom); `turn` keeps neighbours from matching.
export function dahliaPetals(variety: DahliaVariety, turn: number, open = 1): Petal[] {
  const petals: Petal[] = [];
  RINGS.forEach((ring, r) => {
    const reach = ring.reach * (0.45 + 0.55 * open);
    for (let k = 0; k < ring.count; k++) {
      const angle = turn + r * 0.37 + (k / ring.count) * Math.PI * 2;
      const length = reach * (1 + 0.07 * Math.sin(k * 2.7 + turn * 5 + r));
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const at = (along: number, across: number) =>
        `${(cos * along - sin * across).toFixed(3)},${(sin * along + cos * across).toFixed(3)}`;
      const w = ring.width;
      petals.push({
        d: `M${at(0.06, -w * 0.35)}C${at(length * 0.45, -w)} ${at(length * 0.82, -w * 0.75)} ${at(length, 0)}C${at(length * 0.82, w * 0.75)} ${at(length * 0.45, w)} ${at(0.06, w * 0.35)}Z`,
        fill: variety[ring.tone[0]][(ring.tone[1] + (k % 2)) % 2],
      });
    }
  });
  return petals;
}
