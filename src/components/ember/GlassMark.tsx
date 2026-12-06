"use client";

import { useEffect, useRef } from "react";

// The AllKit mark in a liquid-glass tile (after shepovalovdenis' Liquid Glass Logo Reveal, 21st.dev), CSS only:
// a frosted plate with a refracted rim, the mark with an ember/dusk chromatic fringe, and a droplet landing
// once per session (scale .2 to 1.04 to 1 over .9 s, one ring). Phones and reduced motion get the still tile.
export function GlassMark({ size = 76, once = "allkit-reveal" }: { size?: number; once?: string }) {
  const el = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = el.current!;
    try {
      if (innerWidth <= 720 || matchMedia("(prefers-reduced-motion: reduce)").matches || sessionStorage.getItem(once)) return;
      sessionStorage.setItem(once, "1");
    } catch { return; }
    node.setAttribute("data-play", "");
  }, [once]);
  const mark = (cls: string) => (
    <svg viewBox="0 0 32 32" className={cls} aria-hidden>
      <path d="M13 9.75h7.5l3.75 3.75v8.25" fill="none" stroke="currentColor" strokeOpacity=".45" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M10 12.5h8.25l4.25 4.25v6.75a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2z" fill="currentColor" />
      <path d="M18.25 12.5v2.75a1.5 1.5 0 0 0 1.5 1.5h2.75z" className="lg-fold" />
    </svg>
  );
  return (
    <span ref={el} className="lg" style={{ width: size, height: size }} aria-hidden>
      <span className="lg-ring" />
      <span className="lg-tile">
        {mark("lg-fr lg-fr-e")}{mark("lg-fr lg-fr-d")}{mark("lg-mark")}
      </span>
    </span>
  );
}
