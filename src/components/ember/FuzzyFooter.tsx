"use client";

import { useEffect, useRef, useState } from "react";

// The home footer's giant wordmark with six fuzzy paper-and-ember critters piled on it (after kedhareswer's
// Fuzzy Critter Footer, 21st.dev), without three.js: each critter is an SVG blob with a fur edge (turbulence +
// displacement), a wind sway and a blink. Drag them; they fall back with gravity 2600 px/s² and bounce .32.
// Built only near the viewport, paused off screen, three on phones, static with reduced motion.
const CRITTERS = [
  { root: "#F26B2E", tip: "#FFB27A", size: 1.08, shape: "cloud", eyes: "dash" },
  { root: "#E8A39A", tip: "#F7D6D0", size: 0.86, shape: "flower", eyes: "short" },
  { root: "#7C93C9", tip: "#C9D5F0", size: 1.22, shape: "cube", eyes: "pill" },
  { root: "#FFB27A", tip: "#FFE2C8", size: 1.05, shape: "triangle", eyes: "short" },
  { root: "#E8E1D4", tip: "#F5F0E8", size: 0.96, shape: "bean", eyes: "big" },
  { root: "#2D2923", tip: "#7C7367", size: 0.95, shape: "puff", eyes: "pill" },
];
const SHAPES: Record<string, string> = {
  cloud: "M30 78c-14 0-22-10-20-22 2-11 12-16 20-14 2-14 14-22 28-20 12 2 20 11 21 22 10-1 19 7 19 17 0 11-9 17-19 17z",
  flower: "M60 14c9 0 13 9 12 16 7-5 18-3 21 6 3 9-3 15-10 17 7 3 11 12 7 20-4 9-14 9-20 5 0 8-6 16-15 15-10-1-13-10-11-17-7 4-17 3-20-6-3-9 4-16 11-17-7-3-10-13-5-20 5-7 15-6 19-1 0-8 4-18 11-18z",
  cube: "M22 30c0-6 4-10 10-10h56c6 0 10 4 10 10v52c0 6-4 10-10 10H32c-6 0-10-4-10-10z",
  triangle: "M60 14c4 0 7 2 9 6l34 62c4 7-1 14-9 14H26c-8 0-13-7-9-14l34-62c2-4 5-6 9-6z",
  bean: "M24 60c0-24 16-40 38-40 20 0 34 14 34 32 0 26-20 44-42 44-18 0-30-14-30-36z",
  puff: "M60 18c24 0 40 16 40 38s-16 40-40 40-40-18-40-40 16-38 40-38z",
};
const EYES: Record<string, React.ReactNode> = {
  dash: <><path d="M46 52h8M66 52h8" /></>,
  short: <><path d="M50 49v6M70 49v6" /></>,
  pill: <><rect x="47" y="46" width="6" height="11" rx="3" /><rect x="67" y="46" width="6" height="11" rx="3" /></>,
  big: <><circle cx="50" cy="52" r="5" /><circle cx="70" cy="52" r="5" /></>,
};

type Body = { x: number; y: number; vy: number; s: number; drag: boolean };
// one critter unit: about a third of the wordmark's height
const unit = (w: number) => Math.max(56, Math.min(200, w * 0.13));

