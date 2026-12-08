"use client";

import { useState } from "react";

// Questions as a card file (Mechanisms, 12-08): the questions stand in a card box on the left, each
// a card whose top edge you can read; pointing at, focusing or clicking one lifts it, and its answer
// card on the right flips over to show it (src/app/mech.css, .mc-faq). On a phone the answer opens
// under its question instead.
export function FaqIndex({ title, items }: { title: string; items: { q: string; a: string }[] }) {
  const [sel, setSel] = useState({ at: 0, turn: 0 });
  const pick = (i: number) => setSel((s) => (s.at === i ? s : { at: i, turn: s.turn + 1 }));
  const at = sel.at;
  return (
    <section className="h2-faq mc-faq" aria-labelledby="h2-faq-title">
      <div className="h2-faq-list mc-faq-box">
        <h2 id="h2-faq-title" className="h2-faq-title">{title}</h2>
        <ul>
          {items.map((x, i) => (
            <li key={x.q} style={{ "--i": i } as React.CSSProperties}>
              <button type="button" aria-expanded={i === at} aria-controls={`h2-a-${i}`} data-on={i === at || undefined} onMouseEnter={() => pick(i)} onFocus={() => pick(i)} onClick={() => pick(i)}>
                <span className="mc-faq-n" aria-hidden>{String(i + 1).padStart(2, "0")}</span>{x.q}
              </button>
              <p id={`h2-a-${i}`} className="h2-faq-inline" hidden={i !== at}>{x.a}</p>
            </li>
          ))}
        </ul>
      </div>
      <div className="mc-faq-stage" aria-hidden>
        <div className="mc-faq-card" key={sel.turn} data-turn={sel.turn > 0 || undefined}>
          <p className="mc-faq-q"><span>{String(at + 1).padStart(2, "0")}</span>{items[at].q}</p>
          <p className="h2-faq-answer">{items[at].a}</p>
        </div>
      </div>
    </section>
  );
}
