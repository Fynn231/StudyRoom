export type Paint = (
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  p: number,
) => void;
export const TAU = Math.PI * 2;
export const seed = (i: number, salt: number) => {
  const n = Math.sin((i + 1) * 127.1 + salt * 311.7) * 43758.5453;
  return n - Math.floor(n);
};
export const wrap = (n: number) => ((n % 1) + 1) % 1;
export const clamp = (n: number) => Math.min(1, Math.max(0, n));
export function glow(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rgb: string,
  alpha: number,
) {
  const fill = g.createRadialGradient(x, y, 0, x, y, r);
  fill.addColorStop(0, `rgba(${rgb},${alpha})`);
  fill.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = fill;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}
