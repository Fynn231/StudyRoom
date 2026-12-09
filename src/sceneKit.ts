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
/** Draws every frame; a device that cannot keep up settles for about 30 a second. */
export function framePacer() {
  let cost = 0;
  return {
    due: (since: number) => since >= (cost > 9 ? 30 : 14),
    time(draw: () => void) {
      const began = performance.now();
      draw();
      cost = cost * 0.9 + (performance.now() - began) * 0.1;
    },
  };
}
// Building a gradient for every particle, every frame, is what made scenes stutter.
const glows = new Map<string, HTMLCanvasElement | null>();
function glowSprite(rgb: string) {
  let sprite = glows.get(rgb);
  if (sprite === undefined) {
    const canvas = globalThis.document?.createElement("canvas");
    const g = canvas?.getContext?.("2d");
    sprite = null;
    if (canvas && g) {
      canvas.width = canvas.height = 128;
      const fill = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      fill.addColorStop(0, `rgba(${rgb},1)`);
      fill.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = fill;
      g.fillRect(0, 0, 128, 128);
      sprite = canvas;
    }
    glows.set(rgb, sprite);
  }
  return sprite;
}
export function glow(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rgb: string,
  alpha: number,
) {
  const sprite = glowSprite(rgb);
  if (!sprite) return;
  const before = g.globalAlpha;
  g.globalAlpha = before * clamp(alpha);
  g.drawImage(sprite, x - r, y - r, r * 2, r * 2);
  g.globalAlpha = before;
}
