import { DAHLIAS, dahliaPetals } from "./dahlia.js";
import { TAU, clamp, glow, seed, wrap, type Paint } from "./sceneKit.js";

// Dahlia heads are drawn once per variety and bloom stage, then stamped.
const sprites = new Map<string, HTMLCanvasElement>();
function dahliaSprite(kind: number, stage: number) {
  const key = `${kind}:${stage}`;
  let sprite = sprites.get(key);
  if (!sprite) {
    sprite = document.createElement("canvas");
    sprite.width = sprite.height = 256;
    const g = sprite.getContext("2d")!;
    g.translate(128, 128);
    g.scale(80, 80);
    const variety = DAHLIAS[kind];
    g.strokeStyle = "rgba(90,25,40,.22)";
    g.lineWidth = 0.018;
    for (const petal of dahliaPetals(variety, kind, stage / 6)) {
      const path = new Path2D(petal.d);
      g.fillStyle = petal.fill;
      g.fill(path);
      g.stroke(path);
    }
    g.fillStyle = variety.heart;
    g.beginPath();
    g.arc(0, 0, 0.14, 0, TAU);
    g.fill();
    sprites.set(key, sprite);
  }
  return sprite;
}

function leaf(g: CanvasRenderingContext2D, x: number, y: number, size: number, angle: number) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(size * 0.45, -size * 0.38, size, 0);
  g.quadraticCurveTo(size * 0.45, size * 0.38, 0, 0);
  g.fill();
  g.restore();
}

// A pointed five-lobed maple silhouette, radius about 1.
const MAPLE: Array<[number, number]> = [
  [0, -1],
  [0.2, -0.5],
  [0.55, -0.65],
  [0.48, -0.22],
  [0.98, -0.28],
  [0.72, 0.1],
  [0.86, 0.34],
  [0.3, 0.36],
  [0.34, 0.74],
  [0.05, 0.52],
  [0.02, 1],
  [-0.05, 0.52],
  [-0.34, 0.74],
  [-0.3, 0.36],
  [-0.86, 0.34],
  [-0.72, 0.1],
  [-0.98, -0.28],
  [-0.48, -0.22],
  [-0.55, -0.65],
  [-0.2, -0.5],
];
function maple(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  angle: number,
  color: string,
) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.scale(size, size);
  g.fillStyle = color;
  g.beginPath();
  MAPLE.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
  g.fill();
  g.restore();
}
const AUTUMN = ["#b4432c", "#d0662f", "#e39a3b", "#8f3524", "#c9852d"];

// One bough reaching in from a top corner. Returns points along it for hanging things.
function bough(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  right: boolean,
  color: string,
  t: number,
) {
  const side = right ? -1 : 1;
  const x0 = right ? w + 10 : -10;
  const reach = Math.min(w * 0.3, 420);
  const sway = Math.sin(t * 0.35 + (right ? 2 : 0)) * 4;
  const points: Array<[number, number]> = [];
  g.strokeStyle = color;
  g.lineCap = "round";
  const limbs = [
    { y: h * 0.07, length: 1, drop: h * 0.13, width: 11 },
    { y: h * 0.17, length: 0.55, drop: h * 0.16, width: 6 },
    { y: h * 0.02, length: 0.72, drop: -h * 0.01, width: 5 },
  ];
  for (const limb of limbs) {
    const ex = x0 + side * reach * limb.length;
    const ey = limb.y + limb.drop + sway;
    const cx = x0 + side * reach * limb.length * 0.5;
    const cy = limb.y;
    g.lineWidth = limb.width;
    g.beginPath();
    g.moveTo(x0, limb.y);
    g.quadraticCurveTo(cx, cy, ex, ey);
    g.stroke();
    for (let k = 1; k <= 9; k++) {
      const u = k / 9;
      const v = 1 - u;
      points.push([
        v * v * x0 + 2 * v * u * cx + u * u * ex,
        v * v * limb.y + 2 * v * u * cy + u * u * ey,
      ]);
    }
  }
  return points;
}

