"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { SecondsField } from "./SecondsField";
import { ChevronLeft, ChevronRight, FileUp, Maximize, Play, X } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { KitTool } from "@/lib/kit/types";
import { Result } from "../KitWorkspace";
import { clearHandoff, peekHandoff } from "../handoff";
import { closePdf, openPdf, renderPage } from "@/lib/pdf/common";
import { fmtTime } from "@/lib/kit/lib/audio";
import { useKitT } from "../words";

const THUMB = 200; // thumbnail width, CSS pixels
const THUMBS_MAX = 2000;

// Show a PDF full screen, one page at a time, like a slide deck: arrow keys,
// click or tap to move on, an optional auto-advance and a running clock.
export default function PdfSlideshow({ tool }: { tool: KitTool }) {
  const t = useKitT();
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [name, setName] = useState("");
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [presenting, setPresenting] = useState(false);
  const [blank, setBlank] = useState<"" | "black" | "white">("");
  const [auto, setAuto] = useState(0);
  const [loop, setLoop] = useState(false);
  const [started, setStarted] = useState(0);
  const [now, setNow] = useState(0);
  const [err, setErr] = useState("");
  const [full, setFull] = useState(false);
  const stage = useRef<HTMLDivElement>(null), screen = useRef<HTMLCanvasElement>(null), back = useRef<HTMLElement | null>(null);
  const cache = useRef(new Map<string, HTMLCanvasElement>()), queue = useRef<Promise<unknown>>(Promise.resolve());
  const total = doc?.numPages ?? 0;

  async function open(f?: File | null) {
    if (!f) return;
    setErr("");
    try {
      const d = await openPdf(await f.arrayBuffer());
      // Nothing to present: rendering "page 1" of it would fail with no message.
      if (!d.numPages) { void closePdf(d); setErr(t("This PDF has no pages.")); return; }
      setDoc(d);
      setName(f.name); setPage(1); setThumbs([]); cache.current.clear();
    } catch (e) { setErr((e as Error).name === "PasswordException" ? t("This PDF needs a password. Unlock it first with Unlock PDF.") : t("Couldn't open that PDF.")); }
  }
  const openHanded = useEffectEvent((f: File) => void open(f));
  useEffect(() => {
    const f = peekHandoff()?.files.find((x) => x.type === "application/pdf" || /\.pdf$/i.test(x.name));
    clearHandoff();
    if (f) void Promise.resolve(f).then(openHanded);
  }, []);
  useEffect(() => () => { if (doc) void closePdf(doc); }, [doc]);

  // One render at a time: pdf.js shouldn't draw the same page twice at once.
  const render = useCallback((n: number, w: number, h: number) => {
    const key = `${n}@${w}x${h}`, hit = cache.current.get(key);
    if (hit || !doc) return Promise.resolve(hit ?? null);
    const job = queue.current.then(async () => {
      const pg = await doc.getPage(n), vp = pg.getViewport({ scale: 1 });
      const c = await renderPage(pg, Math.min(w / vp.width, h / vp.height));
      if (cache.current.size > 6) cache.current.delete(cache.current.keys().next().value!);
      cache.current.set(key, c);
      return c;
    });
    queue.current = job.catch(() => {});
    return job;
  }, [doc]);

  // Thumbnails, one after another, so the first ones show quickly. Past
  // THUMBS_MAX (a few dozen MB of small JPEGs) a page is just its number.
  useEffect(() => {
    if (!doc) return;
    let live = true;
    void (async () => {
      const urls: string[] = [];
      for (let i = 1; i <= Math.min(doc.numPages, THUMBS_MAX) && live; i++) {
        const pg = await doc.getPage(i), vp = pg.getViewport({ scale: 1 });
        const c = await renderPage(pg, (THUMB * 1.5) / vp.width);
        urls.push(c.toDataURL("image/jpeg", 0.7)); c.width = c.height = 0;
        if (live && (i < 8 || i % 8 === 0 || i === doc.numPages)) setThumbs([...urls]);
      }
    })();
    return () => { live = false; };
  }, [doc]);

  // Draw the current page to fit the screen, then get the next one ready.
  useEffect(() => {
    if (!presenting || !doc) return;
    const c = screen.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1, w = Math.round(window.innerWidth * dpr), h = Math.round(window.innerHeight * dpr);
    let live = true;
    void render(page, w, h).then((src) => {
      if (!live || !src) return;
      c.width = src.width; c.height = src.height;
      c.getContext("2d")!.drawImage(src, 0, 0);
      if (page < total) void render(page + 1, w, h);
    });
    return () => { live = false; };
  }, [presenting, page, doc, render, total]);

  const go = useCallback((d: number) => setPage((p) => (p + d > total ? (loop ? 1 : total) : p + d < 1 ? (loop ? total : 1) : p + d)), [total, loop]);

  async function present(from = page) {
    back.current = document.activeElement as HTMLElement | null;
    setPage(from); setBlank(""); setPresenting(true); setStarted(Date.now()); setNow(Date.now());
    setFull(false);
    try {
      if (document.fullscreenEnabled && stage.current?.requestFullscreen) {
        await stage.current.requestFullscreen();
        setFull(document.fullscreenElement === stage.current);
      }
    } catch { /* the page fills the window instead */ }
  }
  const exit = useCallback(() => { setPresenting(false); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); }, []);

  useEffect(() => {
    if (!presenting) return;
    const key = (e: KeyboardEvent) => {
      const k = e.key;
      // Let native button activation win over slide navigation for focused controls.
      if (e.defaultPrevented || ((k === " " || k === "Enter") && e.target instanceof Element && e.target.closest("[data-controls] button"))) return;
      if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter", "n"].includes(k)) { e.preventDefault(); setBlank(""); go(1); }
      else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p"].includes(k)) { e.preventDefault(); setBlank(""); go(-1); }
      else if (k === "Home") setPage(1);
      else if (k === "End") setPage(total);
      else if (k === "b" || k === ".") setBlank((b) => (b === "black" ? "" : "black"));
      else if (k === "w" || k === ",") setBlank((b) => (b === "white" ? "" : "white"));
      else if (k === "Escape") exit();
    };
    const fs = () => { const on = !!document.fullscreenElement; setFull(on); if (!on) setPresenting(false); };
    const resize = () => cache.current.clear();
    window.addEventListener("keydown", key); document.addEventListener("fullscreenchange", fs); window.addEventListener("resize", resize);
    return () => { window.removeEventListener("keydown", key); document.removeEventListener("fullscreenchange", fs); window.removeEventListener("resize", resize); };
  }, [presenting, go, total, exit]);

  // Focus moves into the slideshow, so Space or Enter can't press the thumbnail
  // button left behind it, and returns to that button afterwards.
  useEffect(() => {
    if (presenting) stage.current?.focus({ preventScroll: true });
    else if (back.current) { back.current.focus({ preventScroll: true }); back.current = null; }
  }, [presenting]);
  useEffect(() => {
    if (!presenting) return;
    const h = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(h);
  }, [presenting]);
  useEffect(() => {
    if (!presenting || !auto || blank) return;
    const h = setTimeout(() => go(1), auto * 1000);
    return () => clearTimeout(h);
  }, [presenting, auto, page, blank, go]);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="btn btn-primary cursor-pointer"><FileUp size={16} />{doc ? t("Open another PDF") : t("Choose a PDF")}<input type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} /></label>
        {doc && (
          <>
            <button type="button" className="btn" onClick={() => present(1)}><Play size={16} />{t("Present from the start")}</button>
            <SecondsField label={t("Advance every")} value={auto} set={setAuto} presets={[3, 5, 10, 15, 30, 60]} max={3600} zero={t("When I click")} />
            <label className="flex h-10 items-center gap-2 text-[15px]"><input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />{t("Loop")}</label>
          </>
        )}
      </div>
      {!doc && (
        <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void open(e.dataTransfer.files[0]); }} className="card grid min-h-[240px] place-items-center p-6 text-center text-muted">
          {t("Drop a PDF here to present it full screen. Arrow keys or a click move between pages; B blanks the screen, Esc ends.")}
        </div>
      )}
      {err && <Result out={{ error: err }} tool={tool} />}
      {doc && (
        <section aria-label={t("Pages of {name}", { name })} className="grid gap-2">
          <p className="text-[14px] text-muted">{name} · {t("{n|one:# page|other:# pages}. Pick a page to start there.", { n: total })}</p>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
            {Array.from({ length: total }, (_, i) => (
              <li key={i}>
                <button type="button" onClick={() => present(i + 1)} className="card grid w-full gap-1 p-2 text-[13px] text-muted hover:bg-surface-2" aria-label={t("Present from page {n}", { n: i + 1 })}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {thumbs[i] ? <img src={thumbs[i]} alt="" className="w-full rounded-[8px] border border-line bg-white" /> : <span className="grid aspect-[3/4] place-items-center rounded-[8px] bg-surface-2">{i < THUMBS_MAX ? "…" : ""}</span>}
                  <span className="tabular">{i + 1}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div ref={stage} tabIndex={-1} role={presenting ? "dialog" : undefined} aria-modal={presenting || undefined} aria-label={presenting ? t("Slideshow: {name}", { name }) : undefined} className={presenting ? "fixed inset-0 z-[100] grid place-items-center bg-black" : "hidden"} onClick={(e) => { if ((e.target as HTMLElement).closest("[data-controls]")) return; setBlank(""); go(e.clientX < window.innerWidth / 4 ? -1 : 1); }}>
        {presenting && (
          <>
            <canvas ref={screen} className="max-h-full max-w-full" aria-label={t("Page {n} of {total}", { n: page, total })} style={{ width: "auto", height: "auto", maxWidth: "100vw", maxHeight: "100vh" }} />
            {blank && <div className={`absolute inset-0 ${blank === "black" ? "bg-black" : "bg-white"}`} aria-hidden />}
            <div data-controls className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 p-3 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:hover:opacity-100 [@media(hover:hover)]:focus-within:opacity-100">
              <div className="flex items-center gap-2 rounded-full bg-black/70 px-3 py-1.5 text-[14px] text-white">
                <button type="button" className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/15" aria-label={t("Previous page")} onClick={() => go(-1)}><ChevronLeft size={18} /></button>
                <span className="tabular min-w-[64px] text-center">{page} / {total}</span>
                <button type="button" className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/15" aria-label={t("Next page")} onClick={() => go(1)}><ChevronRight size={18} /></button>
                <span className="tabular px-2 text-white/70">{fmtTime(Math.max(0, now - started) / 1000)}</span>
                {!full && document.fullscreenEnabled && typeof HTMLElement.prototype.requestFullscreen === "function" && <button type="button" className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/15" aria-label={t("Full screen")} onClick={() => void stage.current?.requestFullscreen().catch(() => {})}><Maximize size={16} /></button>}
                <button type="button" className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/15" aria-label={t("End the slideshow")} onClick={exit}><X size={18} /></button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
