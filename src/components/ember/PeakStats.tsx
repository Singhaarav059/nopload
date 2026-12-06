"use client";

import { useEffect, useRef, useState } from "react";

type Card = { value: number; unit: string; caption: string; pill: string; tone: "ink" | "paper" };
const LINE = "M0 610 C 110 600, 190 575, 245 470 S 305 252, 330 252 S 372 372, 410 440 S 492 522, 540 528";

// Stats as Peak Chart cards (Louis Studios, 21st.dev) in SVG: the grid fades in, the line draws, the dot lands on
// the peak with a pulse ring, and the number counts up. One ink card, one paper card. Final frame for reduced
// motion and before the script runs.
export function PeakStats({ cards }: { cards: Card[] }) {
  const root = useRef<HTMLDivElement>(null);
  const [n, setN] = useState(cards.map((c) => c.value));
  useEffect(() => {
    const el = root.current!;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setN(cards.map(() => 0));
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      el.setAttribute("data-in", "");
      const t0 = performance.now() + 1000;
      const step = (now: number) => {
        const k = Math.max(0, Math.min(1, (now - t0) / 1700)), ease = 1 - Math.pow(1 - k, 3);
        setN(cards.map((c) => Math.round(c.value * ease)));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }, { threshold: 0.25 });
    io.observe(el);
    el.setAttribute("data-armed", "");
    return () => io.disconnect();
  }, [cards]);
  return (
    <div ref={root} className="pk" data-web-only>
      {cards.map((c, i) => (
        <figure key={c.caption} className="pk-card" data-tone={c.tone}>
          <svg viewBox="0 0 540 696" className="pk-svg" aria-hidden preserveAspectRatio="xMidYMid slice">
            <defs>
              <linearGradient id={`pk-l${i}`} x1="0" x2="540" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="var(--pk-line)" stopOpacity="0" /><stop offset=".61" stopColor="var(--pk-line)" /><stop offset="1" stopColor="var(--pk-line)" stopOpacity=".1" /></linearGradient>
              <radialGradient id={`pk-d${i}`}><stop offset="0" stopColor="var(--pk-dot-c)" /><stop offset=".55" stopColor="var(--pk-dot-m)" /><stop offset="1" stopColor="var(--pk-line)" /></radialGradient>
              <radialGradient id={`pk-f${i}`} cx=".6" cy=".38" r=".7"><stop offset="0" stopColor="var(--pk-field)" stopOpacity=".55" /><stop offset="1" stopColor="var(--pk-field)" stopOpacity="0" /></radialGradient>
              <filter id={`pk-b${i}`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="6" /></filter>
            </defs>
            <rect width="540" height="696" fill={`url(#pk-f${i})`} />
            <g className="pk-grid">{Array.from({ length: 13 }).map((_, k) => <path key={`h${k}`} d={`M0 ${200 + k * 40.64}H540`} />)}{Array.from({ length: 14 }).map((_, k) => <path key={`v${k}`} d={`M${k * 40.64} 200V696`} />)}</g>
            <path d={LINE} className="pk-glow" stroke={`url(#pk-l${i})`} filter={`url(#pk-b${i})`} pathLength={1} />
            <path d={LINE} className="pk-line" stroke={`url(#pk-l${i})`} pathLength={1} />
            <circle cx="330" cy="252" r="30" className="pk-ring" />
            <circle cx="330" cy="252" r="30" className="pk-halo" />
            <circle cx="330" cy="252" r="13" fill={`url(#pk-d${i})`} className="pk-dot" />
          </svg>
          <span className="pk-pill">{c.pill}</span>
          <figcaption className="pk-text"><span className="pk-num tabular">{n[i].toLocaleString("en")}<small>{c.unit}</small></span><span className="pk-cap">{c.caption}</span></figcaption>
        </figure>
      ))}
    </div>
  );
}
