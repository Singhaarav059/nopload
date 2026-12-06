"use client";

import { useEffect, useRef, useState } from "react";
import { FamilyIcon } from "./FamilyIcon";

export type WarpCard = { href: string; name: string; num: string; unit: string; foot: string; mesh: "satin" | "ember" | "apricot" | "ink"; fam: string };

// Featured tools as a lens strip (after Louis Studios' Warp Carousel, 21st.dev), built in CSS 3D instead of
// WebGL: flat centre, bent and chromatically split edges, a soft glow band above and below in the facing
// card's colour, an eased advance every 3.7 s. Pauses on hover, off screen, in a hidden tab and for reduced
// motion (then it is a plain scroll-snap row). Arrow keys, the buttons and swipes turn it.
export function WarpStrip({ cards, label, prev, next }: { cards: WarpCard[]; label: string; prev: string; next: string }) {
  const [at, setAt] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const hold = useRef({ hover: false, off: true });
  const n = cards.length;
  useEffect(() => {
    const el = root.current!;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { el.setAttribute("data-still", ""); return; }
    const io = new IntersectionObserver(([e]) => { hold.current.off = !e.isIntersecting; }, { threshold: 0.25 });
    io.observe(el);
    const t = setInterval(() => { if (!hold.current.hover && !hold.current.off && !document.hidden) setAt((a) => (a + 1) % n); }, 3700);
    return () => { io.disconnect(); clearInterval(t); };
  }, [n]);
  const go = (d: number) => setAt((a) => (a + d + n) % n);
  const sx = useRef(0);
  return (
    <section className="warp-sec" aria-label={label} data-web-only>
      <div ref={root} className="warp" data-accent={cards[at].mesh} tabIndex={0} aria-roledescription="carousel"
        onKeyDown={(e) => { if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); }}
        onPointerEnter={() => (hold.current.hover = true)} onPointerLeave={() => (hold.current.hover = false)}
        onPointerDown={(e) => { sx.current = e.clientX; }} onPointerUp={(e) => { const d = e.clientX - sx.current; if (Math.abs(d) > 40) go(d < 0 ? 1 : -1); }}>
        <span className="warp-glow warp-glow-t" aria-hidden /><span className="warp-glow warp-glow-b" aria-hidden />
        <ul className="warp-track">
          {cards.map((c, i) => {
            let d = (i - at + n) % n; if (d > n / 2) d -= n;
            return (
              <li key={c.href} className="warp-card" data-d={d} data-mesh={c.mesh} aria-hidden={d !== 0 || undefined}>
                <a href={c.href} tabIndex={d === 0 ? 0 : -1}>
                  <span className="warp-band" style={{ backgroundImage: `url(/world/folder-${c.mesh}.webp)` }}><FamilyIcon id={c.fam} size={28} className="warp-icon" /></span>
                  <span className="warp-name">{c.name}</span>
                  <span className="warp-num tabular">{c.num}<small>{c.unit}</small></span>
                  <span className="warp-foot">{c.foot}</span>
                </a>
              </li>
            );
          })}
        </ul>
        <div className="warp-ctl">
          <button type="button" className="warp-btn" onClick={() => go(-1)} aria-label={prev}>←</button>
          <span className="warp-dots" aria-hidden>{cards.map((c, i) => <i key={c.href} data-on={i === at || undefined} />)}</span>
          <button type="button" className="warp-btn" onClick={() => go(1)} aria-label={next}>→</button>
        </div>
      </div>
    </section>
  );
}
