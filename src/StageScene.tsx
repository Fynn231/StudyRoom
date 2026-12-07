import { memo, useEffect, useRef } from "react";
import type { MethodId } from "./studyMethods.js";
/**
 * The room behind the timer: one original canvas painting per study method.
 * `progress` runs 0 to 1 over the session, so finishing one visibly changes the room.
 */
type G = CanvasRenderingContext2D;
type Paint = (g: G, w: number, h: number, t: number, p: number) => void;
const TAU = Math.PI * 2;
const seed = (i: number, salt: number) => {
  const n = Math.sin((i + 1) * 127.1 + salt * 311.7) * 43758.5453;
  return n - Math.floor(n);
};
const wrap = (n: number) => ((n % 1) + 1) % 1;
function sky(g: G, w: number, h: number, ...stops: string[]) {
  const fill = g.createLinearGradient(0, 0, 0, h);
  stops.forEach((color, i) => fill.addColorStop(i / (stops.length - 1), color));
  g.fillStyle = fill;
  g.fillRect(0, 0, w, h);
}
function glow(g: G, x: number, y: number, r: number, rgb: string, alpha: number) {
  const fill = g.createRadialGradient(x, y, 0, x, y, r);
  fill.addColorStop(0, `rgba(${rgb},${alpha})`);
  fill.addColorStop(0.4, `rgba(${rgb},${alpha * 0.35})`);
  fill.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = fill;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}
function disc(g: G, x: number, y: number, r: number, fill: string) {
  g.fillStyle = fill;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}
function hills(g: G, w: number, h: number, base: number, size: number, salt: number, fill: string) {
  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(0, h);
  for (let x = 0; x <= w + 12; x += 12)
    g.lineTo(
      x,
      base -
        Math.sin((x / w) * 4 + salt) * size -
        Math.sin((x / w) * 11 + salt * 3) * size * 0.28 -
        Math.sin((x / w) * 27 + salt * 5) * size * 0.07,
    );
  g.lineTo(w, h);
  g.fill();
}
function arch(g: G, x: number, top: number, width: number, bottom: number) {
  g.beginPath();
  g.moveTo(x - width / 2, bottom);
  g.lineTo(x - width / 2, top + width / 2);
  g.arc(x, top + width / 2, width / 2, Math.PI, 0);
  g.lineTo(x + width / 2, bottom);
  g.closePath();
}
function fern(g: G, x: number, y: number, length: number, angle: number, color: string) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.strokeStyle = color;
  g.lineCap = "round";
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(length * 0.06, -length * 0.55, length * 0.3, -length);
  g.stroke();
  for (let k = 2; k < 17; k++) {
    const f = k / 17;
    const px = length * (0.12 * f * (1 - f) + 0.3 * f * f);
    const py = -length * (1.1 * f * (1 - f) + f * f);
    const leaf = length * 0.3 * Math.sin(Math.PI * (0.18 + f * 0.8));
    g.lineWidth = Math.max(1.2, length * 0.02 * (1.2 - f));
    g.beginPath();
    g.moveTo(px - leaf, py - leaf * 0.3);
    g.quadraticCurveTo(px - leaf * 0.4, py - leaf * 0.35, px, py);
    g.quadraticCurveTo(px + leaf * 0.5, py - leaf * 0.55, px + leaf * 0.95, py - leaf * 0.5);
    g.stroke();
  }
  g.restore();
}
function gear(g: G, x: number, y: number, r: number, teeth: number, turn: number, color: string) {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  g.fillStyle = color;
  g.beginPath();
  for (let i = 0; i < teeth * 4; i++) {
    const a = ((i - 0.5) / (teeth * 4)) * TAU;
    const radius = i % 4 < 2 ? r : r * (1 - 2.6 / teeth);
    g.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
  }
  g.closePath();
  const spokes = r > 60 ? 6 : 4;
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * TAU;
    const cut = r * (spokes === 6 ? 0.17 : 0.2);
    g.moveTo(Math.cos(a) * r * 0.5 + cut, Math.sin(a) * r * 0.5);
    g.arc(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, cut, 0, TAU, true);
  }
  g.moveTo(r * 0.1, 0);
  g.arc(0, 0, r * 0.1, 0, TAU, true);
  g.fill("evenodd");
  g.restore();
}

