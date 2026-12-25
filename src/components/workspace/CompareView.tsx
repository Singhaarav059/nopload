"use client";

import { Glide } from "../Glide";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight, Download, Loader2 } from "lucide-react";
import { useI18n } from "../I18n";
import { PdfThumb } from "../PdfThumb";
import type { PageDiff } from "@/lib/pdf/compare";

// Loads the comparison code ahead of use (src/lib/offline.ts).
export const prepareCompare = () => import("@/lib/pdf/compare");

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

// Errors from src/lib/pdf/compare.ts say which file failed.
const sideOf = (e: unknown, a: File, b: File) => ((e as { side?: string }).side === "b" ? b : a);

// Every view walks the same rows: pages of the two files lined up by
// content, so an inserted page doesn't shift the rest. A file that can't be
// read goes to onError (the workspace shows why and drops it); nothing here
// ever reads as "no changes" after a failure.
export function CompareView({ a, b, onError }: { a: File; b: File; onError: (e: unknown, file: File) => void }) {
  const { t, href } = useI18n();
  // The changed figures first: what moved in money, dates and counts is what most comparisons are for.
  const [view, setView] = useState<"figures" | "text" | "visual" | "side" | "visualChanges">("figures");
  const [rows, setRows] = useState<PageDiff[] | null>(null);
  const [row, setRow] = useState(0);
  const [overlay, setOverlay] = useState<{ key: string; url: string } | null>(null);
  const [exporting, setExporting] = useState<"report" | "pdf" | "pages" | "csv" | null>(null);
  // "Only the changed pages": each original page beside its revised one.
  const [pagesSide, setPagesSide] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const [holderWidth, setHolderWidth] = useState(800);
  // The latest handler, without rerunning the diff when it changes.
  const failed = useRef(onError);
  useEffect(() => {
    failed.current = onError;
  });

  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHolderWidth(el.clientWidth || 800));
    ro.observe(el);
    return () => ro.disconnect();
  }, [view]);

  useEffect(() => {
    let live = true;
    import("@/lib/pdf/compare").then(({ textDiff }) => textDiff(a, b)).then(
      (r) => live && setRows(r),
      (e) => live && failed.current(e, sideOf(e, a, b)),
    );
    return () => {
      live = false;
    };
  }, [a, b]);

  const pair = rows?.[row];
  const width = Math.min(1800, holderWidth * Math.min(2, typeof window === "undefined" ? 1 : window.devicePixelRatio || 1));
  const overlayKey = `${row}:${width}`;
  useEffect(() => {
    if (view !== "visual" || !pair) return;
    let live = true;
    import("@/lib/pdf/compare").then(({ visualOverlay }) => visualOverlay(a, b, pair, width)).then(
      (r) => live && setOverlay({ key: overlayKey, url: r.canvas.toDataURL("image/png") }),
      (e) => live && failed.current(e, sideOf(e, a, b)),
    );
    return () => {
      live = false;
    };
  }, [view, pair, a, b, width, overlayKey]);

  const changed = rows?.filter((d) => d.status !== "same") ?? [];
  // Scans and drawings have no text, so every page would read as unchanged.
  const noText = !!rows && rows.every((d) => d.changes.every((c) => !c.value.trim()));
  // Every changed figure, with the row it's on.
  const figures = rows?.flatMap((d, at) => d.figures.map((f) => ({ f, at }))) ?? [];
  // The differences as a file: the revised PDF with highlights, a PDF of only
  // the changed pages, or an HTML report.
  const exportAs = async (kind: "report" | "pdf" | "pages" | "csv") => {
    if (!rows || exporting) return;
    setExporting(kind);
    setExportFailed(false);
    try {
      const { annotatedCopy, changedPages, changeReport, figuresCsv } = await import("@/lib/pdf/compare-export");
      const out = kind === "pdf" ? await annotatedCopy(b, rows, t)
        : kind === "pages" ? await changedPages(a, b, rows, t, pagesSide)
        : kind === "csv" ? figuresCsv(b, rows, t)
        : changeReport(a, b, rows, t);
      save(out.blob, out.name);
    } catch {
      setExportFailed(true);
    } finally {
      setExporting(null);
    }
  };
  const title = (d: PageDiff) =>
    d.a === null ? t("cmp.pageAdded", { n: d.b! + 1 })
    : d.b === null ? t("cmp.pageRemoved", { n: d.a + 1 })
    : d.a === d.b ? t("ws.page", { n: d.a + 1 })
    : t("cmp.pageMoved", { a: d.a + 1, b: d.b + 1 });

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="m-glide-host flex flex-wrap gap-0.5 rounded-[10px] bg-surface-2 p-0.5" role="tablist">
          <Glide className="m-glide-tab rounded-lg" />
          {(["figures", "text", "visual", "side", "visualChanges"] as const).map((k) => (
            <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)}
              className={`rounded-lg px-3.5 py-1.5 text-[14px] font-medium transition-colors ${view === k ? "text-ink" : "text-muted hover:text-ink"}`}>
              {t(`cmp.${k}`)}
            </button>
          ))}
        </div>
        {view !== "visualChanges" && rows && !noText && <span className="tabular text-[14px] text-muted">{t("cmp.changes", { n: changed.length })}</span>}
        {view !== "visualChanges" && rows && !noText && changed.length > 0 && (["pdf", "report"] as const).map((kind) => (
          <button key={kind} className="btn btn-quiet btn-sm" disabled={!!exporting} onClick={() => void exportAs(kind)}>
            {exporting === kind ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
            {t(kind === "pdf" ? "cmp.exportPdf" : "cmp.exportReport")}
          </button>
        ))}
        {view !== "visualChanges" && rows && !noText && changed.length > 0 && (
          // Kept together, so on a phone the toggle wraps with its button.
          <span className="inline-flex items-center gap-2">
            <button className="btn btn-quiet btn-sm" disabled={!!exporting} onClick={() => void exportAs("pages")}>
              {exporting === "pages" ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
              {t("cmp.exportPages")}
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[13px] text-ink-2">
              <input type="checkbox" className="accent-[var(--brand)]" checked={pagesSide} onChange={(e) => setPagesSide(e.target.checked)} />
              {t("cmp.side")}
            </label>
          </span>
        )}
        <span className="ms-auto flex items-center gap-3 text-[13px]">
          <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-[#dc2626]" />{t("cmp.removed")}</span>
          <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-[#2563eb]" />{t("cmp.added")}</span>
        </span>
      </div>

      {exportFailed && <p role="alert" className="mb-4 rounded-lg border border-line bg-surface p-3 text-[14px] text-ink-2">{t("cmp.exportFailed")}</p>}

      {view === "visualChanges" && <VisualChanges a={a} b={b} />}

      {view === "text" && (
        !rows ? <div className="h-40 animate-pulse rounded-xl bg-surface-2" /> :
        noText ? (
          <div className="card p-8 text-center text-muted">
            <p>{t("cmp.noText")}</p>
            <Link href={href("/ocr-pdf")} className="mt-3 inline-flex items-center gap-1 font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">
              {t("tool.ocr.name")} <ArrowRight size={15} className="rtl:rotate-180" />
            </Link>
          </div>
        ) :
        changed.length === 0 ? <p className="card p-8 text-center text-muted">{t("cmp.noChanges")}</p> : (
          <div className="space-y-4">
            {changed.map((d) => (
              <article key={`${d.a}:${d.b}`} className="card p-5">
                <h3 className="mb-3 flex items-center gap-3 text-[14px] font-medium">
                  {title(d)}
                  <span className="tabular font-normal text-[#2563eb]">+{d.added}</span>
                  <span className="tabular font-normal text-[#dc2626]">−{d.removed}</span>
                </h3>
                <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink-2">
                  {d.changes.map((c, i) =>
                    c.added ? <ins key={i} className="rounded bg-[#dbeafe] px-0.5 text-[#1e40af] no-underline">{c.value}</ins> :
                    c.removed ? <del key={i} className="rounded bg-[#fee2e2] px-0.5 text-[#991b1b]">{c.value}</del> :
                    <span key={i}>{c.value.length > 400 ? `${c.value.slice(0, 180)} … ${c.value.slice(-180)}` : c.value}</span>,
                  )}
                </p>
              </article>
            ))}
          </div>
        )
      )}

      {view === "figures" && (
        !rows ? <div className="h-40 animate-pulse rounded-xl bg-surface-2" /> :
        noText ? (
          <div className="card p-8 text-center text-muted">
            <p>{t("cmp.noText")}</p>
            <Link href={href("/ocr-pdf")} className="mt-3 inline-flex items-center gap-1 font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">
              {t("tool.ocr.name")} <ArrowRight size={15} className="rtl:rotate-180" />
            </Link>
          </div>
        ) :
        figures.length === 0 ? <p className="card p-8 text-center text-muted" data-figures="0">{t("cmp.figNone")}</p> : (
          <div className="card overflow-hidden" data-figures={figures.length}>
            <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
              <span className="tabular text-[14px] font-medium">{t("cmp.figCount", { n: figures.length })}</span>
              <button className="btn btn-quiet btn-sm ms-auto" disabled={!!exporting} onClick={() => void exportAs("csv")}>
                {exporting === "csv" ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                {t("cmp.figCsv")}
              </button>
            </div>
            {/* Each change opens its page side by side. */}
            <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
              {figures.map(({ f, at }, i) => (
                <li key={i}>
                  <button className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2.5 text-start hover:bg-surface-2"
                    onClick={() => { setRow(at); setView("side"); }}>
                    <span className="tabular flex min-w-0 flex-wrap items-baseline gap-x-2 text-[15px]">
                      {f.before !== null
                        ? <del className="rounded bg-[#fee2e2] px-1 text-[#991b1b]">{f.before}</del>
                        : <span className="text-[13px] text-muted">{t("cmp.added")}</span>}
                      <ArrowRight size={14} className="shrink-0 self-center text-muted rtl:rotate-180" aria-hidden />
                      {f.after !== null
                        ? <ins className="rounded bg-[#dbeafe] px-1 text-[#1e40af] no-underline">{f.after}</ins>
                        : <span className="text-[13px] text-muted">{t("cmp.removed")}</span>}
                    </span>
                    {f.context && <span className="min-w-0 flex-1 truncate text-[13px] text-muted">{f.context}</span>}
                    <span className="tabular ms-auto shrink-0 text-[13px] text-muted">{t("ws.page", { n: (f.b ?? f.a ?? 0) + 1 })}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )
      )}

      {(view === "visual" || view === "side") && (
        <div ref={holder}>
          <div className="mb-3 flex items-center justify-center gap-2">
            <button className="icon-btn" disabled={row === 0} onClick={() => setRow((p) => p - 1)} aria-label={t("ed.prevPage")}><ChevronLeft size={18} /></button>
            <span className="tabular text-[14px] text-muted">{row + 1} / {rows?.length ?? 1}</span>
            <button className="icon-btn" disabled={!rows || row >= rows.length - 1} onClick={() => setRow((p) => p + 1)} aria-label={t("ed.nextPage")}><ChevronRight size={18} /></button>
          </div>
          {pair && (pair.status !== "same" || pair.a !== pair.b) && <p className="mb-3 text-center text-[14px] font-medium">{title(pair)}</p>}
          {view === "visual" ? (
            overlay?.key === overlayKey ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={overlay.url} alt="" className="mx-auto w-full max-w-[900px] bg-white shadow-[0_0_0_1px_var(--line)]" />
            ) : <div className="mx-auto h-[60vh] max-w-[900px] animate-pulse rounded bg-surface-2" />
          ) : (
            <div className="grid grid-cols-2 gap-4">
              {([[a, pair?.a], [b, pair?.b]] as const).map(([f, index], i) => (
                <figure key={i} className="flex flex-col items-center">
                  <figcaption className="mb-2 text-[13px] font-medium text-muted">
                    {i === 0 ? t("cmp.original") : t("cmp.revised")} · <span className="font-normal">{f.name}</span>
                    {typeof index === "number" && <span className="font-normal"> · {t("ws.page", { n: index + 1 })}</span>}
                  </figcaption>
                  {!rows ? <div className="h-[50vh] w-full animate-pulse rounded bg-surface-2" />
                    : typeof index === "number" ? <PdfThumb key={`${i}-${index}`} file={f} page={index} width={Math.min(440, holderWidth / 2 - 12)} />
                    : <p className="grid h-40 w-full place-items-center rounded border border-dashed border-line text-[14px] text-muted">{t("cmp.noPage")}</p>}
                </figure>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}


function VisualChanges({ a, b }: { a: File; b: File }) {
  const { t } = useI18n();
  const current = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [issue, setIssue] = useState<"limit" | "error" | null>(null);
  const [rows, setRows] = useState<PageDiff[] | null>(null);
  useEffect(() => () => { current.current?.abort(); current.current = null; }, [a, b]);

  const run = async () => {
    current.current?.abort();
    const control = new AbortController();
    current.current = control;
    setBusy(true); setRows(null); setIssue(null);
    try {
      const { visualPageDiff } = await import("@/lib/pdf/compare");
      if (control.signal.aborted) return;
      const result = await visualPageDiff(a, b, control.signal);
      if (control.signal.aborted) return;
      if (result) setRows(result.filter((row) => row.status !== "same"));
      else setIssue("limit");
    } catch {
      if (!control.signal.aborted) setIssue("error");
    } finally {
      if (!control.signal.aborted) setBusy(false);
    }
  };

  const download = async () => {
    if (!rows?.length || exporting) return;
    const control = current.current;
    setExporting(true); setIssue(null);
    try {
      const { changedPages } = await import("@/lib/pdf/compare-export");
      const out = await changedPages(a, b, rows, t, true);
      if (!control?.signal.aborted) save(out.blob, out.name);
    } catch {
      if (!control?.signal.aborted) setIssue("error");
    } finally {
      if (!control?.signal.aborted) setExporting(false);
    }
  };

  return (
    <section className="card space-y-3 p-4">
      <p className="text-[14px] text-ink-2">{t("cmp.visualPosition")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-quiet btn-sm" disabled={busy || exporting} onClick={() => void run()}>{t("cmp.visualRun")}</button>
        {busy && <button type="button" className="btn btn-quiet btn-sm" onClick={() => { current.current?.abort(); setBusy(false); }}>{t("cmp.visualCancel")}</button>}
        {!!rows?.length && <button type="button" className="btn btn-quiet btn-sm" disabled={exporting} onClick={() => void download()}>{t("cmp.exportPages")}</button>}
      </div>
      {issue && <p role="alert" className="text-[14px]">{t(issue === "limit" ? "cmp.visualLimit" : "cmp.visualError")}</p>}
      {rows && <p role="status" className="text-[14px]">{rows.length ? t("cmp.visualFound", { n: rows.length }) : t("cmp.visualNone")}</p>}
      {!!rows?.length && <ul className="flex flex-wrap gap-2" aria-label={t("cmp.visualChanges")}>
        {rows.map((d) => <li key={d.a ?? d.b} className="rounded bg-surface-2 px-2 py-1 text-[13px]">{
          d.a === null ? t("cmp.pageAdded", { n: d.b! + 1 }) : d.b === null ? t("cmp.pageRemoved", { n: d.a + 1 }) : t("ws.page", { n: d.a + 1 })
        }</li>)}
      </ul>}
    </section>
  );
}
