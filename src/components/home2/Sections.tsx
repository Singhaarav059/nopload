"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// 2. Showcase: one dark field with a row of true-size tool panels that snaps sideways. The centred panel is
// lit and named beside it; the others sit back. Scroll, drag, the arrow buttons or the keys move it.
export function Showcase({ title, items }: { title: string; items: { name: string; line: string; href: string; ui: ReactNode }[] }) {
  const row = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  useEffect(() => {
    const el = row.current!;
    const kids = Array.from(el.children) as HTMLElement[];
    const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) setAt(kids.indexOf(e.target as HTMLElement)); }, { root: el, threshold: 0.6 });
    kids.forEach((k) => io.observe(k));
    return () => io.disconnect();
  }, []);
  const go = (i: number) => { const el = row.current!; const k = el.children[Math.max(0, Math.min(items.length - 1, i))] as HTMLElement; el.scrollTo({ left: k.offsetLeft - (el.clientWidth - k.clientWidth) / 2, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
  const it = items[at];
  return (
    <section className="h2-show" aria-labelledby="h2-show-title">
      <h2 id="h2-show-title" className="sr-only">{title}</h2>
      <div ref={row} className="h2-row" tabIndex={0} aria-label={title} onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); go(at + 1); } if (e.key === "ArrowLeft") { e.preventDefault(); go(at - 1); } }}>
        {items.map((x, i) => <div key={x.href} className="h2-panel" data-on={i === at || undefined} aria-hidden={i !== at || undefined}>{x.ui}</div>)}
      </div>
      <div className="h2-cap" aria-live="polite">
        <p className="h2-cap-name">{it.name}</p>
        <p className="h2-cap-line">{it.line}</p>
        <p className="h2-cap-acts"><a className="btn btn-primary" href={it.href}>Open {it.name}</a>
          <span className="h2-arrows"><button type="button" onClick={() => go(at - 1)} disabled={at === 0} aria-label="Previous tool">←</button><button type="button" onClick={() => go(at + 1)} disabled={at === items.length - 1} aria-label="Next tool">→</button></span></p>
      </div>
    </section>
  );
}

// 3. How it works: the fragment is pinned while three statements pass; it shows the state of the one in view.
export function PinnedHow({ title, steps, states }: { title: string; steps: { say: string; line: string }[]; states: ReactNode[] }) {
  const [at, setAt] = useState(0);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const kids = Array.from(list.current!.children) as HTMLElement[];
    const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) setAt(kids.indexOf(e.target as HTMLElement)); }, { rootMargin: "-45% 0px -45% 0px" });
    kids.forEach((k) => io.observe(k));
    return () => io.disconnect();
  }, []);
  return (
    <section className="h2-how" aria-labelledby="h2-how-title">
      <div className="h2-how-text">
        <h2 id="h2-how-title" className="h2-h2">{title}</h2>
        <ol ref={list} className="h2-steps">
          {steps.map((s, i) => <li key={s.say} data-on={i === at || undefined}><p className="h2-step-say">{s.say}</p><p className="h2-step-line">{s.line}</p></li>)}
        </ol>
      </div>
      <div className="h2-stage" aria-hidden>{states.map((s, i) => <div key={i} className="h2-state" data-on={i === at || undefined}>{s}</div>)}</div>
    </section>
  );
}

// 6. Questions: the list on the left, the selected answer large on the right (hover, focus or click).
// On a phone the answer opens under its question.
export function FaqIndex({ title, items }: { title: string; items: { q: string; a: string }[] }) {
  const [at, setAt] = useState(0);
  return (
    <section className="h2-faq" aria-labelledby="h2-faq-title">
      <div className="h2-faq-list">
        <h2 id="h2-faq-title" className="h2-faq-title">{title}</h2>
        <ul>
          {items.map((x, i) => (
            <li key={x.q}>
              <button type="button" aria-expanded={i === at} aria-controls={`h2-a-${i}`} data-on={i === at || undefined} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onClick={() => setAt(i)}>{x.q}</button>
              <p id={`h2-a-${i}`} className="h2-faq-inline" hidden={i !== at}>{x.a}</p>
            </li>
          ))}
        </ul>
      </div>
      <p className="h2-faq-answer" aria-hidden>{items[at].a}</p>
    </section>
  );
}
