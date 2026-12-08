"use client";

import { useState } from "react";

// Questions: the list on the left, the selected answer large on the right (hover, focus or click).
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
