"use client";

// Panels that float over a full editor's work area (find and replace, a table's tools, page
// setup, what was saved…), so opening one never moves the page, grid or slide under it.
// On a phone they rise from the bottom as a sheet. Each comes in and goes out with a short
// motion (.ed-anim in tools.css; instant with reduced motion).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { KitTool, Out } from "@/lib/kit/types";
import { Result } from "../../KitWorkspace";
import { useKitT } from "../../words";

// Kept on screen while it plays its way out: `open` going false starts the exit, and the
// panel goes when that animation ends.
export function usePresence(open: boolean) {
  const [shown, setShown] = useState(open), [leaving, setLeaving] = useState(false);
  if (open && (!shown || leaving)) { setShown(true); setLeaving(false); }
  if (!open && shown && !leaving) setLeaving(true);
  const done = (e: React.AnimationEvent) => { if (leaving && e.target === e.currentTarget) { setShown(false); setLeaving(false); } };
  return { shown, leaving, done };
}

export function Pop({ title, onClose, children, wide, side, open = true }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; side?: "left" | "right"; open?: boolean }) {
  const t = useKitT();
  const box = useRef<HTMLDivElement>(null);
  const { shown, leaving, done } = usePresence(open);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    el.addEventListener("keydown", key);
    return () => el.removeEventListener("keydown", key);
  }, [onClose, shown]);
  if (!shown) return null;
  return (
    <div ref={box} className={`ed-pop ed-anim ${wide ? "ed-pop-wide" : ""} ${side === "left" ? "ed-pop-left" : ""}`} data-leaving={leaving || undefined} inert={leaving || undefined} role="dialog" aria-label={title} onAnimationEnd={done}>
      <div className="ed-pop-head">
        <span className="truncate">{title}</span>
        <button type="button" className="icon-btn h-8 w-8 shrink-0" aria-label={t("Close")} title={t("Close")} onClick={onClose}><X size={15} /></button>
      </div>
      <div className="ed-pop-body">{children}</div>
    </div>
  );
}

// What was saved (or why it couldn't be): a live region that's always there, shown as a
// floating panel while it has something in it.
import {PageReview,type LayoutInfo} from "./PageReview";
export function Saved({ out, err, busy, tool, onClose, layout }: {layout?:LayoutInfo; out: Out | null; err: string; busy?: boolean; tool: KitTool; onClose: () => void }) {
  const t = useKitT();
  const on = !!(out || err);
  return (
    <section aria-live="polite" aria-busy={busy} className={on ? "ed-pop ed-pop-wide ed-out ed-anim" : "sr-only"} aria-label={on ? t("Saved") : undefined}>
      {on && (
        <>
          <div className="ed-pop-head">
            <span>{err ? t("Couldn't save") : t("Ready to download")}</span>
            <button type="button" className="icon-btn h-8 w-8 shrink-0" aria-label={t("Close")} title={t("Close")} onClick={onClose}><X size={15} /></button>
          </div>
          <div className="ed-pop-body min-w-0">
            {err && <Result out={{ error: err }} tool={tool} />}
            {layout&&out&&typeof out==="object"&&"pdf" in out&&<PageReview file={out.pdf} source={layout}/>}
            {out && <Result out={out} tool={tool} />}
          </div>
        </>
      )}
    </section>
  );
}

// The settings panel beside the work area; on a phone, a sheet from the bottom with a handle.
export function Side({ open, onClose, label, children, className = "" }: { open: boolean; onClose: () => void; label: string; children: React.ReactNode; className?: string }) {
  const t = useKitT();
  return (
    <aside className={`ed-side ${className}`} data-open={open || undefined} aria-label={label}>
      <div className="ed-side-head">
        <span className="font-semibold">{label}</span>
        <button type="button" className="icon-btn h-9 w-9" aria-label={t("Close")} onClick={onClose}><X size={16} /></button>
      </div>
      {children}
    </aside>
  );
}

// A context menu (right-click, or the menu key): at a point on screen, kept inside the window,
// arrow keys to move, Enter to choose, Escape or a press outside to close. Drawn in <body>,
// so a transformed ancestor can't shift it.
export type MenuItem = { label: string; run: () => void; hint?: string; icon?: React.ReactNode; disabled?: boolean; danger?: boolean } | "-";

export function Menu({ at, items, onClose, label }: { at: { x: number; y: number } | null; items: () => MenuItem[]; onClose: () => void; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const { shown, leaving, done } = usePresence(!!at);
  // The items as they were when it opened (kept while it plays its way out).
  const [pos, setPos] = useState<{ x: number; y: number } | null>(at);
  const [list, setList] = useState<MenuItem[]>(() => (at ? items() : []));
  if (at && (at.x !== pos?.x || at.y !== pos?.y)) { setPos(at); setList(items()); }
  // Kept in the window, and the first item focused.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !at) return;
    const r = el.getBoundingClientRect();
    el.style.left = `${Math.max(6, Math.min(at.x, innerWidth - r.width - 6))}px`;
    el.style.top = `${Math.max(6, at.y + r.height > innerHeight - 6 ? at.y - r.height : at.y)}px`;
    el.querySelector<HTMLElement>("[role=menuitem]:not([aria-disabled=true])")?.focus({ preventScroll: true });
  }, [at]);
  useEffect(() => {
    if (!at) return;
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    const away = () => onClose();
    document.addEventListener("pointerdown", down, true);
    addEventListener("blur", away);
    addEventListener("resize", away);
    return () => { document.removeEventListener("pointerdown", down, true); removeEventListener("blur", away); removeEventListener("resize", away); };
  }, [at, onClose]);
  if (!shown || !pos || typeof document === "undefined") return null;
  const key = (e: React.KeyboardEvent) => {
    const list = [...(box.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not([aria-disabled=true])") ?? [])];
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); list[(i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus(); }
    else if (e.key === "Home" || e.key === "End") { e.preventDefault(); list[e.key === "Home" ? 0 : list.length - 1]?.focus(); }
    else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); onClose(); }
  };
  return createPortal(
    <div ref={box} className="ed-menu ed-anim" role="menu" aria-label={label} data-leaving={leaving || undefined} inert={leaving || undefined} style={{ left: pos.x, top: pos.y }} onKeyDown={key} onAnimationEnd={done} onContextMenu={(e) => e.preventDefault()}>
      {list.map((it, i) => it === "-" ? <div key={i} className="ed-menu-sep" role="separator" /> : (
        <button key={i} type="button" role="menuitem" tabIndex={-1} aria-disabled={it.disabled || undefined} data-danger={it.danger || undefined}
          onMouseDown={(e) => e.preventDefault()} onClick={() => { if (it.disabled) return; onClose(); it.run(); }}>
          <span className="ed-menu-ic" aria-hidden="true">{it.icon}</span>
          <span className="flex-1 truncate">{it.label}</span>
          {it.hint && <kbd>{it.hint}</kbd>}
        </button>
      ))}
    </div>,
    document.body,
  );
}
