"use client";

import { useRef, useState } from "react";
import { FamilyIcon } from "@/components/ember/FamilyIcon";

type Fam = { id: string; name: string; n: number; href: string };
const COLOURS = ["butter", "ink", "sky", "rose", "paper", "peach"];
const STEP = 21;

// The twelve families as posters on a concave arc (after Velto's header). The arc is turned by the reader,
// never by scrolling: the arrows, the arrow keys, a swipe, or a name in the index row below brings any family
// to the front, and focusing a poster (Tab) turns it forward too. Every poster is a real link.
export function PosterArc({ families, title, toolsWord, eyebrow, lede, prev, next }: { families: Fam[]; title: string; toolsWord: string; eyebrow: string; lede: string; prev: string; next: string }) {
  const n = families.length;
  const [at, setAt] = useState(Math.floor((n - 1) / 2));
  const sx = useRef<number | null>(null);
  const go = (i: number) => setAt(Math.max(0, Math.min(n - 1, i)));
  return (
    <section className="arc-sec sec" aria-labelledby="arc-title">
      <header className="sec-head">
        <p className="sec-no mono">{eyebrow}</p>
        <h2 id="arc-title" className="arc-title">{title}</h2>
        <p className="sec-lede">{lede}</p>
      </header>
      <div className="arc-stage" style={{ "--turn": `${-(at - (n - 1) / 2) * STEP}deg` } as React.CSSProperties}
        onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); go(at + 1); } if (e.key === "ArrowLeft") { e.preventDefault(); go(at - 1); } }}
        onPointerDown={(e) => { sx.current = e.clientX; }}
        onPointerUp={(e) => { if (sx.current === null) return; const d = e.clientX - sx.current; sx.current = null; if (Math.abs(d) > 40) go(at + (d < 0 ? 1 : -1)); }}>
        <ul className="arc-ring">
          {families.map((f, i) => (
            <li key={f.id} className="arc-card" data-c={COLOURS[i % COLOURS.length]} data-front={i === at || undefined}
              style={{ "--a": `${(i - (n - 1) / 2) * STEP}deg`, "--off": Math.abs(i - at) } as React.CSSProperties}>
              <a href={f.href} onFocus={() => go(i)} draggable={false}>
                <span className="arc-n mono">{String(i + 1).padStart(2, "0")}</span>
                <FamilyIcon id={f.id} size={0} className="arc-icon" />
                <span className="arc-name">{f.name}</span>
                <span className="arc-count mono">{f.n} {toolsWord}</span>
              </a>
            </li>
          ))}
        </ul>
        <button type="button" className="arc-btn arc-prev" onClick={() => go(at - 1)} disabled={at === 0} aria-label={prev}>←</button>
        <button type="button" className="arc-btn arc-next" onClick={() => go(at + 1)} disabled={at === n - 1} aria-label={next}>→</button>
      </div>
      <ol className="arc-index" aria-label={title}>
        {families.map((f, i) => (
          <li key={f.id}><button type="button" aria-current={i === at || undefined} onClick={() => go(i)}><span className="mono">{String(i + 1).padStart(2, "0")}</span> {f.name}</button></li>
        ))}
      </ol>
    </section>
  );
}
