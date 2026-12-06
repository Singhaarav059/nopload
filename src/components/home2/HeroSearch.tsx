"use client";

import { useMemo, useRef, useState } from "react";

type Hit = { name: string; desc?: string; href: string };

// The home's one big search (concept A): type what you want to do and the matching tools appear under the
// field; Enter or a click opens one. The main PDF tools come with the page; the rest of the kit is the static
// search index, fetched the first time the field is used. A real combobox: arrows move, Escape closes.
export function HeroSearch({ placeholder, pdf, kitIndex, label, chooseLabel }: { placeholder: string; pdf: Hit[]; kitIndex: string; label: string; chooseLabel: string }) {
  const [q, setQ] = useState("");
  const [kit, setKit] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const loaded = useRef(false);
  const load = () => {
    if (loaded.current) return;
    loaded.current = true;
    fetch(kitIndex).then((r) => (r.ok ? r.json() : [])).then((x: { slug: string; name: string; desc?: string }[]) => setKit(x.map((t) => ({ name: t.name, desc: t.desc, href: `/en/${t.slug}` })))).catch(() => {});
  };
  const hits = useMemo(() => {
    const n = q.trim().toLowerCase();
    if (!n) return [];
    const words = n.split(/\s+/);
    const score = (h: Hit) => { const a = h.name.toLowerCase(), b = (h.desc ?? "").toLowerCase(); if (!words.every((w) => a.includes(w) || b.includes(w))) return -1; return (a.startsWith(n) ? 3 : 0) + (words.every((w) => a.includes(w)) ? 2 : 0); };
    return [...pdf, ...kit].map((h) => [score(h), h] as const).filter(([s]) => s >= 0).sort((x, y) => y[0] - x[0]).slice(0, 7).map(([, h]) => h);
  }, [q, pdf, kit]);
  const go = (h?: Hit) => { if (h) window.location.assign(h.href); };
  return (
    <form className="hs" role="search" onSubmit={(e) => { e.preventDefault(); go(hits[at]); }}>
      <label className="sr-only" htmlFor="hs-q">{label}</label>
      <svg viewBox="0 0 24 24" className="hs-icon" aria-hidden><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
      <input id="hs-q" type="search" autoComplete="off" enterKeyHint="go" placeholder={placeholder} value={q}
        role="combobox" aria-expanded={open && hits.length > 0} aria-controls="hs-list" aria-activedescendant={open && hits[at] ? `hs-o-${at}` : undefined}
        onFocus={() => { load(); setOpen(true); }} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setQ(e.target.value); setAt(0); setOpen(true); load(); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setAt((a) => Math.min(hits.length - 1, a + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); }
          if (e.key === "Escape") setOpen(false);
        }} />
      <label htmlFor="desk-file" className="btn btn-primary hs-choose">{chooseLabel}</label>
      {open && hits.length > 0 && (
        <ul id="hs-list" role="listbox" className="hs-list">
          {hits.map((h, i) => (
            <li key={h.href} id={`hs-o-${i}`} role="option" aria-selected={i === at} onMouseDown={(e) => { e.preventDefault(); go(h); }} onMouseEnter={() => setAt(i)}>
              <b>{h.name}</b>{h.desc && <span>{h.desc}</span>}
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
