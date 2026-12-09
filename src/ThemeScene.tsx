import { memo, useEffect, useRef } from "react";
import { lockedPaints } from "./lockedScenes.js";
import { modePaints } from "./modeScenes.js";
import { TAU, framePacer, glow, seed, wrap, type Paint } from "./sceneKit.js";
import { seasonPaints } from "./seasonScenes.js";

/**
 * Original canvas scenes. Each one responds to the focus session itself:
 * `progress` runs 0 to 1, so the room visibly changes as you work.
 */
export type SceneName =
  | "seeds"
  | "sunset"
  | "mist"
  | "tide"
  | "fireflies"
  | "embers"
  | keyof typeof seasonPaints
  | keyof typeof lockedPaints
  | keyof typeof modePaints;

// Evening skies for the timer card, dark enough to carry white text.
export const STAGE_SKIES: Partial<Record<SceneName, string>> = {
  seeds: "linear-gradient(#1f3a3a, #4f7050 60%, #8a9a5c)",
  sunset: "linear-gradient(#3b2b52, #a4505a 62%, #d98a5a)",
  mist: "linear-gradient(#2b2748, #5d4f84 60%, #8d7aac)",
  tide: "linear-gradient(#10303f, #2f6a77 62%, #5f9c9c)",
  fireflies: "linear-gradient(#0b1c1c, #1c3b2f 60%, #37573c)",
  embers: "linear-gradient(#1e1016, #4a2230 60%, #7e3e3c)",
  dahlias: "linear-gradient(#3d2240, #8c4a58 55%, #c08650)",
  moonrise: "linear-gradient(#070f24, #1b2f55 62%, #34546c)",
  maples: "linear-gradient(#2c1730, #7d3a34 60%, #bd6c37)",
  snow: "linear-gradient(#111f3a, #34517c 60%, #6f8db4)",
  blossom: "linear-gradient(#31264e, #83507c 60%, #c9788f)",
  meadow: "linear-gradient(#17466c, #3d86a0 58%, #c4a152)",
};