const paint: Record<MethodId, Paint> = {
  // Morning Conservatory: the sun climbs behind the glasshouse.
  pomodoro(g, w, h, t, p) {
    sky(g, w, h, "#1f5560", "#5d9583", "#f0bd78");
    const sx = w * (0.22 + p * 0.1),
      sy = h * (0.74 - p * 0.5);
    glow(g, sx, sy, Math.max(w, h) * 0.6, "255,214,140", 0.62 + p * 0.2);
    disc(g, sx, sy, Math.min(w, h) * 0.07, "#ffe9b8");
    hills(g, w, h, h * 0.8, h * 0.06, 1.4, "#28503f");
    hills(g, w, h, h * 0.9, h * 0.05, 3.1, "#1b3b30");
    g.strokeStyle = "rgba(10,32,28,.72)";
    g.lineWidth = Math.max(3, w * 0.004);
    for (let i = -3; i <= 3; i++) {
      g.beginPath();
      g.moveTo(w / 2 + i * w * 0.18, h);
      g.quadraticCurveTo(w / 2 + i * w * 0.17, h * 0.28, w / 2, -h * 0.12);
      g.stroke();
    }
    for (const y of [0.22, 0.48, 0.76]) {
      g.beginPath();
      g.moveTo(0, h * (y + 0.1));
      g.quadraticCurveTo(w / 2, h * (y - 0.1), w, h * (y + 0.1));
      g.stroke();
    }
    for (let i = 0; i < 16; i++) {
      const left = i % 2 === 0;
      const x = left ? seed(i, 1) * w * 0.22 : w - seed(i, 1) * w * 0.22;
      const sway = Math.sin(t * 0.5 + i * 1.3) * 0.035;
      fern(
        g,
        x,
        h * 1.04,
        h * (0.3 + seed(i, 2) * 0.32),
        (left ? 0.1 : -0.45) + (seed(i, 3) - 0.5) * 0.7 + sway,
        i % 3 ? "#0d2a22" : "#14382b",
      );
    }
    for (let i = 0; i < 34; i++) {
      const x = wrap(seed(i, 5) + t * 0.004) * w,
        y = wrap(seed(i, 6) - t * 0.006) * h;
      disc(g, x, y, 0.8 + seed(i, 7) * 1.4, `rgba(255,236,190,${0.2 + 0.4 * seed(i, 8)})`);
    }
  },
  // Night Observatory: star trails lengthen with every minute of focus.
  deep(g, w, h, t, p) {
    sky(g, w, h, "#060b1e", "#101d41", "#2b3a66");
    const cx = w * 0.5,
      cy = h * 0.82,
      reach = Math.hypot(w * 0.6, h);
    g.lineCap = "round";
    for (let i = 0; i < 340; i++) {
      const r = reach * Math.sqrt(0.02 + seed(i, 1) * 0.98);
      const a = seed(i, 2) * TAU + t * 0.004;
      const length = 0.07 + p * 0.8 * (0.75 + seed(i, 3) * 0.25);
      const tint = i % 7 === 0 ? "255,214,170" : i % 5 === 0 ? "170,200,255" : "236,241,255";
      g.strokeStyle = `rgba(${tint},${0.2 + seed(i, 4) * 0.6})`;
      g.lineWidth = 0.7 + seed(i, 5) * 1.5;
      g.beginPath();
      g.arc(cx, cy, r, a - length, a);
      g.stroke();
    }
    glow(g, w * 0.5, h * 1.02, w * 0.6, "120,140,210", 0.35);
    hills(g, w, h, h * 0.9, h * 0.07, 2.2, "#0c1530");
    const dx = w * 0.64,
      dy = h * 0.86,
      r = Math.min(w * 0.11, h * 0.2);
    g.save();
    g.translate(dx, dy - r * 0.3);
    g.rotate(-0.75);
    g.fillStyle = "#1c2748";
    g.fillRect(0, -r * 0.12, r * 1.45, r * 0.24);
    g.restore();
    g.fillStyle = "#070d20";
    g.beginPath();
    g.arc(dx, dy, r, Math.PI, 0);
    g.fill();
    g.fillRect(dx - r * 1.05, dy, r * 2.1, h);
    g.fillStyle = `rgba(255,190,110,${0.65 + 0.1 * Math.sin(t * 0.8)})`;
    g.fillRect(dx - r * 0.13, dy + r * 0.16, r * 0.26, r * 0.34);
    glow(g, dx, dy + r * 0.32, r * 0.9, "255,180,100", 0.35);
    hills(g, w, h, h * 1.02, h * 0.05, 5.1, "#050918");
  },
  // Moonlit Library: the reading lamps come on, shelf by shelf.
  recall(g, w, h, t, p) {
    sky(g, w, h, "#141331", "#1d1c3d", "#15122a");
    const aw = Math.min(w * 0.34, h * 0.86);
    g.save();
    arch(g, w / 2, h * 0.04, aw, h * 0.92);
    g.clip();
    sky(g, w, h, "#1d2b5e", "#4a5a96", "#8d8dbb");
    for (let i = 0; i < 50; i++)
      disc(
        g,
        w / 2 + (seed(i, 1) - 0.5) * aw,
        seed(i, 2) * h * 0.7,
        0.6 + seed(i, 3),
        `rgba(255,255,255,${0.3 + 0.5 * Math.abs(Math.sin(t * 0.4 + i))})`,
      );
    const my = h * 0.11,
      mx = w / 2 + aw * (p * 0.5 - 0.25);
    glow(g, mx, my, aw * 0.7, "226,230,255", 0.6);
    disc(g, mx, my, aw * 0.07, "#f4f2ff");
    hills(g, w, h, h * 0.82, h * 0.04, 2, "#2a3261");
    g.restore();
    g.strokeStyle = "#0d0b20";
    g.lineWidth = Math.max(4, aw * 0.022);
    arch(g, w / 2, h * 0.04, aw, h * 0.92);
    g.stroke();
    g.lineWidth = Math.max(2, aw * 0.01);
    for (const f of [-0.25, 0, 0.25]) {
      g.beginPath();
      g.moveTo(w / 2 + f * aw, h * 0.06);
      g.lineTo(w / 2 + f * aw, h * 0.92);
      g.stroke();
    }
    const books = ["#5b3140", "#2f4858", "#6b5138", "#3c3a63", "#2f5347", "#70413a"];
    const shelf = h / 5,
      side = (w - aw) / 2 - w * 0.02;
    for (let s = 0; s < 2; s++)
      for (let row = 0; row < 5; row++) {
        const x0 = s ? w - side : 0,
          y0 = row * shelf + shelf * 0.94;
        g.fillStyle = "#0e0b1c";
        g.fillRect(x0, row * shelf, side, shelf);
        for (let x = 4, k = 0; x < side - 12; k++) {
          const n = s * 900 + row * 90 + k;
          const bw = 8 + seed(n, 1) * 13,
            bh = shelf * (0.52 + seed(n, 2) * 0.28);
          if (seed(n, 4) > 0.1) {
            g.fillStyle = books[Math.floor(seed(n, 3) * books.length)];
            g.fillRect(x0 + x, y0 - bh, bw - 1.5, bh);
            g.fillStyle = "rgba(232,200,140,.38)";
            g.fillRect(x0 + x + 2, y0 - bh * 0.82, bw - 5.5, 1.5);
          }
          x += bw;
        }
        g.fillStyle = "#35251f";
        g.fillRect(x0, y0, side, shelf * 0.06);
        const lit = Math.min(1, Math.max(0, p * 11 + 1.6 - (row * 2 + s)));
        const lx = x0 + side * (0.3 + seed(row + s * 5, 9) * 0.4);
        const flicker = 0.92 + 0.08 * Math.sin(t * 1.3 + row * 2 + s);
        if (lit) glow(g, lx, y0 - shelf * 0.4, shelf * 1.25, "255,186,104", 0.62 * lit * flicker);
      }
    g.fillStyle = "#0b091a";
    g.fillRect(0, h * 0.93, w, h * 0.07);
  },
  // Lantern Hill: lanterns rise, one for each bit you have brought back.
  spaced(g, w, h, t, p) {
    sky(g, w, h, "#1c1438", "#58305a", "#c06a58");
    for (let i = 0; i < 70; i++)
      disc(
        g,
        seed(i, 1) * w,
        seed(i, 2) * h * 0.5,
        0.5 + seed(i, 3),
        `rgba(255,240,230,${0.25 + 0.4 * Math.abs(Math.sin(t * 0.3 + i))})`,
      );
    hills(g, w, h, h * 0.74, h * 0.1, 0.8, "#5a3153");
    hills(g, w, h, h * 0.84, h * 0.08, 2.7, "#3a2142");
    const count = Math.round(12 + p * 38);
    for (let i = 0; i < count; i++) {
      const depth = 0.35 + seed(i, 1) * 0.75;
      const x = seed(i, 2) * w + Math.sin(t * 0.2 + i * 2) * 14;
      const y = h * 1.1 - wrap(seed(i, 3) + t * 0.005 * depth) * h * 1.25;
      const s = Math.min(w, h * 1.6) * 0.026 * depth;
      glow(g, x, y, s * 4.4, "255,170,84", 0.55);
      const body = g.createLinearGradient(0, y - s, 0, y + s);
      body.addColorStop(0, "#e8793f");
      body.addColorStop(1, "#ffe0a0");
      g.fillStyle = body;
      g.beginPath();
      g.moveTo(x - s * 0.55, y + s);
      g.quadraticCurveTo(x - s * 1.05, y - s * 0.7, x - s * 0.4, y - s * 1.1);
      g.lineTo(x + s * 0.4, y - s * 1.1);
      g.quadraticCurveTo(x + s * 1.05, y - s * 0.7, x + s * 0.55, y + s);
      g.fill();
    }
    hills(g, w, h, h * 0.97, h * 0.05, 4.4, "#1a0f26");
    for (let i = 0; i < 90; i++) {
      const x = (i / 89) * w;
      g.strokeStyle = "#1a0f26";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x, h);
      g.lineTo(x + Math.sin(t * 0.6 + i * 0.4) * 5, h * (0.95 - seed(i, 8) * 0.07));
      g.stroke();
    }
  },
  // Chalk Classroom: the drawing on the board completes itself as you work.
  explain(g, w, h, t, p) {
    sky(g, w, h, "#22483f", "#1c3e37", "#15302b");
    for (let i = 0; i < 26; i++) {
      g.fillStyle = `rgba(225,240,230,${0.012 + seed(i, 4) * 0.02})`;
      g.save();
      g.translate(seed(i, 1) * w, seed(i, 2) * h);
      g.rotate(-0.4 + seed(i, 3) * 0.5);
      g.fillRect(-w * 0.2, 0, w * 0.4, h * 0.07);
      g.restore();
    }
    const curve = (cx: number, cy: number, r: number, k: number, color: string, part: number) => {
      const steps = 700,
        end = Math.floor(steps * part);
      g.strokeStyle = color;
      g.lineWidth = 1.8;
      g.beginPath();
      for (let i = 0; i <= end; i++) {
        const a = (i / steps) * TAU * (k % 1 ? 4 : 1);
        const d = r * Math.cos(k * a);
        const jitter = (seed(i, k) - 0.5) * 1.3;
        g.lineTo(cx + Math.cos(a) * d + jitter, cy + Math.sin(a) * d + jitter);
      }
      g.stroke();
      const a = (end / steps) * TAU * (k % 1 ? 4 : 1);
      const d = r * Math.cos(k * a);
      glow(g, cx + Math.cos(a) * d, cy + Math.sin(a) * d, 16, "255,255,240", 0.75);
    };
    const r = Math.min(w * 0.17, h * 0.36);
    const part = Math.min(1, 0.22 + p * 0.78);
    g.strokeStyle = "rgba(240,246,236,.3)";
    g.lineWidth = 1.2;
    for (const [x, y] of [
      [0.16, 0.46],
      [0.84, 0.46],
    ]) {
      g.beginPath();
      g.arc(w * x, h * y, r, 0, TAU);
      g.moveTo(w * x - r * 1.15, h * y);
      g.lineTo(w * x + r * 1.15, h * y);
      g.moveTo(w * x, h * y - r * 1.15);
      g.lineTo(w * x, h * y + r * 1.15);
      g.stroke();
    }
    curve(w * 0.16, h * 0.46, r, 2.5, "rgba(250,226,150,.85)", part);
    curve(w * 0.84, h * 0.46, r, 1.75, "rgba(176,216,240,.85)", part);
    g.strokeStyle = "rgba(244,176,170,.65)";
    g.lineWidth = 2;
    g.beginPath();
    for (let x = 0; x <= w * part; x += 4)
      g.lineTo(x, h * 0.9 + Math.sin(x * 0.018) * h * 0.035 + (seed(x, 2) - 0.5));
    g.stroke();
    for (let i = 0; i < 46; i++)
      disc(
        g,
        seed(i, 5) * w + Math.sin(t * 0.2 + i) * 9,
        wrap(seed(i, 6) + t * 0.005) * h,
        0.5 + seed(i, 7) * 1.1,
        "rgba(255,255,250,.3)",
      );
  },
  // Rainy Workshop: the city's windows light up while the rain keeps you in.
  problems(g, w, h, t, p) {
    sky(g, w, h, "#0d1a2a", "#1d3348", "#3d4f60");
    for (let layer = 0; layer < 3; layer++) {
      const count = 12 + layer * 3;
      for (let i = 0; i < count; i++) {
        const n = layer * 100 + i;
        const bw = (w / count) * (0.85 + seed(n, 1) * 0.5),
          x = (i / count) * w,
          top = h * (0.26 + layer * 0.16 + seed(n, 2) * 0.28);
        g.fillStyle = ["#24394d", "#182a3b", "#0c1826"][layer];
        g.fillRect(x, top, bw, h);
        const size = 4 + layer * 1.6;
        for (let y = top + size * 2, r = 0; y < h; y += size * 3.2, r++)
          for (let wx = x + size, c = 0; wx < x + bw - size * 2; wx += size * 2.6, c++) {
            const key = n * 997 + r * 31 + c;
            if (seed(key, 3) > 0.09 + p * 0.42) continue;
            g.fillStyle = seed(key, 4) > 0.75 ? "rgba(176,216,235,.65)" : "rgba(255,200,122,.8)";
            g.fillRect(wx, y, size, size * 1.5);
          }
      }
    }
    for (let i = 0; i < 24; i++) {
      const color = ["255,178,94", "255,120,96", "140,206,230"][i % 3];
      const r = 14 + seed(i, 3) * 30;
      g.globalAlpha = 0.16 + 0.08 * Math.sin(t * 0.4 + i);
      disc(g, seed(i, 1) * w, h * (0.72 + seed(i, 2) * 0.28), r, `rgb(${color})`);
      g.globalAlpha = 1;
    }
    g.strokeStyle = "rgba(205,226,240,.26)";
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i < 130; i++) {
      const speed = 0.5 + seed(i, 2) * 0.5;
      const x = seed(i, 1) * w * 1.05,
        y = wrap(seed(i, 3) + t * speed) * h * 1.15 - h * 0.1;
      g.moveTo(x, y);
      g.lineTo(x - 3, y + 14 + speed * 16);
    }
    g.stroke();
    for (let i = 0; i < 70; i++) {
      const slide = i % 6 === 0 ? wrap(seed(i, 6) + t * 0.018) : seed(i, 6);
      const x = seed(i, 5) * w,
        y = slide * h,
        r = 1.2 + seed(i, 7) * 2.6;
      if (i % 6 === 0) {
        g.fillStyle = "rgba(210,230,240,.13)";
        g.fillRect(x - r * 0.5, y - h * 0.16, r, h * 0.16);
      }
      disc(g, x, y, r, "rgba(212,230,240,.4)");
    }
  },
  // Clockwork Atelier: more of the machine is gilded the further you get.
  mixed(g, w, h, t, p) {
    sky(g, w, h, "#2a1a18", "#3c2620", "#1b1112");
    glow(g, w * 0.5, h * 0.5, Math.max(w, h) * 0.6, "226,150,80", 0.34);
    const u = Math.min(w * 0.13, h * 0.3);
    // Each pair meshes: the radii sum to the distance between centers.
    const set = [
      [0.02, 0.2, 1.25, 30],
      [0.09, 0.82, 1, 24],
      [0.235, 0.5, 0.5, 12],
      [0.26, 0.98, 0.62, 15],
      [0.25, 0.02, 0.62, 15],
      [0.98, 0.78, 1.25, 30],
      [0.91, 0.16, 1, 24],
      [0.765, 0.5, 0.5, 12],
      [0.75, 1, 0.62, 15],
      [0.73, 0.04, 0.62, 15],
    ];
    set.forEach(([x, y, size, teeth], i) => {
      const lit = Math.min(1, Math.max(0, p * 11 + 2.4 - i));
      const turn = ((i % 2 ? -1 : 1) * t * 1.5) / teeth;
      const tone = (a: number, b: number) => Math.round(a + (b - a) * lit);
      gear(g, w * x + 5, h * y + 8, u * size, teeth, turn, "rgba(0,0,0,.35)");
      gear(
        g,
        w * x,
        h * y,
        u * size,
        teeth,
        turn,
        `rgb(${tone(82, 196)},${tone(56, 141)},${tone(46, 72)})`,
      );
      disc(g, w * x, h * y, u * size * 0.06, "#2a1a14");
    });
    for (let i = 0; i < 34; i++)
      disc(
        g,
        wrap(seed(i, 1) + t * 0.003) * w,
        wrap(seed(i, 2) - t * 0.005) * h,
        0.7 + seed(i, 3) * 1.3,
        `rgba(255,214,150,${0.2 + seed(i, 4) * 0.35})`,
      );
  },
  // Quiet Hall: daylight crosses the floor as the exam goes on.
  exam(g, w, h, t, p) {
    sky(g, w, h, "#20262f", "#39414b", "#4c4740");
    const vx = w / 2,
      vy = h * 0.5;
    g.fillStyle = "#2c2a29";
    g.beginPath();
    g.moveTo(0, h);
    g.lineTo(vx - w * 0.1, vy + h * 0.12);
    g.lineTo(vx + w * 0.1, vy + h * 0.12);
    g.lineTo(w, h);
    g.fill();
    for (let i = 5; i >= 0; i--) {
      const z = 1 / (1 + i * 0.62);
      for (const s of [-1, 1]) {
        const x = vx + s * w * 0.5 * z,
          ww = w * 0.09 * z,
          top = vy - h * 0.5 * z,
          bottom = vy + h * 0.2 * z;
        arch(g, x, top, ww, bottom);
        const pane = g.createLinearGradient(0, top, 0, bottom);
        pane.addColorStop(0, s < 0 ? "#f5dfb2" : "#8fa2b3");
        pane.addColorStop(1, s < 0 ? "#c79f6c" : "#5b6b7a");
        g.fillStyle = pane;
        g.fill();
        g.strokeStyle = "#1c2027";
        g.lineWidth = Math.max(1, 4 * z);
        g.stroke();
        g.beginPath();
        g.moveTo(x, top);
        g.lineTo(x, bottom);
        g.moveTo(x - ww / 2, (top + bottom) / 2);
        g.lineTo(x + ww / 2, (top + bottom) / 2);
        g.stroke();
      }
      const x = vx - w * 0.5 * z,
        top = vy - h * 0.42 * z,
        floor = vy + h * 0.46 * z,
        reach = w * (0.28 + p * 0.5) * z;
      const beam = g.createLinearGradient(x, top, x + reach, floor);
      beam.addColorStop(0, `rgba(255,224,168,${0.3 + 0.02 * Math.sin(t * 0.5 + i)})`);
      beam.addColorStop(1, "rgba(255,214,150,.04)");
      g.fillStyle = beam;
      g.beginPath();
      g.moveTo(x, top);
      g.lineTo(x + reach, floor);
      g.lineTo(x + reach + w * 0.1 * z, floor);
      g.lineTo(x + w * 0.045 * z, top + h * 0.1 * z);
      g.fill();
    }
    for (let row = 0; row < 4; row++) {
      const z = 0.3 + row * 0.23,
        y = vy + h * 0.46 * z;
      for (let c = -3; c <= 3; c++) {
        if (!c) continue;
        const x = vx + c * w * 0.17 * z,
          dw = w * 0.085 * z;
        g.fillStyle = "#15171b";
        g.fillRect(x - dw / 2, y, dw, h * 0.022 * z);
        g.fillRect(x - dw * 0.44, y, dw * 0.06, h * 0.12 * z);
        g.fillRect(x + dw * 0.38, y, dw * 0.06, h * 0.12 * z);
        g.fillStyle = "#e9e2d2";
        g.fillRect(x - dw * 0.16, y - 1.5, dw * 0.3, 2);
      }
    }
    for (let i = 0; i < 40; i++)
      disc(
        g,
        wrap(seed(i, 1) + t * 0.002) * w * 0.7,
        wrap(seed(i, 2) + t * 0.003) * h,
        0.6 + seed(i, 3),
        "rgba(255,232,190,.35)",
      );
  },
};

