"use client";

// Every page of a result PDF, before saving it: small pages in a grid (drawn
// as they scroll into view), and any one of them large, with previous/next.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { PdfThumb, useFitWidth } from "../PdfThumb";
import { useI18n } from "../I18n";
import { pageCount } from "@/lib/pdf/thumbs";
import { useDialog } from "@/lib/useDialog";

export function PdfPages({ file }: { file: Blob }) {
  const { t } = useI18n();
  const [n, setN] = useState(0);
  const [open, setOpen] = useState(false);
  const [big, setBig] = useState<number | null>(null);
  const fit = useFitWidth(860);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const close = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useDialog<HTMLDivElement>(big !== null, () => setBig(null), { initialFocus: close, trigger, portal: true });
  useEffect(() => {
    let live = true;
    pageCount(file).then((c) => live && setN(c)).catch(() => {});
    return () => { live = false; };
  }, [file]);
  if (n < 2) return null;
  return (
    <div className="mt-3 grid justify-items-center gap-3" data-pdf-pages={n}>
      <button type="button" className="pill h-9 px-3 text-[13px]" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? t("res.hidePages") : t("res.allPages", { n })}
      </button>
      {open && (
        <ol className="grid w-full max-w-[980px] grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-3">
          {Array.from({ length: n }, (_, i) => (
            <li key={i}>
              <button type="button" className="grid w-full justify-items-center gap-1 rounded-lg p-1 text-[12px] text-muted hover:bg-surface-2" onClick={(e) => { trigger.current = e.currentTarget; setBig(i); }} aria-label={t("res.page", { n: i + 1 })}>
                <PdfThumb file={file} page={i} width={110} className="rounded-sm shadow-lift" />
                <span className="tabular">{i + 1}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {big !== null && createPortal(
        <div ref={dialog} role="dialog" aria-modal="true" tabIndex={-1} aria-label={t("res.page", { n: big + 1 })} className="fixed inset-0 z-[100] grid grid-rows-[auto_1fr] bg-black text-white"
          onClick={(e) => e.target === e.currentTarget && setBig(null)}
          onKeyDown={(e) => {
            if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
            const next = (e.key === "ArrowRight") !== (document.dir === "rtl");
            setBig((b) => b === null ? b : Math.max(0, Math.min(n - 1, b + (next ? 1 : -1))));
            e.preventDefault();
          }}>
          {/* On a phone the arrows sit up here, off the page's text; swiping works too. */}
          <div className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]">
            <div className="flex items-center gap-1">
              <button type="button" className="grid h-11 w-11 place-items-center rounded-lg hover:bg-white/10 disabled:opacity-30 sm:hidden" aria-label={t("gal.prev")} disabled={big === 0} onClick={() => setBig(big - 1)}><ChevronLeft size={20} className="rtl:rotate-180" /></button>
              <span className="tabular">{big + 1} / {n}</span>
              <button type="button" className="grid h-11 w-11 place-items-center rounded-lg hover:bg-white/10 disabled:opacity-30 sm:hidden" aria-label={t("gal.next")} disabled={big === n - 1} onClick={() => setBig(big + 1)}><ChevronRight size={20} className="rtl:rotate-180" /></button>
            </div>
            <button type="button" className="grid h-11 w-11 place-items-center rounded-lg hover:bg-white/10" ref={close} aria-label={t("gal.close")} onClick={() => setBig(null)}><X size={20} /></button>
          </div>
          <div className="relative grid min-h-0 place-items-start justify-center overflow-auto p-3 sm:place-items-center" data-page-view
            onTouchStart={(e) => { const p = e.touches[0]; swipe.current = e.touches.length === 1 ? { x: p.clientX, y: p.clientY } : null; }}
            onTouchEnd={(e) => {
              const s0 = swipe.current, p = e.changedTouches[0]; swipe.current = null;
              if (!s0 || !p) return;
              const dx = p.clientX - s0.x, dy = p.clientY - s0.y;
              if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
              const rtl = document.dir === "rtl", next = (dx < 0) !== rtl;
              setBig((b) => (b === null ? b : next ? Math.min(n - 1, b + 1) : Math.max(0, b - 1)));
            }}>
            <div className="bg-white" style={{ width: fit }}><PdfThumb key={big} file={file} page={big} width={fit} /></div>
            <button type="button" className="absolute start-2 top-1/2 hidden h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-black/50 disabled:opacity-30 sm:grid" aria-label={t("gal.prev")} disabled={big === 0} onClick={() => setBig(big - 1)}><ChevronLeft className="rtl:rotate-180" /></button>
            <button type="button" className="absolute end-2 top-1/2 hidden h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-black/50 disabled:opacity-30 sm:grid" aria-label={t("gal.next")} disabled={big === n - 1} onClick={() => setBig(big + 1)}><ChevronRight className="rtl:rotate-180" /></button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