const paint: Record<SceneName, Paint> = {
  ...seasonPaints,
  ...lockedPaints,
  ...modePaints,
  // Sage: dandelion seeds. More of them take flight as you focus.
  seeds(g, w, h, t, p) {
    const count = Math.round(16 + p * 28);
    for (let i = 0; i < count; i++) {
      const depth = 0.6 + seed(i, 3) * 0.8;
      const x = wrap(seed(i, 1) + t * 0.006 * depth) * (w + 120) - 60;
      const y = wrap(seed(i, 2) - t * 0.004 * depth) * (h + 120) - 60 + Math.sin(t * 0.5 + i) * 12;
      g.save();
      g.translate(x, y);
      g.rotate(0.35 + Math.sin(t * 0.4 + i * 2) * 0.25);
      g.scale(depth, depth);
      g.strokeStyle = "rgba(255,255,250,.85)";
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, 20);
      for (let k = 0; k < 9; k++) {
        const a = -Math.PI + (k / 8) * Math.PI;
        g.moveTo(0, 0);
        g.lineTo(Math.cos(a) * 12, Math.sin(a) * 12);
      }
      g.stroke();
      g.fillStyle = "#6d5a35";
      g.beginPath();
      g.ellipse(0, 22, 1.5, 4, 0, 0, TAU);
      g.fill();
      g.restore();
    }
  },
  // Peach Glow: the sun sets over the length of your session.
  sunset(g, w, h, t, p) {
    const x = w * 0.93;
    const y = h * (0.2 + p * 0.62);
    const r = Math.max(46, Math.min(96, w * 0.07));
    g.save();
    g.translate(x, y);
    g.rotate(t * 0.02);
    for (let i = 0; i < 12; i++) {
      g.rotate(TAU / 12);
      g.fillStyle = `rgba(255,240,205,${0.09 + 0.04 * Math.sin(t * 0.5 + i * 1.7)})`;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(w, -w * 0.07);
      g.lineTo(w, w * 0.07);
      g.fill();
    }
    g.restore();
    glow(g, x, y, r * 3.4, "255,226,170", 0.6);
    g.fillStyle = `rgb(255,${Math.round(232 - p * 70)},${Math.round(178 - p * 78)})`;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
    for (let i = 0; i < 7; i++) {
      const cw = w * (0.16 + seed(i, 2) * 0.16);
      const cx = wrap(seed(i, 1) + t * 0.0025) * (w + cw * 2) - cw;
      g.fillStyle = "rgba(255,244,226,.3)";
      g.beginPath();
      g.ellipse(cx, h * (0.12 + i * 0.13), cw, 7 + seed(i, 4) * 9, 0, 0, TAU);
      g.fill();
    }
  },
  // Lavender Mist: fog clears and the lavender comes into bloom.
  mist(g, w, h, t, p) {
    for (let i = 0; i < 26; i++) {
      const side = i % 2 ? 1 : 0;
      const x = side ? w - seed(i, 1) * w * 0.16 : seed(i, 1) * w * 0.16;
      const tall = h * (0.16 + seed(i, 2) * 0.2);
      const sway = Math.sin(t * 0.6 + i * 0.9) * 9;
      g.strokeStyle = "#6f7f5c";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x, h);
      g.quadraticCurveTo(x, h - tall * 0.5, x + sway, h - tall);
      g.stroke();
      const florets = 5 + Math.round(p * 8);
      for (let k = 0; k < florets; k++) {
        const f = k / 13;
        g.fillStyle = k % 2 ? "#8f74bd" : "#a991d2";
        g.beginPath();
        g.ellipse(
          x + sway * (1 - f * 0.6) + (k % 2 ? 3.5 : -3.5),
          h - tall + f * tall * 0.46,
          3.6,
          5,
          0,
          0,
          TAU,
        );
        g.fill();
      }
    }
    for (let i = 0; i < 9; i++) {
      const r = w * (0.14 + seed(i, 3) * 0.12);
      const x = wrap(seed(i, 1) + t * 0.004 * (i % 2 ? 1 : -1)) * (w + r * 2) - r;
      glow(g, x, h * (0.45 + seed(i, 2) * 0.5), r, "250,246,255", 0.62 * (1 - p * 0.75));
    }
  },
  // Ocean Haze: the tide comes in as the timer runs down.
  tide(g, w, h, t, p) {
    const level = h * (0.16 + p * 0.3);
    const colors = ["141,199,196", "98,168,172", "62,134,146", "38,104,120"];
    colors.forEach((rgb, i) => {
      const base = h - level * (1 - i * 0.2);
      const crest = (x: number) =>
        base +
        Math.sin(x * 0.006 + t * (0.45 + i * 0.12) + i * 2) * 11 +
        Math.sin(x * 0.013 - t * 0.35 + i) * 5;
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w + 16; x += 16) g.lineTo(x, crest(x));
      g.lineTo(w, h);
      g.fillStyle = `rgba(${rgb},.55)`;
      g.fill();
      g.beginPath();
      for (let x = 0; x <= w + 16; x += 16) g.lineTo(x, crest(x));
      g.strokeStyle = "rgba(244,255,252,.55)";
      g.lineWidth = 1.6;
      g.stroke();
    });
  },
  // Forest Study: one firefly after another lights up among the pines.
  fireflies(g, w, h, t, p) {
    for (let i = 0; i < 24; i++) {
      const x = (i / 23) * w;
      const tall = h * (0.16 + seed(i, 1) * 0.2);
      const half = tall * 0.24;
      g.fillStyle = i % 2 ? "rgba(20,46,36,.62)" : "rgba(28,60,46,.5)";
      for (let k = 0; k < 4; k++) {
        const top = h - tall + k * tall * 0.2;
        const spread = half * (0.45 + k * 0.19);
        g.beginPath();
        g.moveTo(x, top);
        g.lineTo(x - spread, top + tall * 0.42);
        g.lineTo(x + spread, top + tall * 0.42);
        g.fill();
      }
    }
    const count = Math.round(12 + p * 40);
    for (let i = 0; i < count; i++) {
      const x = seed(i, 4) * w + Math.sin(t * 0.3 + i * 3) * 34;
      const y = h * (0.22 + seed(i, 5) * 0.74) + Math.cos(t * 0.24 + i * 2) * 24;
      const pulse = 0.35 + 0.65 * Math.max(0, Math.sin(t * (0.7 + seed(i, 6) * 0.6) + i * 5));
      glow(g, x, y, 17, "240,255,150", 0.85 * pulse);
      g.fillStyle = `rgba(255,255,214,${pulse})`;
      g.beginPath();
      g.arc(x, y, 2.1, 0, TAU);
      g.fill();
    }
  },
  // Rosewood: a hearth that burns warmer the longer you stay with it.
  embers(g, w, h, t, p) {
    const flicker = 0.9 + 0.06 * Math.sin(t * 2.1) + 0.04 * Math.sin(t * 3.7);
    for (const x of [0, w])
      glow(g, x, h, Math.max(260, w * 0.34), "255,158,84", (0.36 + p * 0.4) * flicker);
    const count = Math.round(22 + p * 46);
    for (let i = 0; i < count; i++) {
      const life = wrap(seed(i, 1) + t * (0.018 + seed(i, 2) * 0.022));
      const edge = seed(i, 3) * w * 0.22;
      const x = (i % 2 ? w - edge : edge) + Math.sin(t * 0.8 + i * 2 + life * 6) * 16;
      const y = h * (1.02 - life * 0.95);
      const alpha = Math.sin(Math.PI * life);
      glow(g, x, y, 10, "255,176,92", alpha * 0.7);
      g.fillStyle = `rgba(255,224,166,${alpha})`;
      g.beginPath();
      g.arc(x, y, 1.1 + seed(i, 5) * 1.5, 0, TAU);
      g.fill();
    }
  },
};

