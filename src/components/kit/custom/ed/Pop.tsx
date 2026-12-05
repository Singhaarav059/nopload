"use client";

// Panels that float over a full editor's work area (find and replace, a table's tools, page
// setup, what was saved…), so opening one never moves the page, grid or slide under it.
// On a phone they rise from the bottom as a sheet.
import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { KitTool, Out } from "@/lib/kit/types";
import { Result } from "../../KitWorkspace";
import { useKitT } from "../../words";

export function Pop({ title, onClose, children, wide, side }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; side?: "left" | "right" }) {
  const t = useKitT();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    el.addEventListener("keydown", key);
    return () => el.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div ref={box} className={`ed-pop ${wide ? "ed-pop-wide" : ""} ${side === "left" ? "ed-pop-left" : ""}`} role="dialog" aria-label={title}>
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
export function Saved({ out, err, busy, tool, onClose }: { out: Out | null; err: string; busy?: boolean; tool: KitTool; onClose: () => void }) {
  const t = useKitT();
  const on = !!(out || err);
  return (
    <section aria-live="polite" aria-busy={busy} className={on ? "ed-pop ed-pop-wide ed-out" : "sr-only"} aria-label={on ? t("Saved") : undefined}>
      {on && (
        <>
          <div className="ed-pop-head">
            <span>{err ? t("Couldn't save") : t("Ready to download")}</span>
            <button type="button" className="icon-btn h-8 w-8 shrink-0" aria-label={t("Close")} title={t("Close")} onClick={onClose}><X size={15} /></button>
          </div>
          <div className="ed-pop-body min-w-0">
            {err && <Result out={{ error: err }} tool={tool} />}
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