export function FuzzyFooter({ word = "AllKit", again = "Drop them again" }: { word?: string; again?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  const bodies = useRef<Body[]>([]);
  const els = useRef<(HTMLDivElement | null)[]>([]);
  const raf = useRef(0);
  const vis = useRef(false);
  const [count] = useState(() => (typeof window !== "undefined" && innerWidth < 640 ? 3 : 6));

  const floor = () => { const r = root.current!.querySelector(".fz-word")!.getBoundingClientRect(), b = root.current!.getBoundingClientRect(); return r.bottom - b.top - r.height * 0.16; };
  const drop = () => {
    const w = root.current!.clientWidth;
    bodies.current = CRITTERS.slice(0, count).map((c, i) => ({ x: (w * (i + 0.6)) / (count + 0.2), y: -120 - i * 70, vy: 0, s: c.size, drag: false }));
    loop();
  };
  const loop = () => {
    cancelAnimationFrame(raf.current);
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(1 / 30, (now - last) / 1000); last = now;
      const f = floor(); let moving = false;
      bodies.current.forEach((b, i) => {
        const h = unit(root.current!.clientWidth) * b.s;
        if (!b.drag) {
          b.vy += 2600 * dt; b.y += b.vy * dt;
          if (b.y > f - h) { b.y = f - h; b.vy = Math.abs(b.vy) < 60 ? 0 : -b.vy * 0.32; }
          if (b.vy !== 0 || b.y < f - h) moving = true;
        }
        const el = els.current[i]; if (el) el.style.transform = `translate(${(b.x - h / 2).toFixed(1)}px, ${b.y.toFixed(1)}px)`;
      });
      if ((moving || bodies.current.some((b) => b.drag)) && vis.current && !document.hidden) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };

  useEffect(() => {
    const el = root.current!;
    el.style.setProperty("--fz-u", `${unit(el.clientWidth)}px`);
    const io = new IntersectionObserver(([e]) => { vis.current = e.isIntersecting; if (e.isIntersecting) setOn(true); }, { rootMargin: "600px 0px" });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf.current); };
  }, []);
  useEffect(() => {
    if (!on) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const w = root.current!.clientWidth, f = floor();
    bodies.current = CRITTERS.slice(0, count).map((c, i) => ({ x: (w * (i + 0.6)) / (count + 0.2), y: still ? f - unit(w) * c.size : -120 - i * 70, vy: 0, s: c.size, drag: false }));
    if (still) bodies.current.forEach((b, i) => { const e = els.current[i]; if (e) e.style.transform = `translate(${b.x - (unit(w) * b.s) / 2}px, ${b.y}px)`; });
    else loop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, count]);

  const grab = (i: number) => (e: React.PointerEvent) => {
    const b = bodies.current[i]; if (!b) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const box = root.current!.getBoundingClientRect(), h = unit(box.width) * b.s;
    b.drag = true; b.vy = 0; loop();
    const move = (ev: PointerEvent) => { b.x = ev.clientX - box.left; b.y = ev.clientY - box.top - h / 2; };
    const up = () => { b.drag = false; removeEventListener("pointermove", move); removeEventListener("pointerup", up); loop(); };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  };

  return (
    <div ref={root} className="fz" data-web-only aria-hidden>
      <svg width="0" height="0" style={{ position: "absolute" }}>
        <filter id="fz-fur" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="3" /><feDisplacementMap in="SourceGraphic" scale="6" /></filter>
      </svg>
      <p className="fz-word">{word}</p>
      {on && CRITTERS.slice(0, count).map((c, i) => (
        <div key={i} ref={(el) => { els.current[i] = el; }} className="fz-critter" style={{ width: `calc(var(--fz-u) * ${c.size})`, height: `calc(var(--fz-u) * ${c.size})`, animationDelay: `${-i * 0.7}s` }} onPointerDown={grab(i)}>
          <svg viewBox="0 0 120 110" width="100%" height="100%">
            <defs><radialGradient id={`fz-g${i}`} cx=".45" cy=".4" r=".65"><stop offset="0" stopColor={c.tip} /><stop offset="1" stopColor={c.root} /></radialGradient></defs>
            <ellipse cx="60" cy="102" rx="34" ry="5" className="fz-shadow" />
            <g className="fz-body"><path d={SHAPES[c.shape]} fill={`url(#fz-g${i})`} filter="url(#fz-fur)" /></g>
            <g className="fz-eyes" style={{ animationDelay: `${i * 0.9}s` }} fill={c.shape === "puff" ? "#F5F0E8" : "#14120F"} stroke={c.shape === "puff" ? "#F5F0E8" : "#14120F"} strokeWidth="3" strokeLinecap="round">{EYES[c.eyes]}</g>
          </svg>
        </div>
      ))}
      {on && <button type="button" className="fz-again" onClick={drop} tabIndex={-1}>{again}</button>}
    </div>
  );
}
