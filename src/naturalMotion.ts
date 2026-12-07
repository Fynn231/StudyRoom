import { useLayoutEffect, useRef, type RefObject } from "react";
import {
  createWindField,
  stepWindField,
  windPose,
  type SceneryKind,
  type WindField,
} from "./openScenery.js";

export const DECORATION_COUNT = 48;
export function useNaturalMotion(
  ref: RefObject<HTMLDivElement | null>,
  moving: boolean,
  suspended = false,
  kind: SceneryKind = "moon",
) {
  // Each mounted owner retains positions and momentum across motion, visibility,
  // Focus and preset toggles. Layout changes never assign a new path.
  const fields = useRef(new Map<SceneryKind, WindField>());
  useLayoutEffect(() => {
    const layer = ref.current;
    if (!layer) return;
    const elements = [
      ...layer.querySelectorAll<SVGElement | HTMLElement>(
        kind === "welcome" ? ":scope > i" : ":scope > svg.flower",
      ),
    ];
    let field = fields.current.get(kind);
    if (!field || field.bodies.length !== elements.length) {
      field = createWindField(elements.length, kind);
      fields.current.set(kind, field);
    }
    const state = field;
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let raf = 0,
      previous: number | null = null;
    function draw() {
      elements.forEach((el, i) => {
        const p = windPose(state, i, window.innerWidth, window.innerHeight);
        if (kind === "leaves") {
          el.style.width = `${p.size.toFixed(3)}px`;
          el.style.height = `${p.size.toFixed(3)}px`;
          el.style.translate = "none";
        }
        if (kind === "welcome") {
          el.style.transform = `translate3d(${p.x.toFixed(3)}px,${p.y.toFixed(3)}px,0)`;
          const face = el.firstElementChild as HTMLElement | null;
          if (face)
            face.style.transform = `rotateX(${p.tiltX.toFixed(3)}deg) rotateY(${p.tiltY.toFixed(3)}deg) rotate(${p.rotation.toFixed(3)}deg)`;
        } else
          el.style.transform = `translate3d(${p.x.toFixed(3)}px,${p.y.toFixed(3)}px,0) rotateX(${p.tiltX.toFixed(3)}deg) rotateY(${p.tiltY.toFixed(3)}deg) rotate(${p.rotation.toFixed(3)}deg)`;
      });
    }
    function active() {
      return moving && !suspended && !document.hidden && !media?.matches;
    }
    function loop(now: number) {
      raf = 0;
      if (!active()) return;
      if (previous !== null)
        stepWindField(state, (now - previous) / 1000, window.innerWidth, window.innerHeight);
      previous = now;
      draw();
      raf = window.requestAnimationFrame(loop);
    }
    function sync() {
      window.cancelAnimationFrame?.(raf);
      raf = 0;
      previous = null;
      layer!.dataset.paused = String(document.hidden || suspended);
      layer!.dataset.reduced = String(!!media?.matches);
      layer!.dataset.running = String(active());
      if (active() && window.requestAnimationFrame) raf = window.requestAnimationFrame(loop);
    }
    draw();
    sync();
    document.addEventListener("visibilitychange", sync);
    media?.addEventListener("change", sync);
    window.addEventListener("resize", draw);
    return () => {
      window.cancelAnimationFrame?.(raf);
      document.removeEventListener("visibilitychange", sync);
      media?.removeEventListener("change", sync);
      window.removeEventListener("resize", draw);
      if (kind === "leaves")
        elements.forEach((el) => {
          el.style.removeProperty("width");
          el.style.removeProperty("height");
          el.style.removeProperty("translate");
        });
    };
  }, [ref, moving, suspended, kind]);
}
