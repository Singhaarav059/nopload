"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ScanSearch } from "lucide-react";
import { useI18n } from "../I18n";
import { docFor, pageCount } from "@/lib/pdf/thumbs";

// Compress PDF: before downloading, a page of the original and of the result
// side by side at twice their print size, scrolled together, so a picture's
// sharpness can be judged where it matters instead of on a thumbnail.
const SCALE = 2;

function Page({ file, index, onScroll, box }: { file: Blob; index: number; onScroll: (from: HTMLDivElement) => void; box: React.RefObject<HTMLDivElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    let task: { cancel: () => void } | null = null;
    (async () => {
      const doc = await docFor(file);
      const page = await doc.getPage(index + 1);
      const c = canvas.current;
      if (!live || !c) return;
      // Sharp on this screen: device pixels for every CSS pixel of the 2× page.
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const viewport = page.getViewport({ scale: SCALE * dpr });
      c.width = Math.ceil(viewport.width);
      c.height = Math.ceil(viewport.height);
      c.style.width = `${viewport.width / dpr}px`;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      const r = page.render({ canvas: c, canvasContext: ctx, viewport });
      task = r;
      await r.promise.catch(() => {});
    })().catch(() => {});
    return () => {
      live = false;
      task?.cancel();
    };
  }, [file, index]);
  return (
    <div ref={box} onScroll={(e) => onScroll(e.currentTarget)} className="h-[min(36vh,520px)] overflow-auto sm:h-[min(60vh,520px)] rounded-xl border border-line bg-white">
      <canvas ref={canvas} className="block max-w-none" />
    </div>
  );
}

export function CompareQuality({ before, after, initialPage }: { before: Blob; after: Blob; initialPage?: number }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(initialPage !== undefined);
  const [page, setPage] = useState(initialPage ?? 0);
  const [total, setTotal] = useState(1);
  const left = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const syncing = useRef(false);
  useEffect(() => {
    if (open) Promise.all([pageCount(before),pageCount(after)]).then(([a,b])=>setTotal(Math.min(a,b))).catch(() => {});
  }, [open, before, after]);
  // Scrolling either side moves the other to the same spot.
  const follow = (from: HTMLDivElement) => {
    const to = from === left.current ? right.current : left.current;
    if (syncing.current || !to) return;
    syncing.current = true;
    to.scrollTop = from.scrollTop;
    to.scrollLeft = from.scrollLeft;
    requestAnimationFrame(() => (syncing.current = false));
  };
  if (!open) {
    return (
      <div className="mt-4 flex justify-center">
        <button type="button" className="btn btn-quiet btn-sm" data-compare-quality onClick={() => setOpen(true)}>
          <ScanSearch size={16} /> {t("res.compareQuality")}
        </button>
      </div>
    );
  }
  return (
    <section data-compare-open className="mt-6 text-start">
      <div className="mb-2 flex items-center justify-center gap-2 text-[13px] text-muted tabular">
        <button type="button" className="icon-btn h-8 w-8" aria-label={t("gal.prev")} disabled={page === 0} onClick={() => setPage((p) => p - 1)}><ChevronLeft size={16} className="rtl:rotate-180" /></button>
        <span>{t("ws.processingPage", { n: page + 1, total })}</span>
        <button type="button" className="icon-btn h-8 w-8" aria-label={t("gal.next")} disabled={page >= total - 1} onClick={() => setPage((p) => p + 1)}><ChevronRight size={16} className="rtl:rotate-180" /></button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <figure className="min-w-0">
          <figcaption className="mb-1.5 text-[13px] font-medium text-ink-2">{t("gal.before")}</figcaption>
          <Page file={before} index={page} box={left} onScroll={follow} />
        </figure>
        <figure className="min-w-0">
          <figcaption className="mb-1.5 text-[13px] font-medium text-ink-2">{t("gal.after")}</figcaption>
          <Page file={after} index={page} box={right} onScroll={follow} />
        </figure>
      </div>
    </section>
  );
}
