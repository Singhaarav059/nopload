"use client";

// A tool's own 3D object on the page. three.js and the model load only when the
// object comes near the screen. It either plays the tool's job once and rests
// (mode "play"), or follows a driver (mode "driven": a scroll story sets its
// progress). With reduced motion it shows the finished job, still; without
// WebGL the fallback (the tool's icon) stays.

import { useEffect, useRef, type ReactNode } from "react";
import { reducedMotion, onThemeChange } from "@/lib/paper";

// The object's code (three.js and the models), for the offline warm-up
// (src/lib/offline.ts): the same import the object makes, so the same chunks.
export const prepareObject = () => import("./runtime");

export type Driver = { get(): number; set(p: number): void; on(fn: () => void): () => void };

export function createDriver(start = 0): Driver {
  let p = start;
  const fns = new Set<() => void>();
  return {
    get: () => p,
    set(v) {
      if (v === p) return;
      p = v;
      for (const f of fns) f();
    },
    on(fn) {
      fns.add(fn);
      return () => fns.delete(fn);
    },
  };
}

type Props = {
  tool: string;
  mode?: "play" | "driven";
  driver?: Driver;
  /** seconds the "play" run takes */
  duration?: number;
  className?: string;
  fallback?: ReactNode;
};

export function ToolObject({ tool, mode = "play", driver, duration = 3.2, className = "", fallback }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const box = wrap.current;
    const cv = canvas.current;
    if (!box || !cv) return;
    let alive = true;
    let stop = () => {};
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        prepareObject().then((rt) => {
          if (!alive || !rt.hasWebGL()) return;
          const stage = new rt.Stage(cv, { dark: rt.toneOf(box).dark });
          const still = reducedMotion();
          let raf = 0;
          let start = 0;
          let p = still ? 1 : mode === "driven" ? (driver?.get() ?? 0) : 0;
          // one quick render per move; once the object rests a moment, keep refining it into a soft, clean still
          let settle = 0;
          let settleRaf = 0;
          const refine = () => {
            settleRaf = stage.refine(2, 40) ? requestAnimationFrame(refine) : 0;
          };
          const draw = (t = 0) => {
            stage.frame(p, t);
            clearTimeout(settle);
            cancelAnimationFrame(settleRaf);
            settle = window.setTimeout(() => (settleRaf = requestAnimationFrame(refine)), 140);
          };
          const fit = () => {
            const r = box.getBoundingClientRect();
            stage.size(r.width, r.height, Math.min(2, devicePixelRatio || 1));
            draw();
          };
          const build = () => {
            rt.showTool(stage, tool, rt.toneOf(box));
            fit();
            box.dataset.ready = "1";
          };
          build();
          const ro = new ResizeObserver(fit);
          ro.observe(box);
          const offTheme = onThemeChange(build);
          // play: run the job once while on screen, then rest on the finished pose
          const vis = new IntersectionObserver(([v]) => {
            if (still || mode !== "play") return;
            if (v.isIntersecting && p < 1 && !raf) {
              const tick = (now: number) => {
                if (!start) start = now - p * duration * 1000;
                p = Math.min(1, (now - start) / (duration * 1000));
                draw((now - start) / 1000);
                raf = p < 1 ? requestAnimationFrame(tick) : 0;
              };
              raf = requestAnimationFrame(tick);
            }
          });
          vis.observe(box);
          // driven: draw whenever the driver moves, at most once a frame
          let pending = 0;
          const offDrive = mode === "driven" && driver && !still
            ? driver.on(() => {
                if (pending) return;
                pending = requestAnimationFrame(() => {
                  pending = 0;
                  p = driver.get();
                  draw(p * 6);
                });
              })
            : () => {};
          stop = () => {
            cancelAnimationFrame(raf);
            cancelAnimationFrame(pending);
            cancelAnimationFrame(settleRaf);
            clearTimeout(settle);
            ro.disconnect();
            vis.disconnect();
            offTheme();
            offDrive();
            stage.dispose();
          };
          // The object is decoration: if its code can't load (offline before it was ever fetched), the tool runs without it.
        }).catch(() => {});
      },
      { rootMargin: "300px" },
    );
    io.observe(box);
    return () => {
      alive = false;
      io.disconnect();
      stop();
    };
  }, [tool, mode, driver, duration]);

  return (
    <div ref={wrap} className={`tool-object ${className}`}>
      {fallback && <div className="tool-object-fallback" aria-hidden>{fallback}</div>}
      <canvas ref={canvas} aria-hidden className="tool-object-canvas" />
    </div>
  );
}
