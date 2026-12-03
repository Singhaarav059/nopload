"use client";

// Around a tool's settings: undo and redo, named presets kept on this device,
// and keyboard shortcuts (with a list of them on "?").
import { useEffect, useRef, useState } from "react";
import { Bookmark, Keyboard, Redo2, Trash2, Undo2 } from "lucide-react";
import type { Vals } from "@/lib/kit/types";

// Undo/redo over the settings. Every change counts, except the ones undo and redo make.
export function useHistory(o: Vals, setO: (v: Vals) => void) {
  const past = useRef<Vals[]>([]), future = useRef<Vals[]>([]), prev = useRef(o), quiet = useRef(false);
  const [can, setCan] = useState({ undo: false, redo: false });
  const sync = () => setCan({ undo: past.current.length > 0, redo: future.current.length > 0 });
  useEffect(() => {
    if (prev.current === o) return;
    if (quiet.current) quiet.current = false;
    else { past.current.push(prev.current); if (past.current.length > 100) past.current.shift(); future.current = []; }
    prev.current = o;
    queueMicrotask(sync);
  }, [o]);
  const undo = () => { const v = past.current.pop(); if (!v) return; future.current.push(prev.current); quiet.current = true; setO(v); };
  const redo = () => { const v = future.current.pop(); if (!v) return; past.current.push(prev.current); quiet.current = true; setO(v); };
  return { undo, redo, canUndo: can.undo, canRedo: can.redo };
}

type Preset = { name: string; o: Vals };
const KEY = (slug: string) => `nopload:presets:${slug}`;
function load(slug: string): Preset[] {
  try { const v = JSON.parse(localStorage.getItem(KEY(slug)) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}
function store(slug: string, list: Preset[]) {
  try { localStorage.setItem(KEY(slug), JSON.stringify(list)); } catch { /* private mode */ }
}
// Values a preset can hold (pictures and other files picked in settings are left out).
const plain = (o: Vals) => Object.fromEntries(Object.entries(o).filter(([, v]) => ["string", "number", "boolean"].includes(typeof v))) as Vals;

export function Presets({ slug, o, apply }: { slug: string; o: Vals; apply: (v: Vals) => void }) {
  const [list, setList] = useState<Preset[]>([]);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [pick, setPick] = useState("");
  useEffect(() => { queueMicrotask(() => setList(load(slug))); }, [slug]);
  const save = () => {
    const n = name.trim();
    if (!n) return;
    const next = [...list.filter((p) => p.name !== n), { name: n, o: plain(o) }];
    setList(next); store(slug, next); setNaming(false); setName(""); setPick(n);
  };
  const remove = () => { const next = list.filter((p) => p.name !== pick); setList(next); store(slug, next); setPick(""); };
  return (
    <div className="grid gap-2 text-[13px]" data-presets>
      <div className="flex items-center gap-1.5">
        <Bookmark size={14} className="shrink-0 text-muted" aria-hidden />
        <select className="field h-9 min-w-0 flex-1 py-0" value={pick} aria-label="Presets" onChange={(e) => { const p = list.find((x) => x.name === e.target.value); setPick(e.target.value); if (p) apply(p.o); }}>
          <option value="">{list.length ? "Presets…" : "No presets yet"}</option>
          {list.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
        </select>
        {pick && <button type="button" className="icon-btn h-9 w-9 shrink-0" aria-label={`Delete the preset ${pick}`} onClick={remove}><Trash2 size={14} /></button>}
        <button type="button" className="kw-reset shrink-0" onClick={() => setNaming((v) => !v)} aria-expanded={naming}>Save…</button>
      </div>
      {naming && (
        <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <input className="field h-9 min-w-0 flex-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Web 1600 px" aria-label="Preset name" autoFocus />
          <button type="submit" className="btn btn-sm h-9" disabled={!name.trim()}>Save</button>
        </form>
      )}
    </div>
  );
}

export function HistoryButtons({ h }: { h: ReturnType<typeof useHistory> }) {
  return (
    <span className="flex items-center">
      <button type="button" className="icon-btn h-9 w-9" aria-label="Undo (Ctrl+Z)" title="Undo (Ctrl+Z)" disabled={!h.canUndo} onClick={h.undo} data-kit-undo><Undo2 size={15} /></button>
      <button type="button" className="icon-btn h-9 w-9" aria-label="Redo (Ctrl+Shift+Z)" title="Redo (Ctrl+Shift+Z)" disabled={!h.canRedo} onClick={h.redo} data-kit-redo><Redo2 size={15} /></button>
    </span>
  );
}

// Ctrl/⌘+Enter runs, Ctrl/⌘+Z and Ctrl/⌘+Shift+Z (or Ctrl+Y) undo and redo the settings,
// Esc stops a run, "?" lists them. Typing in a text field keeps its own undo.
export function useShortcuts({ run, stop, h, busy }: { run?: () => void; stop?: () => void; h: ReturnType<typeof useHistory>; busy: boolean }) {
  const [help, setHelp] = useState(false);
  const live = useRef({ run, stop, h, busy });
  useEffect(() => { live.current = { run, stop, h, busy }; });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement, typing = /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName) || el?.isContentEditable;
      const mod = e.metaKey || e.ctrlKey, c = live.current;
      if (mod && e.key === "Enter" && c.run && !c.busy) { e.preventDefault(); c.run(); return; }
      if (e.key === "Escape" && c.busy && c.stop) { c.stop(); return; }
      if (typing) return;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) c.h.redo(); else c.h.undo(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); c.h.redo(); return; }
      if (e.key === "?" && !mod) setHelp((v) => !v);
      if (e.key === "Escape") setHelp(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return [help, setHelp] as const;
}

export function ShortcutHelp({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void }) {
  return <button type="button" className="icon-btn h-9 w-9" aria-label="Keyboard shortcuts (?)" title="Keyboard shortcuts (?)" aria-expanded={open} onClick={() => setOpen(!open)}><Keyboard size={15} /></button>;
}

export function ShortcutList() {
  return (
    <dl className="kw-keys" data-kit-shortcuts>
      <dt><kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Enter</kbd></dt><dd>Run</dd>
      <dt><kbd>Esc</kbd></dt><dd>Stop a run (what&apos;s done is kept)</dd>
      <dt><kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Z</kbd></dt><dd>Undo a setting</dd>
      <dt><kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd></dt><dd>Redo</dd>
      <dt><kbd>?</kbd></dt><dd>Show or hide this list</dd>
    </dl>
  );
}
