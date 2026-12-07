"use client";

import { useState } from "react";
import { Search, X } from "lucide-react";
import { Paper, type PaperKind } from "./Paper";

export type DeskItem = { key: string; name: string; desc: string; href: string; kind: PaperKind; pile: string; tilt: number };
export type DeskPile = { id: string; label: string };
type Labels = { filter: string; shown: string; none: string; all: string; tools: string; clear: string };

// A family's page as A's desk (docs/design/tactile/a.html): its tools lie as
// paper objects in piles, each pile with a sticky note; a filter above narrows
// them as you type, and the pile chips show one pile. Everything is in the
// HTML; the filter only hides what doesn't match.
export function DeskFamily({ items, piles, labels, note }: { items: DeskItem[]; piles: DeskPile[]; labels: Labels; note: string }) {
  const [q, setQ] = useState("");
  const [pile, setPile] = useState<string | null>(null);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (x: DeskItem) => (!pile || x.pile === pile) && words.every((w) => `${x.name} ${x.desc} ${x.key.replace(/-/g, " ")}`.toLowerCase().includes(w));
  const shown = items.filter(hit).length;
  const count = (id: string) => items.filter((x) => x.pile === id).length;

  return (
    <div className="tk-desk" style={{ "--note": note } as React.CSSProperties}>
      <div className="tk-desk-bar" role="search">
        <label className="tk-desk-q">
          <Search size={16} strokeWidth={1.9} aria-hidden />
          <span className="sr-only">{labels.filter}</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={labels.filter} autoComplete="off" />
          {q && <button type="button" onClick={() => setQ("")} aria-label={labels.clear}><X size={14} aria-hidden /></button>}
        </label>
        <div className="tk-desk-chips">
          <button type="button" aria-pressed={!pile} onClick={() => setPile(null)}>{labels.all}<small>{items.length}</small></button>
          {piles.map((p) => <button key={p.id} type="button" aria-pressed={pile === p.id} onClick={() => setPile(pile === p.id ? null : p.id)}>{p.label}<small>{count(p.id)}</small></button>)}
        </div>
        <p className="tk-desk-n" aria-live="polite">{labels.shown.replace("{n}", String(shown)).replace("{total}", String(items.length))}</p>
      </div>
      {shown === 0 && <p className="tk-desk-none">{labels.none}</p>}
      {piles.map((p) => {
        const list = items.filter((x) => x.pile === p.id);
        const n = list.filter(hit).length;
        return (
          <section key={p.id} className="tk-pile" hidden={n === 0} aria-labelledby={`pile-${p.id}`}>
            <h2 id={`pile-${p.id}`} className="tk-sticky">{p.label}<small>{n} {labels.tools}</small></h2>
            <ul className="tk-objs">
              {list.map((x) => (
                <li key={x.key} hidden={!hit(x)}>
                  <a href={x.href} className="tk-o" data-zoom>
                    <span className="tk-o-art" style={{ rotate: `${x.tilt}deg` }}><Paper kind={x.kind} seed={x.key} fit={[104, 92]} /></span>
                    <span className="tk-o-name">{x.name}</span>
                    <span className="tk-o-desc">{x.desc}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