export const seasonPaints = {
  // Juliette: a dahlia border that opens, bloom by bloom, while you focus.
  dahlias(g, w, h, t, p) {
    const unit = Math.max(0.6, Math.min(1.25, w / 1200));
    for (const right of [false, true]) {
      for (let i = 6; i >= 0; i--) {
        const n = i + (right ? 7 : 0);
        const spread = Math.min(w * 0.23, 330);
        const inset = (i / 6) * spread + (seed(n, 1) - 0.5) * 30;
        const x = right ? w - inset : inset;
        const tall = (190 - i * 20 + seed(n, 2) * 50) * unit;
        const sway = Math.sin(t * 0.5 + n * 1.3) * 5;
        const hx = x + sway;
        const hy = h - tall;
        g.strokeStyle = "#4f6b3c";
        g.lineWidth = 3.5 * unit;
        g.beginPath();
        g.moveTo(x, h + 4);
        g.quadraticCurveTo(x - sway, h - tall * 0.5, hx, hy);
        g.stroke();
        g.fillStyle = n % 2 ? "#5c7d45" : "#6f8f52";
        leaf(g, x, h - tall * 0.25, 52 * unit, right ? -2.5 : -0.65);
        leaf(g, x, h - tall * 0.42, 42 * unit, right ? -0.7 : -2.4);
        // Each head opens in turn, from buds at the start to a full border.
        const opening = clamp(0.35 + p * 1.5 - seed(n, 4) * 0.55);
        const stage = Math.max(1, Math.round(opening * 6));
        const size = (150 + seed(n, 3) * 70 - i * 11) * unit;
        g.save();
        g.translate(hx, hy);
        g.rotate(Math.sin(t * 0.4 + n) * 0.05);
        g.scale(1, 0.9);
        g.drawImage(dahliaSprite(n % DAHLIAS.length, stage), -size / 2, -size / 2, size, size);
        g.restore();
      }
    }
  },
  // Moon Garden: the moon climbs and fills while moonflowers open below it.
  moonrise(g, w, h, t, p) {
    const r = Math.max(26, Math.min(78, w * 0.055));
    const x = w * 0.9;
    // Narrow screens keep the moon above the clock.
    const y = h * ((w < 600 ? 0.25 : 0.34) - p * (w < 600 ? 0.1 : 0.17));
    glow(g, x, y, r * 4.2, "214,232,255", 0.34 + p * 0.3);
    g.fillStyle = "#f4f2e4";
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
    for (let i = 0; i < 6; i++) {
      g.fillStyle = "rgba(150,164,180,.22)";
      g.beginPath();
      g.arc(
        x + (seed(i, 1) - 0.5) * r * 1.3,
        y + (seed(i, 2) - 0.5) * r * 1.3,
        r * (0.06 + seed(i, 3) * 0.14),
        0,
        TAU,
      );
      g.fill();
    }
    // The shaded side of the disc withdraws as the session goes on.
    g.save();
    g.beginPath();
    g.arc(x, y, r + 0.5, 0, TAU);
    g.clip();
    g.fillStyle = "rgba(52,70,100,.8)";
    g.beginPath();
    g.arc(x - r * (0.55 + p * 1.6), y - r * 0.12, r * 1.04, 0, TAU);
    g.fill();
    g.restore();
    for (let i = 0; i < 4; i++) {
      const cw = w * (0.12 + seed(i, 5) * 0.12);
      const cx = wrap(seed(i, 6) + t * 0.0022) * (w + cw * 2) - cw;
      g.fillStyle = "rgba(226,236,248,.13)";
      g.beginPath();
      g.ellipse(cx, h * (0.12 + i * 0.09), cw, 10 + seed(i, 7) * 10, 0, 0, TAU);
      g.fill();
    }
    // A shooting star crosses now and then.
    const streak = (t % 17) / 1.4;
    if (streak < 1) {
      const sx = w * (0.15 + 0.4 * streak);
      const sy = h * (0.06 + 0.12 * streak);
      const tail = g.createLinearGradient(sx - 90, sy - 27, sx, sy);
      tail.addColorStop(0, "rgba(255,255,255,0)");
      tail.addColorStop(1, `rgba(255,255,255,${Math.sin(Math.PI * streak)})`);
      g.strokeStyle = tail;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(sx - 90, sy - 27);
      g.lineTo(sx, sy);
      g.stroke();
    }
    for (let i = 0; i < 28; i++) {
      const right = i % 2 === 1;
      const inset = seed(i, 8) * Math.min(w * 0.24, 340);
      const bx = right ? w - inset : inset;
      const tall = 55 + seed(i, 9) * 160 * (1 - inset / (w * 0.4));
      const sway = Math.sin(t * 0.45 + i) * 5;
      g.strokeStyle = "rgba(24,52,56,.85)";
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(bx, h + 4);
      g.quadraticCurveTo(bx, h - tall * 0.6, bx + sway, h - tall);
      g.stroke();
      g.fillStyle = "rgba(30,66,66,.8)";
      leaf(g, bx, h - tall * 0.3, 40, right ? -2.5 : -0.65);
      if (i % 3 === 0) continue;
      const open = clamp(0.25 + p * 1.4 - seed(i, 10) * 0.5);
      const fx = bx + sway;
      const fy = h - tall;
      glow(g, fx, fy, 26, "205,230,255", 0.35 * open);
      g.save();
      g.translate(fx, fy);
      g.rotate(seed(i, 11) * TAU);
      const size = 12 + open * 17;
      g.fillStyle = "rgba(240,246,255,.95)";
      for (let k = 0; k < 5; k++) {
        g.rotate(TAU / 5);
        leaf(g, 0, 0, size, 0);
      }
      g.fillStyle = "#f2d98a";
      g.beginPath();
      g.arc(0, 0, 2.6, 0, TAU);
      g.fill();
      g.restore();
    }
  },
  // Autumn: the boughs let go of their leaves and the pile below grows.
  maples(g, w, h, t, p) {
    const unit = Math.max(0.65, Math.min(1.2, w / 1200));
    glow(g, w * 0.5, h * 1.05, w * 0.55, "255,170,80", 0.2);
    for (const right of [false, true]) {
      const points = bough(g, w, h, right, "#5d3a2a", t);
      points.forEach(([x, y], i) => {
        for (let k = 0; k < 3; k++) {
          const n = i * 3 + k + (right ? 100 : 0);
          if (seed(n, 4) < p * 0.7) continue;
          maple(
            g,
            x + (seed(n, 1) - 0.5) * 46,
            y + (seed(n, 2) - 0.3) * 36,
            (11 + seed(n, 3) * 11) * unit,
            Math.sin(t * 0.9 + n) * 0.16 + (seed(n, 5) - 0.5) * 2,
            AUTUMN[n % AUTUMN.length],
          );
        }
      });
    }
    const pile = Math.round(150 + p * 170);
    for (let i = 0; i < pile; i++) {
      const edge = Math.pow(seed(i, 6), 1.7) * w * 0.5;
      const x = i % 2 ? w - edge : edge;
      const height = (96 + p * 90) * unit * Math.pow(1 - edge / (w * 0.52), 1.4);
      maple(
        g,
        x,
        h - seed(i, 7) * height + 6,
        (12 + seed(i, 8) * 12) * unit,
        seed(i, 9) * TAU,
        AUTUMN[(i * 3) % AUTUMN.length],
      );
    }
  },
  // Winter: snow falls, and the drifts deepen for as long as you stay.
  snow(g, w, h, t, p) {
    for (let i = 0; i < 18; i++) {
      const right = i % 2 === 1;
      const inset = seed(i, 1) * Math.min(w * 0.25, 360);
      const x = right ? w - inset : inset;
      const tall = (90 + seed(i, 2) * 150) * Math.max(0.6, Math.min(1.15, w / 1100));
      const base = h - 18;
      for (let k = 0; k < 4; k++) {
        const top = base - tall + k * tall * 0.2;
        const half = tall * (0.1 + k * 0.055);
        g.fillStyle = i % 3 ? "#35566b" : "#2a465c";
        g.beginPath();
        g.moveTo(x, top);
        g.lineTo(x - half, top + tall * 0.3);
        g.lineTo(x + half, top + tall * 0.3);
        g.fill();
        g.fillStyle = "rgba(246,251,255,.85)";
        g.beginPath();
        g.moveTo(x, top);
        g.lineTo(x - half * 0.42, top + tall * 0.126);
        g.lineTo(x, top + tall * 0.1);
        g.lineTo(x + half * 0.42, top + tall * 0.126);
        g.fill();
      }
    }
    [
      ["#d6e5f5", 1],
      ["#eaf3fd", 0.72],
      ["#fbfdff", 0.46],
    ].forEach(([color, scale], layer) => {
      const depth = (34 + p * 80) * (scale as number);
      g.fillStyle = color as string;
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w + 24; x += 24)
        g.lineTo(
          x,
          h -
            depth -
            Math.sin(x * 0.006 + layer * 2) * 12 -
            Math.pow(Math.abs(x / w - 0.5) * 2, 2) * depth * 0.55,
        );
      g.lineTo(w, h);
      g.fill();
    });
    const count = Math.round(Math.min(170, w / 8) + p * 40);
    for (let i = 0; i < count; i++) {
      const depth = 0.4 + seed(i, 3);
      const y = wrap(seed(i, 4) + t * 0.022 * depth) * (h + 20) - 10;
      const x = wrap(seed(i, 5) + Math.sin(t * 0.3 + i) * 0.012 + t * 0.003) * (w + 20) - 10;
      g.fillStyle = `rgba(255,255,255,${0.45 + depth * 0.4})`;
      g.beginPath();
      g.arc(x, y, 1 + depth * 1.9, 0, TAU);
      g.fill();
    }
    for (const x of [0, w]) glow(g, x, 0, Math.min(260, w * 0.28), "255,255,255", 0.55);
  },
  // Spring: bare boughs fill with blossom as you work.
  blossom(g, w, h, t, p) {
    const unit = Math.max(0.65, Math.min(1.2, w / 1200));
    const flower = (x: number, y: number, size: number, angle: number, color: string) => {
      g.save();
      g.translate(x, y);
      g.rotate(angle);
      g.fillStyle = color;
      for (let k = 0; k < 5; k++) {
        g.rotate(TAU / 5);
        g.beginPath();
        g.moveTo(0, 0);
        g.bezierCurveTo(
          size * 0.5,
          -size * 0.62,
          size * 1.15,
          -size * 0.45,
          size * 0.92,
          -size * 0.1,
        );
        g.lineTo(size * 0.82, 0);
        g.lineTo(size * 0.92, size * 0.1);
        g.bezierCurveTo(size * 1.15, size * 0.45, size * 0.5, size * 0.62, 0, 0);
        g.fill();
      }
      g.fillStyle = "#d66b8c";
      g.beginPath();
      g.arc(0, 0, size * 0.17, 0, TAU);
      g.fill();
      g.restore();
    };
    for (const right of [false, true]) {
      bough(g, w, h, right, "#6b4a43", t).forEach(([x, y], i) => {
        for (let k = 0; k < 3; k++) {
          const n = i * 3 + k + (right ? 100 : 0);
          const open = clamp(0.4 + p * 1.5 - seed(n, 4) * 0.8);
          if (open <= 0) continue;
          flower(
            x + (seed(n, 1) - 0.5) * 42,
            y + (seed(n, 2) - 0.5) * 34,
            (10 + seed(n, 3) * 11) * unit * (0.4 + open * 0.6),
            seed(n, 5) * TAU + Math.sin(t * 0.6 + n) * 0.12,
            n % 3 ? "#ffd3e0" : "#fff0f4",
          );
        }
      });
    }
    for (let i = 0; i < 80; i++) {
      const edge = seed(i, 6) * w * 0.24;
      const x = i % 2 ? w - edge : edge;
      const tall = 16 + seed(i, 7) * 46;
      g.fillStyle = i % 3 ? "#5f9462" : "#77ab6d";
      leaf(g, x, h + 4, tall, -Math.PI / 2 + Math.sin(t * 0.7 + i) * 0.14);
      if (i % 5 === 0) flower(x, h - tall, 8, i, i % 2 ? "#fff2a8" : "#ffffff");
    }
    const petals = Math.round(18 + p * 36);
    for (let i = 0; i < petals; i++) {
      const y = wrap(seed(i, 8) + t * (0.012 + seed(i, 9) * 0.012)) * (h + 30) - 15;
      const x = wrap(seed(i, 10) + t * 0.008 + Math.sin(t * 0.5 + i) * 0.02) * (w + 30) - 15;
      g.fillStyle = i % 2 ? "rgba(255,194,214,.9)" : "rgba(255,226,235,.95)";
      leaf(g, x, y, 10 + seed(i, 11) * 6, t * 0.8 + i);
    }
  },
  // Summer: a meadow whose sunflowers stand taller the longer you focus.
  meadow(g, w, h, t, p) {
    const unit = Math.max(0.6, Math.min(1.2, w / 1200));
    const sun = Math.max(40, Math.min(70, w * 0.05));
    glow(g, w * 0.91, h * 0.13, sun * 4, "255,236,140", 0.75);
    g.fillStyle = "#ffe272";
    g.beginPath();
    g.arc(w * 0.91, h * 0.13, sun, 0, TAU);
    g.fill();
    for (let i = 0; i < 5; i++) {
      const cw = (60 + seed(i, 1) * 70) * unit;
      const cx = wrap(seed(i, 2) + t * 0.004) * (w + cw * 4) - cw * 2;
      const cy = h * (0.08 + seed(i, 3) * 0.28);
      g.fillStyle = "rgba(255,255,255,.55)";
      g.beginPath();
      g.ellipse(cx, cy, cw, cw * 0.24, 0, 0, TAU);
      g.ellipse(cx - cw * 0.2, cy - cw * 0.17, cw * 0.45, cw * 0.27, 0, 0, TAU);
      g.fill();
    }
    for (let i = 0; i < Math.round(w / 7); i++) {
      const x = seed(i, 4) * w;
      const edge = Math.pow(Math.abs(x / w - 0.5) * 2, 2);
      const tall = 14 + seed(i, 5) * 30 + edge * 46;
      g.strokeStyle = i % 2 ? "#4c8a4e" : "#6da753";
      g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(x, h + 4);
      g.quadraticCurveTo(x, h - tall * 0.6, x + Math.sin(t * 0.9 + x * 0.02) * 9, h - tall);
      g.stroke();
    }
    for (let i = 0; i < 10; i++) {
      const right = i % 2 === 1;
      const inset = (Math.floor(i / 2) / 4) * Math.min(w * 0.22, 320) + seed(i, 6) * 30;
      const x = right ? w - inset : inset;
      const tall = (90 + seed(i, 7) * 60 - inset * 0.15 + p * 70) * unit;
      const hx = x + Math.sin(t * 0.55 + i) * 6;
      const hy = h - tall;
      g.strokeStyle = "#477a3c";
      g.lineWidth = 4 * unit;
      g.beginPath();
      g.moveTo(x, h + 4);
      g.quadraticCurveTo(x, h - tall * 0.5, hx, hy);
      g.stroke();
      g.fillStyle = "#5b9147";
      leaf(g, x, h - tall * 0.4, 40 * unit, right ? -2.7 : -0.45);
      const size = (24 + seed(i, 8) * 12) * unit * (0.75 + p * 0.25);
      g.save();
      g.translate(hx, hy);
      g.rotate(Math.sin(t * 0.3 + i) * 0.1);
      for (let k = 0; k < 16; k++) {
        g.rotate(TAU / 16);
        g.fillStyle = k % 2 ? "#f6b51e" : "#ffd23c";
        leaf(g, 0, 0, size, 0);
      }
      g.fillStyle = "#6a3f1d";
      g.beginPath();
      g.arc(0, 0, size * 0.36, 0, TAU);
      g.fill();
      g.restore();
    }
    for (let i = 0; i < 5; i++) {
      const side = i % 2 ? 0.86 : 0.1;
      const x = w * side + Math.sin(t * 0.27 + i * 2.2) * w * 0.07;
      const y = h * (0.45 + seed(i, 9) * 0.3) + Math.sin(t * 0.8 + i * 3) * 24;
      const flap = 0.25 + Math.abs(Math.sin(t * 5 + i)) * 0.75;
      g.save();
      g.translate(x, y);
      g.rotate(Math.cos(t * 0.27 + i * 2.2) * 0.4);
      g.fillStyle = i % 2 ? "#ff8f4d" : "#7a6fe0";
      for (const s of [-1, 1]) {
        g.beginPath();
        g.ellipse(s * 8 * flap, -4, 9 * flap, 8, s * 0.5, 0, TAU);
        g.ellipse(s * 6 * flap, 6, 6 * flap, 5, s * -0.5, 0, TAU);
        g.fill();
      }
      g.fillStyle = "#33271f";
      g.fillRect(-1, -9, 2, 18);
      g.restore();
    }
  },
} satisfies Record<string, Paint>;
