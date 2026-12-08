"use client";

import { useState } from "react";
import { Search, X } from "lucide-react";
import { Glyph } from "@/components/Glyph";
import type { GlyphOf } from "@/lib/iconfor";
import { fillAttrs, fillCols } from "@/lib/fill";

export type DeskItem = { key: string; name: string; desc: string; href: string; icon: GlyphOf; pile: string };
export type DeskPile = { id: string; label: string };
type Labels = { filter: string; shown: string; none: string; all: string; tools: string; clear: string };

// A family's page as A's desk (docs/design/tactile/a.html): its tools lie as
// paper cards in piles, each pile under its label; a filter above narrows
// them as you type, and the pile chips show one pile. Everything is in the
// HTML; the filter only hides what doesn't match.
export function DeskFamily({ items, piles, labels }: { items: DeskItem[]; piles: DeskPile[]; labels: Labels }) {
  const [q, setQ] = useState("");
  const [pile, setPile] = useState<string | null>(null);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (x: DeskItem) => (!pile || x.pile === pile) && words.every((w) => `${x.name} ${x.desc} ${x.key.replace(/-/g, " ")}`.toLowerCase().includes(w));
  const shown = items.filter(hit).length;
  const count = (id: string) => items.filter((x) => x.pile === id).length;

  return (
    <div className="tk-desk">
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
      {/* Piles share rows: one with fewer tools than a row holds spans only its own columns,
          so a short pile sits beside the next one instead of leaving the rest of its row empty. */}
      <div className="tk-piles">
      {piles.map((p) => {
        const list = items.filter((x) => x.pile === p.id);
        const shownList = list.filter(hit);
        const n = shownList.length;
        return (
          <section key={p.id} className="tk-pile" hidden={n === 0} data-n={Math.min(n, 6)} aria-labelledby={`pile-${p.id}`}>
            <h2 id={`pile-${p.id}`} className="tk-sticky">{p.label}<small>{n} {labels.tools}</small></h2>
            {/* every tool shows; a card alone on the last row makes the first span two instead (lib/fill.ts) */}
            <ul className="tk-objs fill" {...fillCols(n)}>
              {list.map((x) => (
                <li key={x.key} hidden={!hit(x)} className="m-unfold" {...fillAttrs(shownList.indexOf(x), n, undefined, true)}>
                  <a href={x.href} className="tk-o" data-zoom>
                    <span className="tk-o-art"><Glyph of={x.icon} size={44} /></span>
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
    </div>
  );
}
