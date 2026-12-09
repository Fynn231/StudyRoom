// Original artwork for the falling bodies of Moon Garden and Autumn Letters,
// drawn in a 40 by 40 box around its centre.
const at = (angle: number, radius: number) => {
  const a = (angle * Math.PI) / 180;
  return `${(20 + Math.cos(a) * radius).toFixed(2)} ${(20 + Math.sin(a) * radius).toFixed(2)}`;
};
const petals = Array.from({ length: 5 }, (_, i) => -90 + i * 72);

/** A five-petalled moonflower with a soft point on each petal. */
export const MOONFLOWER =
  `M${at(-126, 8.5)}` +
  petals
    .map(
      (a) =>
        `C${at(a - 33, 17)} ${at(a - 17, 19.5)} ${at(a, 17.6)}` +
        `C${at(a + 17, 19.5)} ${at(a + 33, 17)} ${at(a + 36, 8.5)}`,
    )
    .join("") +
  "Z";
/** The pale star of veins every moonflower carries. */
export const MOONFLOWER_VEINS = petals
  .map((a) => `M${at(a, 3)}Q${at(a - 6, 9)} ${at(a, 15.5)}Q${at(a + 6, 9)} ${at(a, 3)}`)
  .join("");
/** Light catching the edge of the two upper petals. */
export const MOONFLOWER_RIM = `M${at(-150, 13)}C${at(-123, 17)} ${at(-107, 19)} ${at(-90, 17.2)}M${at(-60, 15)}C${at(-35, 19)} ${at(-26, 18)} ${at(-18, 17)}`;

// A lobed leaf: long pointed lobes with toothed sides and deep bays between them.
function lobed(lobes: Array<[number, number]>, bay: number) {
  let d = `M${at(90, 4)}`;
  lobes.forEach(([angle, length], i) => {
    const next = lobes[i + 1];
    d +=
      `L${at(angle - 15, length * 0.52)}L${at(angle - 7, length * 0.55)}` +
      `Q${at(angle - 8, length * 0.8)} ${at(angle, length)}` +
      `Q${at(angle + 8, length * 0.8)} ${at(angle + 7, length * 0.55)}` +
      `L${at(angle + 15, length * 0.52)}`;
    if (next) d += `L${at((angle + next[0]) / 2, bay)}`;
  });
  return d + "Z";
}
const veins = (lobes: Array<[number, number]>) =>
  `M20 37L20 21` +
  lobes.map(([a, length]) => `M20 22Q${at(a, length * 0.3)} ${at(a, length * 0.82)}`).join("");

const JAPANESE: Array<[number, number]> = [
  [150, 11],
  [188, 15.5],
  [228, 17.5],
  [270, 19],
  [312, 17.5],
  [352, 15.5],
  [390, 11],
];
const SUGAR: Array<[number, number]> = [
  [160, 14],
  [212, 17],
  [270, 18.5],
  [328, 17],
  [380, 14],
];
export const LEAF_SHAPES = [
  { blade: lobed(JAPANESE, 5.5), veins: veins(JAPANESE) },
  { blade: lobed(SUGAR, 9.5), veins: veins(SUGAR) },
  // Ginkgo: a fan with a notch at the top.
  {
    blade:
      "M20 29C17 24 8 22 3 14C7 8 12 5.5 18.5 6.5L20 15L21.5 6.5C28 5.5 33 8 37 14C32 22 23 24 20 29Z",
    veins: "M20 37L20 29M20 29L6 14M20 29L9 11M20 29L14 8M20 29L26 8M20 29L31 11M20 29L34 14",
  },
  // Beech: a toothed oval.
  {
    blade:
      "M20 2C23 5 24 6 27 7L26.5 9.5C29 11 30.5 12.5 31.5 15L30 16.5C31.5 19.5 31.5 22 30.5 24.5L28.5 25C28 28 25 31 20 33C15 31 12 28 11.5 25L9.5 24.5C8.5 22 8.5 19.5 10 16.5L8.5 15C9.5 12.5 11 11 13.5 9.5L13 7C16 6 17 5 20 2Z",
    veins:
      "M20 37L20 5M20 27L12 22M20 27L28 22M20 21L11.5 15.5M20 21L28.5 15.5M20 15L14 9.5M20 15L26 9.5",
  },
];
