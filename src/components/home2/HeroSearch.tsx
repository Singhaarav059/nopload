"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { rankCatalog, type Searchable } from "@/lib/kit/search";
import { loadKitCatalog } from "@/lib/kit/catalog-client";

type Hit = Searchable & { href: string };
type Load = "idle" | "loading" | "ready" | "failed";
type Props = {
  placeholder: string; pdf: Hit[]; kitIndex: string; kitAt: string; locale: string;
  label: string; chooseLabel: string; loading: string; empty: string; error: string; retry: string;
};
export function HeroSearch({ placeholder, pdf, kitIndex, kitAt, locale, label, chooseLabel, loading, empty, error, retry }: Props) {
  const [q, setQ] = useState("");
  const [kit, setKit] = useState<Searchable[]>([]);
  const [state, setState] = useState<Load>("idle");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const inFlight = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const load = () => {
    if (inFlight.current || state === "ready") return;
    inFlight.current = true;
    setState("loading");
    void loadKitCatalog(kitIndex).then((list) => {
      setKit(list);
      setState("ready");
    }).catch(() => setState("failed")).finally(() => { inFlight.current = false; });
  };
  const hits = useMemo(() => rankCatalog(q, [...pdf, ...kit.map((h) => ({ ...h, href: `/${kitAt}/${h.slug}` }))], locale), [q, pdf, kit, kitAt, locale]);
  const at = Math.max(0, hits.findIndex((h) => h.href === active));
  const shown = open && !!q.trim();
  const listOpen = shown && hits.length > 0;
  const status = state === "loading" || state === "idle" ? loading : state === "failed" ? error : !hits.length ? empty : "";

  useEffect(() => {
    if (!shown) return;
    const outside = (e: PointerEvent) => { if (e.target instanceof Node && !form.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [shown]);
  useEffect(() => {
    if (listOpen && active) document.getElementById(`hs-o-${at}`)?.scrollIntoView({ block: "nearest" });
  }, [at, active, listOpen]);

  return (
    <form ref={form} className="hs" role="search"
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false); }}
      onSubmit={(e) => { e.preventDefault(); if (!composing.current && listOpen && hits[at]) window.location.assign(hits[at].href); }}>
      <label className="sr-only" htmlFor="hs-q">{label}</label>
      <svg viewBox="0 0 24 24" className="hs-icon" aria-hidden><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
      <input ref={input} id="hs-q" type="search" autoComplete="off" enterKeyHint="go" placeholder={placeholder} value={q}
        role="combobox" aria-autocomplete="list" aria-expanded={listOpen} aria-controls={listOpen ? "hs-list" : undefined}
        aria-activedescendant={listOpen ? `hs-o-${at}` : undefined}
        onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
        onFocus={() => { setOpen(true); if (state === "idle") load(); }}
        onChange={(e) => { setQ(e.target.value); setActive(null); setOpen(true); if (state === "idle") load(); }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape" && shown) { e.preventDefault(); setOpen(false); return; }
          if ((e.key === "ArrowDown" || e.key === "ArrowUp") && hits.length) {
            e.preventDefault();
            const next = !listOpen ? (e.key === "ArrowDown" ? 0 : hits.length - 1) : (at + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length;
            setActive(hits[next].href);
            setOpen(true);
          }
        }} />
      <button type="button" className="btn btn-primary hs-choose" onClick={() => {
        setOpen(false);
        document.getElementById("desk-file")?.click();
      }}>{chooseLabel}</button>
      {shown && (
        <div className="hs-list">
          {listOpen && <ul id="hs-list" role="listbox" aria-label={label}>
            {hits.map((h, i) => (
              <li key={h.href} role="presentation">
                <a id={`hs-o-${i}`} href={h.href} role="option" tabIndex={-1} aria-selected={i === at}
                  onPointerDown={(e) => { if (e.pointerType === "mouse" && e.button === 0) e.preventDefault(); }}
                  onPointerMove={(e) => { if (e.pointerType === "mouse") setActive(h.href); }}>
                  <b>{h.name}</b>{h.desc && <span>{h.desc}</span>}
                </a>
              </li>
            ))}
          </ul>}
          {status && <div className="hs-status">
            <p role="status">{status}</p>
            {state === "failed" && <button type="button" className="btn btn-quiet btn-sm" onClick={() => { input.current?.focus(); load(); }}>{retry}</button>}
          </div>}
        </div>
      )}
    </form>
  );
}
