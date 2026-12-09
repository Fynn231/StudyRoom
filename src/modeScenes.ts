import { TAU, glow, seed, wrap, type Paint } from "./sceneKit.js";

const mix = (a: number[], b: number[], t: number) =>
  a.map((v, i) => Math.round(v + (b[i] - v) * Math.min(1, Math.max(0, t))));
const rgb = (c: number[], alpha = 1) => `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;

// Each painter answers the session: `p` runs 0 to 1 as focus goes on.
export const modePaints = {
  // A café at the end of the afternoon; the window turns from gold to dusk.
  cafe(g, w, h, t, p) {
    const x0 = w * 0.6,
      y0 = h * 0.1,
      ww = w * 0.32,
      wh = h * 0.52;
    const top = mix([246, 206, 140], [52, 48, 96], p);
    const low = mix([252, 232, 190], [120, 74, 110], p);
    const sky = g.createLinearGradient(0, y0, 0, y0 + wh);
    sky.addColorStop(0, rgb(top));
    sky.addColorStop(1, rgb(low));
    g.fillStyle = sky;
    g.fillRect(x0, y0, ww, wh);
    g.save();
    g.beginPath();
    g.rect(x0, y0, ww, wh);
    g.clip();
    const lights = Math.round(5 + p * 11);
    for (let i = 0; i < lights; i++) {
      const c = ["255,196,110", "255,150,120", "150,200,255"][i % 3];
      glow(
        g,
        x0 + seed(i, 1) * ww,
        y0 + wh * (0.4 + seed(i, 2) * 0.55),
        18 + seed(i, 3) * 26,
        c,
        0.25 + p * 0.5,
      );
    }
    g.restore();
    g.strokeStyle = "rgba(22,12,8,.92)";
    g.lineWidth = 9;
    g.strokeRect(x0, y0, ww, wh);
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(x0 + ww / 2, y0);
    g.lineTo(x0 + ww / 2, y0 + wh);
    g.moveTo(x0, y0 + wh * 0.46);
    g.lineTo(x0 + ww, y0 + wh * 0.46);
    g.stroke();
    // Pendant lamps.
    for (const lx of [w * 0.22, w * 0.4]) {
      const flicker = 0.92 + 0.05 * Math.sin(t * 2.3 + lx);
      g.strokeStyle = "rgba(20,12,8,.8)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(lx, 0);
      g.lineTo(lx, h * 0.16);
      g.stroke();
      glow(g, lx, h * 0.2, Math.max(150, w * 0.17), "255,190,110", 0.5 * flicker);
      g.fillStyle = "rgba(255,214,150,.95)";
      g.beginPath();
      g.ellipse(lx, h * 0.17, 16, 10, 0, Math.PI, TAU);
      g.fill();
    }
    // Steam off a cup.
    g.lineCap = "round";
    for (let s = 0; s < 3; s++) {
      const sx = w * (0.09 + s * 0.035);
      g.beginPath();
      for (let k = 0; k <= 16; k++) {
        const f = k / 16;
        const x = sx + Math.sin(t * 0.9 + s * 2 + f * 5) * 14 * f;
        const y = h * 0.92 - f * h * 0.22;
        if (k) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.strokeStyle = `rgba(255,240,222,${0.2 + 0.1 * Math.sin(t + s)})`;
      g.lineWidth = 5;
      g.stroke();
    }
    for (let i = 0; i < 36; i++) {
      const x = wrap(seed(i, 1) + t * 0.004 * (0.5 + seed(i, 2))) * w;
      const y = wrap(seed(i, 3) - t * 0.006 * (0.4 + seed(i, 4))) * h;
      g.fillStyle = `rgba(255,222,170,${0.12 + 0.2 * seed(i, 5)})`;
      g.fillRect(x, y, 1.6, 1.6);
    }
  },
  // A night train; the dark rolls by and dawn is waiting at the end.
  train(g, w, h, t, p) {
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, rgb(mix([6, 9, 24], [60, 78, 140], p)));
    sky.addColorStop(0.7, rgb(mix([18, 24, 52], [226, 142, 128], p)));
    sky.addColorStop(1, rgb(mix([26, 30, 60], [250, 190, 130], p)));
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(255,255,255,${(0.15 + seed(i, 3) * 0.5) * (1 - p)})`;
      g.fillRect(seed(i, 1) * w, seed(i, 2) * h * 0.55, 1.4, 1.4);
    }
    glow(g, w * 0.72, h * 0.74, w * 0.45, "255,176,120", p * 0.65);
    const layers = [
      { base: 0.7, amp: 0.07, speed: 0.012, col: [24, 32, 64], f: 0.004 },
      { base: 0.78, amp: 0.06, speed: 0.03, col: [14, 20, 42], f: 0.006 },
      { base: 0.86, amp: 0.05, speed: 0.07, col: [8, 11, 26], f: 0.009 },
    ];
    layers.forEach((layer, li) => {
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w + 12; x += 12) {
        const o = t * layer.speed * w * 0.1;
        const y =
          h * layer.base -
          h * layer.amp * (0.6 + Math.sin((x + o) * layer.f + li * 2) * 0.4) -
          Math.sin((x + o) * layer.f * 2.7) * 8;
        g.lineTo(x, y);
      }
      g.lineTo(w, h);
      g.fillStyle = rgb(mix(layer.col, [60, 40, 70], p * 0.5));
      g.fill();
    });
    for (let i = 0; i < 46; i++) {
      const x = wrap(seed(i, 1) - t * 0.018) * (w + 40) - 20;
      const y = h * (0.66 + seed(i, 2) * 0.2);
      glow(g, x, y, 7, "255,206,130", 0.8 * (1 - p * 0.7));
    }
    // Telegraph poles flick past, wires sagging between them.
    const poles = 5;
    const xs: number[] = [];
    for (let i = 0; i < poles; i++) xs.push(wrap(i / poles - t * 0.075) * (w + 160) - 80);
    xs.sort((a, b) => a - b);
    g.strokeStyle = "rgba(6,8,16,.95)";
    g.lineWidth = 3;
    xs.forEach((x, i) => {
      g.beginPath();
      g.moveTo(x, h * 0.34);
      g.lineTo(x, h);
      g.moveTo(x - 26, h * 0.4);
      g.lineTo(x + 26, h * 0.4);
      g.stroke();
      const next = xs[i + 1];
      if (next === undefined) return;
      for (const dy of [0.4, 0.43]) {
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(x + 26, h * dy);
        g.quadraticCurveTo((x + next) / 2, h * (dy + 0.1), next - 26, h * dy);
        g.stroke();
      }
      g.lineWidth = 3;
    });
    // Window frame and a faint reflection.
    g.strokeStyle = "rgba(8,6,10,.96)";
    g.lineWidth = 44;
    g.strokeRect(0, 0, w, h);
    glow(g, w * 0.2, h * 0.3, w * 0.18, "255,220,180", 0.07);
  },
  // A dome observatory; a constellation draws itself as you focus.
  observatory(g, w, h, t, p) {
    const px = w * 0.72,
      py = h * 0.08;
    const spin = t * 0.006;
    const at = (i: number) => {
      const sx = seed(i, 1) * w,
        sy = seed(i, 2) * h;
      const dx = sx - px,
        dy = sy - py;
      return [
        px + dx * Math.cos(spin) - dy * Math.sin(spin),
        py + dx * Math.sin(spin) + dy * Math.cos(spin),
      ];
    };
    for (let i = 0; i < 140; i++) {
      const [x, y] = at(i + 40);
      const tw = 0.5 + 0.5 * Math.sin(t * (0.6 + seed(i, 7)) + i);
      g.fillStyle = `rgba(226,236,255,${0.2 + seed(i, 3) * 0.5 * tw})`;
      g.fillRect(x, y, 1.3, 1.3);
    }
    const stars = Array.from({ length: 28 }, (_, i) => at(i));
    const total = stars.length - 1;
    // The path still to come, drawn faintly so you can see where it is going.
    g.strokeStyle = "rgba(190,208,255,.09)";
    g.lineWidth = 1;
    g.beginPath();
    stars.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
    const drawn = p * total;
    g.lineWidth = 1.2;
    for (let i = 0; i < total; i++) {
      const part = Math.min(1, Math.max(0, drawn - i));
      if (!part) break;
      const [x1, y1] = stars[i],
        [x2, y2] = stars[i + 1];
      g.strokeStyle = `rgba(190,208,255,${0.55 * part})`;
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x1 + (x2 - x1) * part, y1 + (y2 - y1) * part);
      g.stroke();
    }
    stars.forEach(([x, y], i) => {
      const lit = i <= drawn + 0.2;
      glow(g, x, y, lit ? 16 : 8, "190,208,255", lit ? 0.8 : 0.25);
      g.fillStyle = lit ? "#ffffff" : "rgba(210,222,255,.55)";
      g.beginPath();
      g.arc(x, y, lit ? 2.2 : 1.4, 0, TAU);
      g.fill();
    });
    const cycle = Math.floor(t / 9);
    const phase = (t % 9) / 9;
    if (phase < 0.1 && seed(cycle, 9) > 0.15) {
      const f = phase / 0.1;
      const sx = w * (0.1 + seed(cycle, 1) * 0.7),
        sy = h * (0.05 + seed(cycle, 2) * 0.3);
      g.strokeStyle = `rgba(255,255,255,${1 - f})`;
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(sx + f * 160, sy + f * 70);
      g.lineTo(sx + f * 160 - 70, sy + f * 70 - 30);
      g.stroke();
    }
    // The dome's slit: dark shell all around the opening.
    g.beginPath();
    g.rect(0, 0, w, h);
    g.ellipse(w * 0.5, h * 0.5, w * 0.44, h * 0.66, 0, 0, TAU, true);
    g.fillStyle = "rgba(3,5,11,.88)";
    g.fill("evenodd");
  },
  // Sinking through the dark; the gauge counts your depth.
  abyss(g, w, h, t, p) {
    for (let i = 0; i < 6; i++) {
      const x = w * (0.1 + i * 0.17) + Math.sin(t * 0.2 + i) * 30;
      const grad = g.createLinearGradient(x, 0, x + 90, h * 0.9);
      grad.addColorStop(0, `rgba(160,235,255,${0.13 * (1 - p * 0.85)})`);
      grad.addColorStop(1, "rgba(160,235,255,0)");
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(x - 20, -10);
      g.lineTo(x + 40, -10);
      g.lineTo(x + 170, h * 0.9);
      g.lineTo(x + 40, h * 0.9);
      g.fill();
    }
    for (let i = 0; i < 90; i++) {
      const x = seed(i, 1) * w + Math.sin(t * 0.3 + i) * 8;
      const y = wrap(seed(i, 2) + t * 0.01 * (0.4 + seed(i, 3))) * h;
      g.fillStyle = `rgba(200,240,255,${0.1 + seed(i, 4) * 0.25})`;
      g.fillRect(x, y, 1.5, 1.5);
    }
    const jellies = 2 + Math.round(p * 4);
    for (let j = 0; j < jellies; j++) {
      const x = wrap(seed(j, 1) + Math.sin(t * 0.05 + j) * 0.03) * w;
      const y = h * (0.25 + seed(j, 2) * 0.55) + Math.sin(t * 0.5 + j * 2) * 18;
      const pulse = 0.85 + 0.15 * Math.sin(t * 1.4 + j * 3);
      const r = 22 + seed(j, 3) * 20;
      const col = ["120,255,230", "190,140,255", "255,150,210"][j % 3];
      glow(g, x, y, r * 3.4, col, 0.35);
      g.fillStyle = `rgba(${col},.5)`;
      g.beginPath();
      g.ellipse(x, y, r * pulse, r * 0.75 * pulse, 0, Math.PI, TAU);
      g.fill();
      g.strokeStyle = `rgba(${col},.45)`;
      g.lineWidth = 1.4;
      for (let k = 0; k < 6; k++) {
        const tx = x + (k - 2.5) * (r / 3);
        g.beginPath();
        g.moveTo(tx, y);
        for (let s = 1; s <= 8; s++)
          g.lineTo(tx + Math.sin(t * 1.2 + k + s * 0.7) * 5, y + s * (r * 0.5));
        g.stroke();
      }
    }
    for (let i = 0; i < 8; i++) {
      const life = wrap(seed(i, 1) + t * 0.03);
      const x = w * (0.1 + seed(i, 2) * 0.8) + Math.sin(life * 18 + i) * 10;
      g.strokeStyle = "rgba(200,245,255,.35)";
      g.lineWidth = 1;
      g.beginPath();
      g.arc(x, h * (1.05 - life * 1.1), 2 + seed(i, 3) * 4, 0, TAU);
      g.stroke();
    }
    g.fillStyle = `rgba(0,6,14,${p * 0.45})`;
    g.fillRect(0, 0, w, h);
    // Depth gauge down the right edge.
    const depth = Math.round(40 + p * 960);
    g.strokeStyle = "rgba(150,235,230,.4)";
    g.lineWidth = 1;
    for (let i = 0; i < 40; i++) {
      const y = ((i * 28 - p * 1400) % (h + 56)) + (h + 56);
      const yy = y % (h + 56);
      g.beginPath();
      g.moveTo(w - 18, yy);
      g.lineTo(w - (i % 5 === 0 ? 38 : 28), yy);
      g.stroke();
    }
    g.font = "13px ui-monospace, monospace";
    g.textAlign = "right";
    g.fillStyle = "rgba(190,245,240,.7)";
    g.fillText(`${depth} m`, w - 50, h * 0.5 + 4);
  },
  // A lighthouse in a storm that clears as the session ends.
  lighthouse(g, w, h, t, p) {
    const storm = 1 - p;
    for (let i = 0; i < 70; i++) {
      g.fillStyle = `rgba(255,255,255,${Math.max(0, p - 0.55) * 1.6 * seed(i, 3)})`;
      g.fillRect(seed(i, 1) * w, seed(i, 2) * h * 0.5, 1.4, 1.4);
    }
    for (let i = 0; i < 7; i++) {
      const x = wrap(seed(i, 1) + t * 0.005 * (1 + seed(i, 2))) * (w + 400) - 200;
      glow(
        g,
        x,
        h * (0.08 + seed(i, 3) * 0.3),
        220 + seed(i, 4) * 160,
        "20,28,44",
        0.4 * (0.4 + storm),
      );
    }
    const lx = w * 0.14,
      ly = h * 0.34;
    const aim = Math.sin(t * 0.45) * 0.34 - 0.08;
    const len = w * 1.1;
    const beam = g.createLinearGradient(lx, ly, lx + Math.cos(aim) * len, ly + Math.sin(aim) * len);
    beam.addColorStop(0, "rgba(255,226,160,.5)");
    beam.addColorStop(1, "rgba(255,226,160,0)");
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(lx, ly);
    g.lineTo(lx + Math.cos(aim - 0.07) * len, ly + Math.sin(aim - 0.07) * len);
    g.lineTo(lx + Math.cos(aim + 0.07) * len, ly + Math.sin(aim + 0.07) * len);
    g.fill();
    glow(g, lx, ly, 70, "255,214,140", 0.8);
    g.fillStyle = "#06090f";
    g.beginPath();
    g.moveTo(lx - 22, h * 0.76);
    g.lineTo(lx - 13, ly + 16);
    g.lineTo(lx + 13, ly + 16);
    g.lineTo(lx + 22, h * 0.76);
    g.fill();
    g.fillRect(lx - 20, ly + 8, 40, 8);
    g.fillStyle = "#ffe4a8";
    g.fillRect(lx - 11, ly - 10, 22, 18);
    g.fillStyle = "#06090f";
    g.beginPath();
    g.moveTo(lx - 15, ly - 10);
    g.lineTo(lx, ly - 24);
    g.lineTo(lx + 15, ly - 10);
    g.fill();
    for (let layer = 0; layer < 5; layer++) {
      const base = h * (0.74 + layer * 0.055);
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w + 14; x += 14)
        g.lineTo(
          x,
          base +
            Math.sin(x * 0.011 + t * (0.8 + layer * 0.2) + layer) * (4 + storm * 9) +
            Math.sin(x * 0.027 - t * 0.6) * 2,
        );
      g.lineTo(w, h);
      g.fillStyle = `rgba(${6 + layer * 3},${18 + layer * 5},${28 + layer * 6},.9)`;
      g.fill();
    }
    g.strokeStyle = "rgba(190,215,240,.28)";
    g.lineWidth = 1;
    const drops = Math.round(Math.min(180, w / 6) * storm);
    for (let i = 0; i < drops; i++) {
      const depth = 0.5 + seed(i, 1);
      const x = wrap(seed(i, 2) + t * 0.05 * depth) * (w + 80) - 40;
      const y = wrap(seed(i, 3) + t * 0.9 * depth) * (h + 40) - 20;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - 5 * depth, y + 16 * depth);
      g.stroke();
    }
    const bolt = (t % 8) / 8;
    if (bolt < 0.035 && storm > 0.35) {
      g.fillStyle = `rgba(215,230,255,${0.22 * storm * (1 - bolt / 0.035)})`;
      g.fillRect(0, 0, w, h);
    }
  },
} satisfies Record<string, Paint>;
