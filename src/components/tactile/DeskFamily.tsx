"use client";

import { useRef, useState } from "react";
import { LayoutGrid, List, Search, Star, X } from "lucide-react";
import { Glyph } from "@/components/Glyph";
import type { GlyphOf } from "@/lib/iconfor";
import { fillAttrs, fillCols } from "@/lib/fill";
import { textMatcher } from "@/lib/kit/search";
import { FAVORITES, RECENT, toggleFavorite, useToolHistory } from "@/lib/kit/tool-history";

export type DeskItem = { key: string; name: string; desc: string; href: string; icon: GlyphOf; pile: string; keywords?: string };
export type DeskPile = { id: string; label: string };
type Labels = { filter: string; shown: string; none: string; all: string; tools: string; clear: string; pinned: string; recent: string; pin: string; unpin: string; view: string; grid: string; list: string };

function Shelf({ title, items }: { title: string; items: DeskItem[] }) {
  if (!items.length) return null;
  return (
    <section className="min-w-0">
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      <ul className="flex flex-wrap gap-2">
        {items.map((item) => <li className="min-w-0 max-w-full" key={item.key}><a className="btn btn-sm min-h-11 max-w-full text-start" href={item.href}><span className="truncate">{item.name}</span></a></li>)}
      </ul>
    </section>
  );
}

// A family's page as A's desk (docs/design/tactile/a.html): its tools lie as
// paper cards in piles, each pile under its label; a filter above narrows
// them as you type, and the pile chips show one pile. Everything is in the
// HTML; the filter only hides what doesn't match.
export function DeskFamily({ items, piles, labels }: { items: DeskItem[]; piles: DeskPile[]; labels: Labels }) {
  const [q, setQ] = useState("");
  const [pile, setPile] = useState<string | null>(null);
  const [compact, setCompact] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const pins = useToolHistory(FAVORITES);
  const recent = useToolHistory(RECENT);
  const byKey = new Map(items.map((item) => [item.key, item]));
  const visibleItems = (keys: string[]) => keys.flatMap((key) => { const item = byKey.get(key); return item ? [item] : []; });
  const pinned = visibleItems(pins), latest = visibleItems(recent.filter((key) => !pins.includes(key))).slice(0, 8);
  const matches = textMatcher(q.replace(/-/g, " "));
  const groups = new Map(piles.map(({ id }) => [id, { all: [] as DeskItem[], results: [] as DeskItem[] }]));
  for (const item of items) {
    const group = groups.get(item.pile);
    if (!group) continue;
    group.all.push(item);
    if (matches(`${item.name} ${item.desc} ${item.key.replace(/-/g, " ")} ${item.keywords ?? ""}`)) group.results.push(item);
  }
  const shown = [...groups].reduce((n, [id, group]) => n + (!pile || pile === id ? group.results.length : 0), 0);
  const clearSearch = () => { setQ(""); input.current?.focus(); };


  return (
    <div className="tk-desk" data-compact={compact ? "" : undefined}>
      <div className="tk-desk-bar" role="search">
        <div className="tk-desk-q">
          <Search size={16} strokeWidth={1.9} aria-hidden />
          <input ref={input} type="search" aria-label={labels.filter} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape" && q) { e.preventDefault(); clearSearch(); } }} placeholder={labels.filter} autoComplete="off" />
          {q && <button type="button" onClick={clearSearch} aria-label={labels.clear}><X size={14} aria-hidden /></button>}
        </div>
        <div className="tk-desk-view" role="group" aria-label={labels.view}>
          <button type="button" aria-pressed={!compact} onClick={() => setCompact(false)} title={labels.grid} aria-label={labels.grid}><LayoutGrid size={17} aria-hidden /></button>
          <button type="button" aria-pressed={compact} onClick={() => setCompact(true)} title={labels.list} aria-label={labels.list}><List size={19} aria-hidden /></button>
        </div>
        <div className="tk-desk-chips">
          <button type="button" aria-pressed={!pile} onClick={() => setPile(null)}>{labels.all}<small>{[...groups.values()].reduce((n, group) => n + group.results.length, 0)}</small></button>
          {piles.map((p) => <button key={p.id} type="button" aria-pressed={pile === p.id} onClick={() => setPile(pile === p.id ? null : p.id)}>{p.label}<small>{groups.get(p.id)?.results.length ?? 0}</small></button>)}
        </div>
        <p className="tk-desk-n" aria-live="polite">{labels.shown.replace("{n}", String(shown)).replace("{total}", String(items.length))}</p>
      </div>
      {!q.trim() && !pile && (pinned.length > 0 || latest.length > 0) && (
        <div className="mt-5 grid gap-4 rounded-xl border border-line bg-surface p-3 sm:grid-cols-2" data-tool-shelves>
          <Shelf title={labels.pinned} items={pinned} />
          <Shelf title={labels.recent} items={latest} />
        </div>
      )}
      {shown === 0 && <div className="tk-desk-none">
        <p>{labels.none}</p>
        {pile && <button className="btn btn-secondary mt-3 min-h-11" type="button" onClick={() => { setPile(null); input.current?.focus(); }}>{labels.all}</button>}
      </div>}
      {/* Piles share rows: one with fewer tools than a row holds spans only its own columns,
          so a short pile sits beside the next one instead of leaving the rest of its row empty. */}
      <div className="tk-piles">
      {piles.map((p) => {
        const group = groups.get(p.id)!;
        const shownList = pile && pile !== p.id ? [] : group.results;
        const indices = new Map(shownList.map((item, i) => [item.key, i]));
        const n = shownList.length;
        return (
          <section key={p.id} className="tk-pile" hidden={n === 0} data-n={Math.min(n, 6)} aria-labelledby={`pile-${p.id}`}>
            <h2 id={`pile-${p.id}`} className="tk-sticky">{p.label}<small>{n} {labels.tools}</small></h2>
            {/* every tool shows; a card alone on the last row makes the first span two instead (lib/fill.ts) */}
            <ul className={compact ? "tk-objs" : "tk-objs fill"} {...(compact ? {} : fillCols(n))}>
              {group.all.map((x) => {
                const index = indices.get(x.key);
                const pinned = pins.includes(x.key);
                return <li key={x.key} hidden={index === undefined} className={compact ? "relative" : "m-unfold relative"} {...(compact || index === undefined ? {} : fillAttrs(index, n, undefined, true))}>
                  <a href={x.href} className="tk-o tk-o-pinnable" data-zoom data-kit={x.key}>
                    <span className="tk-o-art"><Glyph of={x.icon} size={compact ? 25 : 44} /></span>
                    <span className="tk-o-name">{x.name}</span>
                    <span className="tk-o-desc">{x.desc}</span>
                  </a>
                  <button type="button" className="icon-btn absolute end-1 top-1 h-11 w-11 text-muted aria-pressed:text-amber-600" aria-pressed={pinned} aria-label={(pinned ? labels.unpin : labels.pin).replace("{name}", x.name)} onClick={() => toggleFavorite(x.key)}>
                    <Star size={16} fill={pinned ? "currentColor" : "none"} aria-hidden />
                  </button>
                </li>;
              })}
            </ul>
          </section>
        );
      })}
      </div>
    </div>
  );
}