function fit(el: HTMLCanvasElement, g: G) {
  const { width: w, height: h } = el.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 1.25);
  const pw = Math.round(w * ratio),
    ph = Math.round(h * ratio);
  if (el.width !== pw || el.height !== ph) {
    el.width = pw;
    el.height = ph;
  }
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  return [w, h] as const;
}

/** A still thumbnail of the same painting, so a method's button shows its real room. */
export const StageThumb = memo(function StageThumb({ method }: { method: MethodId }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current!;
    const g = el.getContext("2d");
    if (!g) return;
    const draw = () => {
      // Painted at room size then scaled, so details keep their proportions.
      const [w, h] = fit(el, g);
      if (!w || !h) return;
      g.scale(w / 720, w / 720);
      paint[method](g, 720, (h / w) * 720, 20, 0.55);
    };
    draw();
    if (!window.ResizeObserver) return;
    const watch = new window.ResizeObserver(draw);
    watch.observe(el);
    return () => watch.disconnect();
  }, [method]);
  return <canvas ref={canvas} className="stage-thumb" aria-hidden="true" />;
});

export const StageScene = memo(function StageScene({
  method,
  suspended,
  progress,
}: {
  method: MethodId;
  suspended: boolean;
  progress: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const time = useRef(20);
  const target = useRef(progress);
  const shown = useRef(progress);
  const redraw = useRef(() => {});
  target.current = progress;
  useEffect(() => {
    const el = canvas.current!;
    const g = el.getContext("2d");
    if (!g || suspended) return;
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let onScreen = true;
    let last: number | null = null;
    const draw = () => {
      const [w, h] = fit(el, g);
      if (w && h) paint[method](g, w, h, time.current, shown.current);
    };
    const active = () => onScreen && !document.hidden && !media?.matches;
    const loop = (now: number) => {
      frame = window.requestAnimationFrame(loop);
      // Slow scenery needs few frames: 20 a second while you work, 12 while idle.
      if (last !== null && now - last < (target.current > 0 ? 48 : 80)) return;
      const step = last === null ? 0 : Math.min((now - last) / 1000, 0.1);
      last = now;
      time.current += step;
      shown.current += (target.current - shown.current) * Math.min(1, step * 1.5);
      draw();
    };
    const sync = () => {
      window.cancelAnimationFrame(frame);
      last = null;
      el.dataset.running = String(active());
      if (active()) frame = window.requestAnimationFrame(loop);
    };
    redraw.current = () => {
      if (active()) return;
      shown.current = target.current;
      draw();
    };
    draw();
    sync();
    const resize = window.ResizeObserver ? new window.ResizeObserver(draw) : null;
    resize?.observe(el);
    const seen = window.IntersectionObserver
      ? new window.IntersectionObserver(([entry]) => {
          onScreen = entry.isIntersecting;
          sync();
        })
      : null;
    seen?.observe(el);
    document.addEventListener("visibilitychange", sync);
    media?.addEventListener?.("change", sync);
    return () => {
      window.cancelAnimationFrame(frame);
      redraw.current = () => {};
      resize?.disconnect();
      seen?.disconnect();
      document.removeEventListener("visibilitychange", sync);
      media?.removeEventListener?.("change", sync);
    };
  }, [method, suspended]);
  // A still scene (reduced motion) follows the session once a percent, not four times a second.
  const percent = Math.round(progress * 100);
  useEffect(() => redraw.current(), [percent]);
  return <canvas ref={canvas} className="stage-scene" data-stage={method} aria-hidden="true" />;
});
