"use client";

import { useEffect, useRef } from "react";

// Three soft lights drifting behind the home hero (bench.css .ember-blobs). Transform-only CSS loops; this only
// pauses them while the hero is off screen. Phones get two, reduced motion and Save-Data get none (CSS).
export function EmberBlobs() {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = el.current;
    if (!node || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(([e]) => node.toggleAttribute("data-paused", !e.isIntersecting));
    io.observe(node);
    const move = (ev: PointerEvent) => {
      const r = node.getBoundingClientRect();
      node.style.setProperty("--px", ((ev.clientX - r.left) / r.width - 0.5).toFixed(3));
      node.style.setProperty("--py", ((ev.clientY - r.top) / r.height - 0.5).toFixed(3));
    };
    const fine = matchMedia("(pointer: fine) and (prefers-reduced-motion: no-preference)").matches;
    let raf = 0;
    const onMove = (ev: PointerEvent) => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => move(ev)); };
    if (fine) addEventListener("pointermove", onMove, { passive: true });
    return () => { io.disconnect(); removeEventListener("pointermove", onMove); cancelAnimationFrame(raf); };
  }, []);
  return <div ref={el} className="ember-blobs" aria-hidden><i /><i /><i /><b /></div>;
}
