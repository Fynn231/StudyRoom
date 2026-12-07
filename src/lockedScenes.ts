import { TAU, glow, seed, wrap, type Paint } from "./sceneKit.js";

export const lockedPaints = {
  // A black hole whose disc brightens and tightens as the session deepens.
  horizon(g, w, h, t, p) {
    const x = w * 0.5;
    const y = h * 0.44;
    const r = Math.max(90, Math.min(w, h) * 0.2);
    for (let i = 0; i < 90; i++) {
      g.fillStyle = `rgba(255,236,214,${0.15 + seed(i, 1) * 0.5})`;
      g.fillRect(seed(i, 2) * w, seed(i, 3) * h, 1.4, 1.4);
    }
    glow(g, x, y, r * 4, "255,140,60", 0.1 + p * 0.14);
    g.save();
    g.translate(x, y);
    g.rotate(-0.16);
    const bands = 150;
    const disc = (front: boolean) => {
      for (let i = 0; i < bands; i++) {
        const lane = seed(i, 4);
        const rx = r * (1.25 + lane * (2.1 - p * 0.7));
        const ry = rx * 0.23;
        const speed = (0.5 + p * 0.5) / Math.pow(1 + lane * 2, 1.4);
        const start = seed(i, 5) * TAU + t * speed;
        const from = wrap(start / TAU) * TAU;
        if (from < Math.PI !== front) continue;
        const heat = 1 - lane;
        g.strokeStyle = `rgba(255,${Math.round(130 + heat * 105)},${Math.round(50 + heat * 140)},${0.2 + heat * 0.55})`;
        g.lineWidth = 1 + heat * 2;
        g.beginPath();
        g.ellipse(0, 0, rx, ry, 0, from, from + 0.35 + heat * 0.5);
        g.stroke();
      }
    };
    disc(false);
    glow(g, 0, 0, r * 1.8, "255,180,100", 0.35 + p * 0.25);
    g.fillStyle = "#000";
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fill();
    g.strokeStyle = `rgba(255,208,150,${0.65 + p * 0.35})`;
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(0, 0, r * 1.03, 0, TAU);
    g.stroke();
    disc(true);
    g.restore();
  },
  // Rain on the window at night; the city outside goes to sleep as you work.
  rain(g, w, h, t, p) {
    for (let i = 0; i < 28; i++) {
      const bw = w / 22;
      const x = (i / 28) * w;
      const edge = Math.pow(Math.abs(x / w - 0.5) * 2, 1.5);
      const tall = h * (0.08 + seed(i, 1) * 0.12 + edge * 0.16);
      g.fillStyle = "#0b1220";
      g.fillRect(x, h - tall, bw, tall);
      for (let row = 0; row < tall / 18 - 1; row++)
        for (let col = 0; col < 3; col++) {
          const n = i * 97 + row * 7 + col;
          if (seed(n, 2) > 0.34 * (1 - p * 0.8)) continue;
          g.fillStyle = seed(n, 3) > 0.8 ? "#9fd0ff" : "#f6c777";
          g.fillRect(x + 6 + col * (bw / 3.4), h - tall + 10 + row * 18, 4, 6);
        }
    }
    const bokeh = ["255,176,92", "120,190,255", "255,110,150"];
    for (let i = 0; i < 12; i++) {
      const edge = seed(i, 4) * w * 0.3;
      glow(
        g,
        i % 2 ? w - edge : edge,
        h * (0.62 + seed(i, 5) * 0.34),
        30 + seed(i, 6) * 50,
        bokeh[i % 3],
        0.2,
      );
    }
    g.lineCap = "round";
    for (let i = 0; i < Math.min(220, w / 6); i++) {
      const depth = 0.4 + seed(i, 7);
      const y = wrap(seed(i, 8) + t * 0.55 * depth) * (h + 80) - 40;
      const x = wrap(seed(i, 9) - t * 0.04 * depth) * (w + 80) - 40;
      g.strokeStyle = `rgba(170,200,235,${0.12 + depth * 0.2})`;
      g.lineWidth = depth;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - 3 * depth, y + 22 * depth);
      g.stroke();
    }
    // Drops that cling to the glass and slide.
    for (let i = 0; i < 26; i++) {
      const edge = seed(i, 10) * w * 0.26;
      const x = i % 2 ? w - edge : edge;
      const y = wrap(seed(i, 11) + t * 0.006 * (i % 3)) * h;
      const r = 2 + seed(i, 12) * 3.5;
      g.fillStyle = "rgba(190,215,245,.28)";
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
      g.fillStyle = "rgba(255,255,255,.75)";
      g.beginPath();
      g.arc(x - r * 0.3, y - r * 0.3, r * 0.25, 0, TAU);
      g.fill();
    }
  },
  // Flight through a star field that gathers speed with your focus.
  warp(g, w, h, t, p) {
    const x = w / 2;
    const y = h * 0.44;
    const far = Math.hypot(w, h) * 0.6;
    glow(g, x, y, far * 0.5, "90,130,255", 0.12 + p * 0.16);
    g.lineCap = "round";
    for (let i = 0; i < 230; i++) {
      const angle = seed(i, 1) * TAU;
      const z = wrap(seed(i, 2) + t * (0.035 + seed(i, 3) * 0.03));
      const near = z * z * z;
      const from = 40 + near * far;
      const length = 2 + near * (26 + p * 120);
      g.strokeStyle = `rgba(${i % 5 ? "214,228,255" : "150,180,255"},${Math.min(1, z * 1.4)})`;
      g.lineWidth = 0.6 + near * 2.2;
      g.beginPath();
      g.moveTo(x + Math.cos(angle) * from, y + Math.sin(angle) * from);
      g.lineTo(x + Math.cos(angle) * (from + length), y + Math.sin(angle) * (from + length));
      g.stroke();
    }
  },
} satisfies Record<string, Paint>;
