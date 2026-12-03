"use client";

// The small 3D object on each tool's card. A page can show dozens of cards,
// and a browser allows only a few WebGL contexts, so every card shares one
// renderer: it draws a card's object into that card's own 2D canvas when the
// card comes into view, and plays the tool's job on the card that is pointed
// at or focused. Without WebGL the card keeps its icon.

import { useEffect, useRef, type ReactNode } from "react";
import { reducedMotion } from "@/lib/paper";

type Rt = typeof import("./runtime");
type Job = { tool: string; canvas: HTMLCanvasElement; host: HTMLElement; done?: boolean };

const W = 320, H = 240;
// renders averaged into each resting card
const SPP = 20;
let shared: Promise<{ rt: Rt; stage: InstanceType<Rt["Stage"]>; work: HTMLCanvasElement } | null> | null = null;
function renderer() {
  shared ??= import("./runtime").then((rt) => {
    if (!rt.hasWebGL()) return null;
    const work = document.createElement("canvas");
    const stage = new rt.Stage(work, { dark: rt.toneOf(document.documentElement).dark, shadows: true });
    stage.size(W, H, Math.min(2, devicePixelRatio || 1));
    return { rt, stage, work };
  });
  return shared;
}

// one card drawn at a time, in the order they came into view
const queue: Job[] = [];
let busy = false;
let current: string | null = null;
async function pump() {
  if (busy) return;
  busy = true;
  const r = await renderer();
  while (r && queue.length) {
    const job = queue.shift()!;
    await new Promise((res) => (typeof requestIdleCallback === "function" ? requestIdleCallback(() => res(null), { timeout: 200 }) : setTimeout(res, 16)));
    paint(r, job, undefined);
    job.done = true;
    job.host.dataset.ready = "1";
  }
  busy = false;
}

function paint(r: NonNullable<Awaited<typeof shared>>, job: Job, p: number | undefined, t = 0) {
  const key = job.tool + "|" + job.host.dataset.cat;
  if (current !== key) {
    r.rt.showTool(r.stage, job.tool, r.rt.toneOf(job.host));
    current = key;
  }
  // a resting card is a finished still; a playing card is one quick render per frame
  if (p === undefined || p >= 1) r.stage.still(1, t, SPP);
  else r.stage.frame(p, t);
  const g = job.canvas.getContext("2d");
  if (!g) return;
  g.clearRect(0, 0, job.canvas.width, job.canvas.height);
  g.drawImage(r.work, 0, 0, job.canvas.width, job.canvas.height);
}

export function TileObject({ tool, className = "", fallback }: { tool: string; className?: string; fallback?: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = host.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = W * dpr;
    cv.height = H * dpr;
    const job: Job = { tool, canvas: cv, host: el };
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        queue.push(job);
        pump();
      },
      { rootMargin: "200px" },
    );
    io.observe(el);

    // play the job on the card pointed at (the card is the closest link)
    const card = el.closest("a") ?? el;
    let raf = 0;
    const play = async () => {
      if (reducedMotion() || raf) return;
      const r = await renderer();
      if (!r || !job.done) return;
      const start = performance.now();
      const tick = (now: number) => {
        const t = (now - start) / 1000;
        const p = Math.min(1, t / 2.6);
        paint(r, job, p, t);
        raf = p < 1 ? requestAnimationFrame(tick) : 0;
      };
      raf = requestAnimationFrame(tick);
    };
    card.addEventListener("pointerenter", play);
    card.addEventListener("focus", play);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
      card.removeEventListener("pointerenter", play);
      card.removeEventListener("focus", play);
      const i = queue.indexOf(job);
      if (i >= 0) queue.splice(i, 1);
    };
  }, [tool]);

  return (
    <div ref={host} className={`tile-object ${className}`}>
      {fallback && <div className="tool-object-fallback" aria-hidden>{fallback}</div>}
      <canvas ref={canvas} aria-hidden className="tool-object-canvas" />
    </div>
  );
}