export const ThemeScene = memo(function ThemeScene({
  scene,
  moving,
  suspended,
  progress,
  className = "theme-scene",
  contained = false,
}: {
  scene: SceneName;
  moving: boolean;
  suspended: boolean;
  progress: number;
  className?: string;
  // Painted inside its own box (the timer card) instead of across the window.
  contained?: boolean;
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
    if (!g) return;
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last: number | null = null;
    const draw = () => {
      const w = contained ? el.clientWidth : window.innerWidth;
      const h = contained ? el.clientHeight : window.innerHeight;
      if (!w || !h) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.25);
      if (el.width !== Math.round(w * ratio) || el.height !== Math.round(h * ratio)) {
        el.width = Math.round(w * ratio);
        el.height = Math.round(h * ratio);
      }
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, w, h);
      paint[scene](g, w, h, time.current, shown.current);
    };
    let onScreen = true;
    const active = () => moving && !suspended && onScreen && !document.hidden && !media?.matches;
    const pace = framePacer();
    const loop = (now: number) => {
      frame = window.requestAnimationFrame(loop);
      if (last !== null && !pace.due(now - last)) return;
      const step = last === null ? 0 : Math.min((now - last) / 1000, 0.1);
      last = now;
      time.current += step;
      shown.current += (target.current - shown.current) * Math.min(1, step * 1.5);
      pace.time(draw);
    };
    const sync = () => {
      window.cancelAnimationFrame(frame);
      last = null;
      el.dataset.running = String(active());
      if (active()) frame = window.requestAnimationFrame(loop);
    };
    redraw.current = () => {
      if (active() || suspended) return;
      shown.current = target.current;
      draw();
    };
    draw();
    sync();
    window.addEventListener("resize", draw);
    const boxed = contained && window.ResizeObserver ? new window.ResizeObserver(draw) : null;
    boxed?.observe(el);
    const seen =
      contained && window.IntersectionObserver
        ? new window.IntersectionObserver(([entry]) => {
            onScreen = entry.isIntersecting;
            sync();
          })
        : null;
    seen?.observe(el);
    document.addEventListener("visibilitychange", sync);
    media?.addEventListener("change", sync);
    return () => {
      window.cancelAnimationFrame(frame);
      redraw.current = () => {};
      boxed?.disconnect();
      seen?.disconnect();
      window.removeEventListener("resize", draw);
      document.removeEventListener("visibilitychange", sync);
      media?.removeEventListener("change", sync);
    };
  }, [scene, moving, suspended, contained]);
  // A paused or reduced-motion scene still reflects the session, without animating.
  useEffect(() => redraw.current(), [progress]);
  return (
    <canvas
      ref={canvas}
      className={className}
      data-scene={scene}
      aria-hidden="true"
      style={contained ? { background: STAGE_SKIES[scene] } : undefined}
    />
  );
});
