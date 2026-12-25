"use client";

// OCR's proofread pass: the page as scanned, with the words the reading was
// unsure of underlined. Pick one to see it enlarged, fix it (or say it's right,
// or take it out), and save: the corrections go into the invisible text.
import { usePanels } from "@/components/panels";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {useRouter} from "next/navigation";
import {handOff} from "@/lib/handoff";
import { Check, ChevronLeft, ChevronRight, Download, Loader2, ZoomIn } from "lucide-react";
import { useI18n } from "../I18n";
import type { Proof, ProofWord } from "@/lib/pdf/common";
import { PROOF_BELOW } from "@/lib/pdf/proof-below";

type Page = { page: number; turns: number; words: ProofWord[] };
type Pick = { p: number; w: number } | null;

// Where a word's four corners are in the page as drawn (CSS-independent page points, y down).
function corners(w: ProofWord, convert: (x: number, y: number) => number[]) {
  const c = Math.cos(w.angle), s = Math.sin(w.angle);
  return [[0, 0], [w.width, 0], [w.width, w.height], [0, w.height]].map(([u, v]) => convert(w.x + c * u - s * v, w.y + s * u + c * v));
}

export function OcrProof({ proof, file, onFixed }: { proof: Proof; file: Blob; onFixed: (blob: Blob) => void }) {
  const { t,href } = useI18n();
  const router=useRouter();
  const pm = usePanels();
  const [error,fail]=useState("");
  // The page images come from the result as first made: the same pixels whatever is corrected.
  const [source] = useState(file);
  const [pages, setPages] = useState<Page[]>(() => proof.pages.map((p) => ({ ...p, words: p.words.map((w) => ({ ...w })) })));
  // Words looked at: fixed, confirmed or removed.
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const [at, setAt] = useState(0);
  const [pick, setPick] = useState<Pick>(null);
  const [draft, setDraft] = useState("");
  const [zoom, setZoom] = useState(false);
  const [query, setQuery] = useState("");
  const [matchPage, setMatchPage] = useState(0);
  const search = useRef<HTMLDetailsElement>(null);
  const pickedFromSearch = useRef(false);
  const matches = useMemo(() => {
    const q = query.trim().normalize("NFC").toLowerCase();
    if (!q) return [];
    return pages.flatMap((pg, p) => pg.words.flatMap((w, i) =>
      w.text.normalize("NFC").toLowerCase().includes(q) ? [{ p, w: i }] : []));
  }, [query, pages]);
  const lastMatchPage = Math.max(0, Math.ceil(matches.length / 30) - 1);
  const shownMatchPage = Math.min(matchPage, lastMatchPage);
  const [busy, setBusy] = useState(false);
  // Compare edits with the last downloaded reading, not the initial OCR guess.
  const [committed, setCommitted] = useState<Proof["pages"] | null>(null);
  const [drawn, setDrawn] = useState<{ page: number; w: number; h: number; to: (x: number, y: number) => number[] } | null>(null);
  const holder = useRef<HTMLDivElement>(null);
  const bitmap = useRef<HTMLCanvasElement | null>(null);
  const zoomed = useRef<HTMLCanvasElement>(null);
  const field = useRef<HTMLInputElement>(null);
  // Only the view of the page being shown counts; the next one arrives when it's drawn.

  const view = drawn && drawn.page === pages[at].page ? drawn : null;
  const key = (p: number, w: number) => `${p}:${w}`;
  const flagged = useMemo(() => pages.flatMap((pg, p) => pg.words.flatMap((w, i) => (w.conf < PROOF_BELOW ? [{ p, w: i }] : []))), [pages]);
  const left = flagged.filter((f) => !seen.has(key(f.p, f.w))).length;
  const baseline = committed ?? proof.pages;
  const changed = pages.some((pg, p) => pg.words.some((w, i) => w.text !== baseline[p].words[i].text || w.on !== baseline[p].words[i].on));

  // Draw the page being proofread (pdf.js), wide enough that a word can be enlarged from it.
  useEffect(() => {
    let live = true;
    let doc: import("pdfjs-dist").PDFDocumentProxy | undefined;
    (async () => {
      const { openPdf, closePdf, renderPage } = await import("@/lib/pdf/common");
      doc = await openPdf(await source.arrayBuffer());
      const page = await doc.getPage(pages[at].page);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(2.4, 1500 / base.width);
      const canvas = await renderPage(page, scale);
      const vp = page.getViewport({ scale: 1 });
      page.cleanup();
      if (!live) return;
      bitmap.current = canvas;
      canvas.style.cssText = "display:block;width:100%;height:auto";
      holder.current?.replaceChildren(canvas);
      setDrawn({ page: pages[at].page, w: vp.width, h: vp.height, to: (x, y) => vp.convertToViewportPoint(x, y) });
      await closePdf(doc);
      doc = undefined;
    })().catch(() => {});
    return () => {
      live = false;
      if (doc) void import("@/lib/pdf/common").then((m) => m.closePdf(doc!));
    };
  }, [source, pages[at].page]); // eslint-disable-line react-hooks/exhaustive-deps

  const word = pick ? pages[pick.p].words[pick.w] : null;
  useEffect(() => {
    if (word) field.current?.focus({ preventScroll: !pickedFromSearch.current });
    pickedFromSearch.current = false;
  }, [pick]); // eslint-disable-line react-hooks/exhaustive-deps

  // The picked word, enlarged from the page's bitmap, beside the field.
  useEffect(() => {
    const out = zoomed.current, src = bitmap.current;
    if (!out || !src || !view || !word || !pick || pick.p !== at) return;
    const pts = corners(word, view.to);
    const k = src.width / view.w, pad = 10;
    const x0 = Math.max(0, Math.min(...pts.map((q) => q[0])) - pad) * k, x1 = Math.min(view.w, Math.max(...pts.map((q) => q[0])) + pad) * k;
    const y0 = Math.max(0, Math.min(...pts.map((q) => q[1])) - pad) * k, y1 = Math.min(view.h, Math.max(...pts.map((q) => q[1])) + pad) * k;
    const up = Math.min(4, 240 / Math.max(1, x1 - x0));
    out.width = Math.max(1, Math.round((x1 - x0) * up));
    out.height = Math.max(1, Math.round((y1 - y0) * up));
    out.getContext("2d")!.drawImage(src, x0, y0, x1 - x0, y1 - y0, 0, 0, out.width, out.height);
  }, [pick, view, word, at]);

  const go = useCallback((to: { p: number; w: number } | undefined) => {
    if (!to) return;
    setAt(to.p);
    setPick(to);
    setDraft(pages[to.p].words[to.w].text);
  }, [pages]);
  // The next word not yet looked at after the current one (round the end to the start).
  const after = (from: Pick, step: 1 | -1) => {
    if (!flagged.length) return undefined;
    const open = flagged.filter((f) => !seen.has(key(f.p, f.w)) || (from && f.p === from.p && f.w === from.w));
    const list = step === 1 ? open : [...open].reverse();
    const idx = from ? list.findIndex((f) => f.p === from.p && f.w === from.w) : -1;
    return list[(idx + 1) % list.length] ?? undefined;
  };
  const mark = (p: number, w: number) => setSeen((s) => new Set(s).add(key(p, w)));
  const edit = (patch: Partial<ProofWord>) => {
    if (!pick) return;
    setPages((all) => all.map((pg, p) => (p !== pick.p ? pg : { ...pg, words: pg.words.map((w, i) => (i === pick.w ? { ...w, ...patch } : w)) })));
  };
  const resolve = (patch: Partial<ProofWord>) => {
    if (!pick) return;
    const here = pick;
    edit(patch);
    mark(here.p, here.w);
    const next = after(here, 1);
    if (next && !(next.p === here.p && next.w === here.w)) go(next);
  };

  const save = async (redact=false) => {
    fail("");
    setBusy(true);
    try {
      const { applyProof } = await import("@/lib/pdf/ocr-proof");
      const blob = await applyProof(proof.original, pages);
      if(redact){
        handOff([new File([blob],"reviewed.pdf",{type:"application/pdf"})]);
        router.push(href("/redact-pdf"));
        return;
      }
      onFixed(blob);
      setCommitted(pages);
    } catch {fail(pm("Could not rebuild this PDF. Your edits are still open."))} finally {
      setBusy(false);
    }
  };

  const here = pages[at];
  return (
    <section className="mx-auto mt-3 w-full max-w-[860px] text-start" data-ocr-proof={flagged.length} data-ocr-left={left}>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-[16px] font-medium">{t("ocrp.title")}</h3>
        <span className="tabular text-[14px] text-muted">{left ? t("ocrp.count", { n: left }) : t("ocrp.allChecked")}</span>
        <div className="ms-auto flex items-center gap-1">
          {pages.length > 1 && (
            <>
              <button type="button" className="icon-btn" aria-label={t("gal.prev")} disabled={at === 0} onClick={() => { setAt(at - 1); setPick(null); }}><ChevronLeft size={18} className="rtl:rotate-180" /></button>
              <span className="tabular text-[13px] text-muted">{t("ocrp.page", { n: at + 1, m: pages.length })}</span>
              <button type="button" className="icon-btn" aria-label={t("gal.next")} disabled={at === pages.length - 1} onClick={() => { setAt(at + 1); setPick(null); }}><ChevronRight size={18} className="rtl:rotate-180" /></button>
            </>
          )}
          <button type="button" className={`icon-btn ${zoom ? "bg-surface-2" : ""}`} aria-pressed={zoom} aria-label={t("ocrp.zoom")} onClick={() => setZoom((z) => !z)}><ZoomIn size={18} /></button>
        </div>
      </div>

      <details ref={search} className="mb-3 rounded-xl border border-line p-2">
        <summary className="cursor-pointer px-2 py-1 text-[14px] font-medium">{t("ed.find")}</summary>
        <div className="mt-2 grid gap-2">
          <input type="search" className="field h-10 w-full min-w-0 text-[16px]" aria-label={t("viewer.searchPlaceholder")}
            placeholder={t("viewer.searchPlaceholder")} value={query} onChange={(e) => { setQuery(e.target.value); setMatchPage(0); }} />
          {query.trim() && !matches.length && <p role="status" className="px-2 text-[14px] text-muted">{t("viewer.noMatches")}</p>}
          {matches.length > 0 && (
            <ul className="max-h-52 overflow-auto">
              {matches.slice(shownMatchPage * 30, (shownMatchPage + 1) * 30).map((match) => (
                <li key={key(match.p, match.w)}>
                  <button type="button" className="btn btn-quiet w-full min-w-0 justify-between gap-2 text-start" onClick={() => {
                    pickedFromSearch.current = true;
                    go({ ...match });
                    if (search.current) search.current.open = false;
                  }}>
                    <span className="min-w-0 truncate">{pages[match.p].words[match.w].text}</span>
                    <span className="shrink-0 text-muted">{t("ocrp.page", { n: match.p + 1, m: pages.length })}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {lastMatchPage > 0 && <div className="flex items-center justify-end gap-2">
            <button type="button" className="icon-btn" aria-label={t("gal.prev")} disabled={shownMatchPage === 0} onClick={() => setMatchPage(shownMatchPage - 1)}><ChevronLeft size={18} className="rtl:rotate-180" /></button>
            <span className="tabular text-[13px] text-muted">{shownMatchPage + 1} / {lastMatchPage + 1}</span>
            <button type="button" className="icon-btn" aria-label={t("gal.next")} disabled={shownMatchPage === lastMatchPage} onClick={() => setMatchPage(shownMatchPage + 1)}><ChevronRight size={18} className="rtl:rotate-180" /></button>
          </div>}
        </div>
      </details>

      <div className="grid gap-3 sm:grid-cols-[1fr_260px]">
        <div className="relative max-h-[38vh] min-h-[160px] overflow-auto rounded-xl border border-line bg-surface-2">
          <div className="relative mx-auto bg-white" style={{ width: zoom ? "190%" : "100%", maxWidth: zoom ? "none" : "min(100%, 520px)" }}>
            <div ref={holder} aria-hidden />
            {!view && <div className="absolute inset-0 grid place-items-center text-muted"><Loader2 className="animate-spin" size={18} /></div>}
            {view && (
              <svg viewBox={`0 0 ${view.w} ${view.h}`} className="absolute inset-0 h-full w-full" role="group" aria-label={t("ocrp.title")}>
                {here.words.map((w, i) => {
                  const unsure = w.conf < PROOF_BELOW;
                  if (!unsure && !(pick && pick.p === at && pick.w === i)) return null;
                  const pts = corners(w, view.to);
                  const done = seen.has(key(at, i));
                  const sel = pick?.p === at && pick.w === i;
                  const poly = pts.map((q) => q.join(",")).join(" ");
                  const base = `${pts[3][0]},${pts[3][1]} ${pts[2][0]},${pts[2][1]}`;
                  const colour = done ? "#2f8f5b" : w.on ? "#d4382c" : "#8a8a8a";
                  return (
                    <g key={i} className="cursor-pointer" onClick={() => go({ p: at, w: i })} data-word={w.text} data-unsure={unsure && !done ? "1" : "0"}>
                      <polygon points={poly} fill={sel ? "rgba(255,214,0,0.35)" : "rgba(255,255,255,0.001)"} stroke={sel ? "#111" : "none"} strokeWidth={0.8} />
                      <polyline points={base} fill="none" stroke={colour} strokeWidth={done ? 1 : 1.8} strokeDasharray={w.on ? undefined : "3 2"} strokeLinecap="round" />
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        </div>

        {/* The edit row has its room always, so nothing moves when a word is picked. */}
        <div className="grid content-start gap-2 text-[14px] sm:min-h-[220px]" data-proof-editor>
          {word && pick ? (
            <>
              <canvas ref={zoomed} className="max-h-[70px] w-full rounded-md border border-line bg-white object-contain object-left" aria-hidden />
              <label className="grid gap-1">
                <span className="text-[13px] text-muted">{word.on ? t("ocrp.unsure", { n: Math.round(word.conf) }) : t("ocrp.off", { n: Math.round(word.conf) })}</span>
                <input ref={field} className="field h-10 text-[16px]" value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} autoCapitalize="off" autoCorrect="off"
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); resolve({ text: draft.trim() || word.text, on: true }); } }} />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => resolve({ text: draft.trim() || word.text, on: true })}><Check size={15} /> {draft.trim() !== word.text ? t("ocrp.fix") : t("ocrp.right")}</button>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => resolve({ on: false })}>{t("ocrp.remove")}</button>
              </div>
            </>
          ) : (
            <p className="text-muted">{left ? t("ocrp.hint") : t("ocrp.hintDone")}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-quiet btn-sm" disabled={!left} onClick={() => go(after(pick, -1))}><ChevronLeft size={15} className="rtl:rotate-180" /> {t("ocrp.prev")}</button>
            <button type="button" className="btn btn-quiet btn-sm" disabled={!left} onClick={() => go(after(pick, 1))}>{t("ocrp.next")} <ChevronRight size={15} className="rtl:rotate-180" /></button>
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-primary" data-proof-save disabled={busy || !changed} onClick={() => void save()}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} {t("ocrp.save")}
        </button>
        <button type="button" className="btn btn-sm" disabled={busy||!!(pick&&draft!==pages[pick.p].words[pick.w].text)} onClick={()=>void save(true)}>{pm("Continue to redaction")}</button>
        {error&&<p role="alert">{error}</p>}
        {committed && !changed && <span className="text-[14px] text-ink-2" data-proof-saved>{t("ocrp.saved")}</span>}
      </div>
    </section>
  );
}
