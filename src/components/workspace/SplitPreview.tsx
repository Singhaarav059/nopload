"use client";

import { usePanels } from "@/components/panels";
import { mergePlan } from "@/lib/pdf/merge-plan";
import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Download, FileUp } from "lucide-react";
import { PdfThumb } from "../PdfThumb";
import { useI18n } from "../I18n";
import { SmartQrScan } from "./SmartQrScan";
import { useSmartPlan } from "./splitHints";
import { pageCount, thumbUrl } from "@/lib/pdf/thumbs";
import { baseName, parseRanges } from "@/lib/pdf/common";
import { defaultPartNames, editableSmartRanges, proposedReview, qrSmartPlan, rangeLabel, rangesGroups, readSplitNames, SPLIT_NAMES_MAX_BYTES, reviewPartNames, reviewedSmartPlan, runs, smartPartNames, type SmartReview } from "@/lib/pdf/split-plan";
import { GRID_H, GRID_W, findRepeats, linesWithout, type PageRef } from "@/lib/pdf/pagehash";

// Split PDF: the pages as they will be cut, one coloured box per file the
// split makes, its number and pages on the box. Updates as the options
// change; shows nothing for splits only known once they run (size,
// bookmarks, blank pages, text), whose line under the options says so.
// "Where the document changes" shows its parts once the text is read, each
// named by what it starts with. That line also reads the files out, so the
// drawing is hidden from screen readers. The list scrolls, so the options
// and the action stay on screen.
const HUES = [24, 205, 145, 280, 330, 60, 175, 250];
const MAX_FILES = 24;

export function SplitPreview({ file, options, setOptions, review, onReview, namesInput, onNames, qrStarts, qrBusy, onQrBusy, onQrStarts, onQrReset }: {
  file: File; options: Record<string, unknown>; setOptions: Dispatch<SetStateAction<Record<string, unknown>>>;
  review?: SmartReview; onReview: (value: SmartReview | null) => void;
  qrStarts?: number[]; qrBusy: boolean; onQrBusy: (file: File, busy: boolean) => void;
  onQrStarts: (file: File, starts: number[]) => void; onQrReset: () => void;
  namesInput: string; onNames: (value: string) => void;
}) {
  const { t } = useI18n();
  const [total, setTotal] = useState<number | null>(null);
  const [cutPage, setCutPage] = useState("");
  const namingId = useId();
  const namesImport = useRef(0);
  const [namesImportError, setNamesImportError] = useState("");
  useEffect(() => {
    let live = true;
    pageCount(file).then((n) => live && setTotal(n)).catch(() => {});
    return () => {
      live = false;
    };
  }, [file]);
  const mode = String(options.splitMode ?? "ranges");
  const smart = mode === "smart";
  useEffect(() => () => { namesImport.current++; }, [file, mode]);
  const auto = useSmartPlan(file, smart && !qrStarts, options.dropBlank === false);
  const detected = qrStarts && total ? qrSmartPlan(qrStarts, total) : auto;
  const scanControl = smart && total && total >= 2 ? <SmartQrScan file={file} active={!!qrStarts} onBusy={onQrBusy} onStarts={onQrStarts} onReset={onQrReset}
    labels={{ scan: t("split.qr.scan"), cancel: t("ws.cancel"), reset: t("split.qr.reset"), noStarts: t("split.qr.none"), failed: t("split.qr.failed"),
      progress: (n, count) => n ? t("ws.processingPage", { n, total: count }) : t("ws.processing"), limit: (n) => t("split.qr.limit", { n }) }} /> : null;
  if (!total || total < 2) return null;
  const plan = detected && review ? reviewedSmartPlan(detected, review, total) : detected;
  const groups = smart ? plan?.groups : rangesGroups(options, total);
  if (!groups?.length) return <div>{scanControl}</div>;
  const shown = groups.slice(0, MAX_FILES);
  const editable = plan ? editableSmartRanges(groups) : null;
  const defaults = plan ? smartPartNames(file.name, plan) : defaultPartNames(file.name, mode, groups, options.mergeRanges === true);
  const naming = reviewPartNames(defaults, namesInput);
  const names = naming.names;
  const draft = review ?? (detected && proposedReview(detected));
  const omitted = draft ? draft.omit : [];
  const kept = (plan?.separators ?? []).filter((p) => !omitted.includes(p));
  const dividers = [["split.review.omit", omitted], ["split.review.keep", kept]] as const;
  const pageIndex = Number(cutPage) - 1;
  const canAdd = !!draft && Number.isInteger(pageIndex) && pageIndex > 0 && pageIndex < total && !draft.cuts.includes(pageIndex) && !omitted.includes(pageIndex);
  async function importNames(selected: File) {
    const request = ++namesImport.current;
    setNamesImportError("");
    if (selected.size > SPLIT_NAMES_MAX_BYTES) {
      setNamesImportError(t("ws.tooBig", { name: selected.name, mb: 1 }));
      return;
    }
    try {
      const value = await readSplitNames(selected);
      // A slower read mustn't replace newer typing or a newer file choice.
      if (request === namesImport.current) onNames(value);
    } catch {
      if (request === namesImport.current) setNamesImportError(t("ws.wrongType", { name: selected.name }));
    }
  }
  const savePlan = () => {
    if (naming.error) return;
    const report = [
      t("split.review.title"),
      t("split.review.input", { name: file.name }),
      ...(plan ? [t("split.review.signal", { why: t(`split.smart.why.${plan.signal}`) })] : []),
      ...dividers.filter(([, pages]) => pages.length).map(([key, pages]) => t(key, { list: runs(pages) })),
      "",
      ...groups.map((pages, i) => t("split.review.part", { n: i + 1, name: names[i], pages: runs(pages) })),
    ];
    const url = URL.createObjectURL(new Blob([report.join("\n"), "\n"], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${baseName(file.name)}-split-plan.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };
  return (
    <div>
      {scanControl}
      {smart && plan && draft && <section className="mt-3 rounded-xl border border-line bg-surface p-3 sm:p-4" data-smart-review>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">{t("split.review.title")}</h2>
            <div className="mt-1 space-y-1 text-[13px] text-muted" role="status">
              <p>{t("split.review.count", { n: plan.groups.length })}</p>
              {plan.signal === "qr" && <p>{t("split.smart.why.qr")}</p>}
              {dividers.filter(([, pages]) => pages.length).map(([key, pages]) => (
                <p key={key}>{t(key, { list: pages.length > 12 ? `${runs(pages.slice(0, 12))}, …` : runs(pages) })}</p>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {editable && <button type="button" className="btn btn-quiet btn-sm max-sm:min-h-11" disabled={qrBusy} onClick={() => { onQrReset(); setOptions((o) => ({ ...o, splitMode: "ranges", ranges: editable, mergeRanges: false })); }}>
              {t("split.review.edit")}
            </button>}
            <button type="button" className="btn btn-quiet btn-sm max-sm:min-h-11" onClick={savePlan} disabled={!!naming.error}>
              <Download size={15} aria-hidden /> {t("split.review.download")}
            </button>
          </div>
        </div>
        <details className="mt-3 border-t border-line pt-2">
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">{t("split.review.adjust")}</summary>
          <p className="mb-3 text-[13px] text-muted">{t("split.review.help")}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <h3 className="mb-1 text-[13px] font-semibold">{t("split.review.boundaries")}</h3>
              {draft.cuts.length > 0 && <ul className="mb-2 grid max-h-52 gap-1 overflow-y-auto">
                {[...draft.cuts].sort((a, b) => a - b).map((p) => (
                  <li key={p} className="flex items-center justify-between gap-2 rounded-md bg-surface-2 ps-2">
                    <span className="text-[13px]">{t("split.review.before", { n: p + 1 })}</span>
                    <button type="button" className="btn btn-quiet btn-sm min-h-11" aria-label={t("split.review.removeCut", { n: p + 1 })} onClick={() => onReview({ ...draft, cuts: draft.cuts.filter((x) => x !== p) })}>{t("split.review.remove")}</button>
                  </li>
                ))}
              </ul>}
              <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (canAdd) { onReview({ ...draft, cuts: [...draft.cuts, pageIndex] }); setCutPage(""); } }}>
                <label className="grid gap-1 text-[13px]">{t("split.review.newCut")}
                  <input className="field min-h-11 w-24" type="number" min={2} max={total} step={1} value={cutPage} onChange={(e) => setCutPage(e.target.value)} />
                </label>
                <button type="submit" className="btn btn-sm min-h-11" disabled={!canAdd}>{t("split.review.add")}</button>
              </form>
            </div>
            {plan.separators.length > 0 && <fieldset className="min-w-0">
              <legend className="mb-1 text-[13px] font-semibold">{t("split.review.dividers")}</legend>
              <div className="grid max-h-52 overflow-y-auto">
                {plan.separators.map((p) => <label key={p} className="flex min-h-11 cursor-pointer items-center gap-2 px-1 text-[13px]">
                  <input type="checkbox" className="h-4 w-4 accent-(--brand)" checked={!omitted.includes(p)} onChange={(e) => onReview({ ...draft, omit: e.target.checked ? omitted.filter((x) => x !== p) : [...omitted, p].sort((a, b) => a - b) })} />
                  {t("split.review.keepPage", { n: p + 1 })}
                </label>)}
              </div>
            </fieldset>}
          </div>
          {review && <button type="button" className="btn btn-quiet btn-sm mt-3 min-h-11" onClick={() => { onReview(null); setCutPage(""); }}>{t("split.review.reset")}</button>}
        </details>
      </section>}
      <details className="mt-3 rounded-xl border border-line bg-surface px-3 sm:px-4" data-split-names>
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">{t("split.names.title")}</summary>
        <div className="grid gap-3 pb-3">
          <label className="grid gap-1.5 text-[13px] font-medium">
            {t("split.names.label")}
            <textarea className="field min-h-24 resize-y" rows={4} dir="auto" value={namesInput} aria-describedby={namingId}
              aria-invalid={!!naming.error} onChange={(e) => { namesImport.current++; setNamesImportError(""); onNames(e.target.value); }} />
          </label>
          <label className="btn btn-quiet btn-sm min-h-11 w-fit cursor-pointer has-[:focus-visible]:outline-2">
            <input className="sr-only" type="file" accept=".txt,text/plain" data-split-name-import onChange={(e) => {
              const selected = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (selected) void importNames(selected);
            }} />
            <FileUp size={15} aria-hidden /> {t("ws.selectOne")} <span dir="ltr">(.txt)</span>
          </label>
          {namesImportError && <p role="alert" className="text-[13px] text-danger">{namesImportError}</p>}
          <p id={namingId} role="status" className={naming.error ? "text-[13px] text-danger" : "text-[13px] text-muted"}>
            {naming.error === "count" ? t("split.names.count", { want: groups.length, got: naming.supplied })
              : naming.error === "invalid" ? t("split.names.invalid") : t("split.names.help", { n: groups.length })}
          </p>
          <div className="max-h-64 overflow-auto rounded-lg border border-line">
            <table className="w-full table-fixed text-start text-[13px]">
              <thead className="bg-surface-2"><tr>
                <th scope="col" className="w-1/3 px-3 py-2 text-start">{t("split.names.pages")}</th>
                <th scope="col" className="px-3 py-2 text-start">{t("split.names.filename")}</th>
              </tr></thead>
              <tbody>{groups.map((pages, i) => <tr key={i} className="border-t border-line">
                <td className="break-words px-3 py-2 tabular">{runs(pages)}</td>
                <td className="break-words px-3 py-2" dir="auto">{names[i]}</td>
              </tr>)}</tbody>
            </table>
          </div>
          {!smart && <button type="button" className="btn btn-quiet btn-sm w-fit max-sm:min-h-11" disabled={!!naming.error} onClick={savePlan}>
            <Download size={15} aria-hidden /> {t("split.review.download")}
          </button>}
        </div>
      </details>
    <ol data-split-preview className="mt-4 flex max-h-[min(46svh,420px)] min-h-[140px] flex-wrap content-start gap-3 overflow-y-auto overscroll-contain pe-1" aria-hidden>
      {shown.map((pages, i) => {
        const hue = HUES[i % HUES.length];
        // Long parts: the first two pages, a gap, the last one.
        const thumbs: (number | null)[] = pages.length > 4 ? [pages[0], pages[1], null, pages[pages.length - 1]] : pages;
        const label = pages.every((p, k) => !k || p === pages[k - 1] + 1) ? rangeLabel(pages) : pages.length > 4 ? `${pages[0] + 1}, ${pages[1] + 1}, …, ${pages[pages.length - 1] + 1}` : pages.map((p) => p + 1).join(", ");
        return (
          <li key={i} data-split-part={i + 1} className="rounded-2xl border-2 p-2.5 [animation:card-in_500ms_var(--ease-spring)_backwards]"
            style={{ borderColor: `oklch(0.7 0.14 ${hue})`, background: `oklch(0.7 0.14 ${hue} / 0.08)`, animationDelay: `${Math.min(i, 8) * 40}ms` }}>
            <p className="mb-2 flex items-center gap-1.5 text-[12px] font-medium tabular">
              <span className="grid h-5 min-w-5 place-items-center rounded-full px-1 text-[12px] text-black" style={{ background: `oklch(0.78 0.13 ${hue})` }}>{i + 1}</span>
              <span className="text-muted">{label}</span>
              {(smart || naming.supplied > 0) && names[i] && <span className="max-w-[160px] truncate" title={names[i]}>{names[i]}</span>}
            </p>
            <div className="flex items-end gap-1.5">
              {thumbs.map((p, k) => p === null
                ? <span key={`gap${k}`} aria-hidden className="self-center px-0.5 text-muted">…</span>
                : <PdfThumb key={p} file={file} page={p} width={56} className="rounded-[3px]" />)}
            </div>
          </li>
        );
      })}
      {groups.length > MAX_FILES && (
        <li aria-hidden className="grid place-items-center rounded-2xl border-2 border-dashed border-line px-4 text-[13px] text-muted tabular">+{groups.length - MAX_FILES}</li>
      )}
    </ol>
    </div>
  );
}

// Merge PDF: finds pages that look the same as an earlier page (also across
// files), on request, and leaves them out through the "Pages from each file"
// lines, which stay visible and editable. Put back restores what was there.
export function MergeRepeats({ files, options, setOptions }: { files: File[]; options: Record<string, unknown>; setOptions: Dispatch<SetStateAction<Record<string, unknown>>> }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<{ n: number; total: number } | null>(null);
  const [found, setFound] = useState<{ files: File[]; repeats: { page: PageRef; of: PageRef }[]; counts: number[] } | null>(null);
  const [undo, setUndo] = useState<{ files: File[]; lines: string } | null>(null);
  const run = useRef(0);
  // A different list of files: what was found no longer fits it.
  const current = found?.files === files ? found : null;
  const applied = undo?.files === files ? undo : null;

  const find = async () => {
    const id = ++run.current;
    setFound(null);
    setUndo(null);
    try {
      const counts = await Promise.all(files.map((f) => pageCount(f)));
      const total = counts.reduce((a, b) => a + b, 0);
      const grids: { ref: PageRef; grid: Uint8Array }[] = [];
      const canvas = document.createElement("canvas");
      canvas.width = GRID_W;
      canvas.height = GRID_H;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      for (let fi = 0; fi < files.length; fi++) {
        for (let p = 0; p < counts[fi]; p++) {
          if (run.current !== id) return;
          setBusy({ n: grids.length + 1, total });
          const { url } = await thumbUrl(files[fi], p, GRID_W);
          const img = new Image();
          img.src = url;
          await img.decode();
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, GRID_W, GRID_H);
          ctx.drawImage(img, 0, 0, GRID_W, GRID_H);
          const px = ctx.getImageData(0, 0, GRID_W, GRID_H).data;
          const grid = new Uint8Array(GRID_W * GRID_H);
          for (let i = 0; i < grid.length; i++) grid[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
          grids.push({ ref: { file: fi, page: p }, grid });
        }
      }
      if (run.current === id) setFound({ files, repeats: findRepeats(grids), counts });
    } catch {
      if (run.current === id) setFound({ files, repeats: [], counts: [] });
    } finally {
      if (run.current === id) setBusy(null);
    }
  };

  useEffect(() => () => { run.current++; }, []);

  const drop = () => {
    if (!current) return;
    const before = String(options.mergePages ?? "");
    const lines = before.split(/\r?\n/);
    const base = current.counts.map((n, fi) => {
      const line = lines[fi]?.trim();
      if (!line || line.toLowerCase() === "all") return null;
      try { return parseRanges(line, n).flat(); } catch { return null; }
    });
    const out = linesWithout(current.counts, base, current.repeats.map((r) => r.page));
    setUndo({ files, lines: before });
    setOptions((o) => ({ ...o, mergePages: out.lines.join("\n") }));
  };
  const back = () => {
    if (!applied) return;
    setOptions((o) => ({ ...o, mergePages: applied.lines }));
    setUndo(null);
  };

  const whole = current ? current.counts.map((n, fi) => ({ n, fi })).filter(({ n, fi }) => n > 0 && current.repeats.filter((r) => r.page.file === fi).length === n).map(({ fi }) => fi + 1) : [];
  return (
    <div data-merge-repeats className="mt-4 rounded-xl border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-quiet btn-sm max-sm:min-h-11" disabled={!!busy} onClick={() => void find()}>{t("merge.dupes.find")}</button>
        <p role="status" className="min-w-0 flex-1 text-[13px] text-muted">
          {busy ? t("merge.dupes.reading", busy) : current ? (current.repeats.length ? t("merge.dupes.found", { n: current.repeats.length }) : t("merge.dupes.none")) : ""}
        </p>
        {current && current.repeats.length > 0 && (applied
          ? <button className="btn btn-quiet btn-sm max-sm:min-h-11" onClick={back}>{t("merge.dupes.undo")}</button>
          : <button className="btn btn-primary btn-sm max-sm:min-h-11" data-drop-repeats onClick={drop}>{t("merge.dupes.drop")}</button>)}
      </div>
      {current && current.repeats.length > 0 && (
        <ul className="mt-3 flex max-h-[132px] flex-wrap gap-2 overflow-y-auto overscroll-contain">
          {current.repeats.slice(0, 60).map((r) => (
            <li key={`${r.page.file}:${r.page.page}`} className="flex w-[72px] flex-col items-center gap-1" title={t("merge.dupes.of", { file: r.of.file + 1, page: r.of.page + 1 })}>
              <PdfThumb file={files[r.page.file]} page={r.page.page} width={48} className={`rounded-[3px] ${applied ? "opacity-40" : ""}`} />
              <span className="tabular text-[12px] text-muted">{r.page.file + 1}.{r.page.page + 1}</span>
            </li>
          ))}
        </ul>
      )}
      {current && whole.length > 0 && <p className="mt-2 text-[12px] text-muted">{t("merge.dupes.whole", { list: whole.join(", ") })}</p>}
    </div>
  );
}

// Splits only known once they run (size, bookmarks, blank pages, text): the same work on request,
// before any file is made.
export const COMPUTED_SPLITS = ["blank", "bookmarks", "text", "size"];
export function ComputedSplit({ file, options }: { file: File; options: Record<string, unknown> }) {
  const pm = usePanels();
  const [parts, setParts] = useState<{ name: string; pages: number[] }[] | null>(null);
  const [status, setStatus] = useState<"" | "busy" | "failed">("");
  const [limit, setLimit] = useState(MAX_FILES);
  async function preview() {
    setStatus("busy");
    try {
      const [{ previewSplit }, { splitOptions }] = await Promise.all([import("@/lib/pdf/organize"), import("@/lib/pdf/run")]);
      const found = await previewSplit(file, splitOptions(options));
      if (!found.length) throw new Error("no parts");
      setParts(found);
      setStatus("");
    } catch { setStatus("failed"); }
  }
  if (!parts) return (
    <div className="mt-3">
      <button type="button" data-plan-split className="btn btn-sm" disabled={status === "busy"} onClick={() => void preview()}>{pm("Preview filenames and pages")}</button>
      <p role="status" className="text-[13px] text-muted">{status === "busy" ? pm("Reading pages…") : status === "failed" ? pm("Could not find a split. Check the file and split settings.") : ""}</p>
    </div>
  );
  return (
    <ol data-split-preview className="mt-4 grid max-h-[min(46svh,420px)] gap-1.5 overflow-y-auto overscroll-contain text-[13px]">
      {parts.slice(0, limit).map(({ name, pages }, i) => (
        <li key={i} data-split-part={i + 1} className="flex justify-between gap-3 rounded-lg border border-line px-3 py-2">
          <span className="min-w-0 break-all" data-part-name>{name}</span><span className="shrink-0 text-muted tabular">{rangeLabel(pages)}</span>
        </li>
      ))}
      {parts.length > limit && <li><button type="button" className="btn btn-sm" onClick={() => setLimit((n) => n + MAX_FILES)}>{pm("Show more ({n} remaining)", { n: parts.length - limit })}</button></li>}
    </ol>
  );
}

export function MergePlan({files,options}:{files:File[];options:Record<string,unknown>}){
 const pm=usePanels();
 const [open,toggle]=useState(false);
 const [info,set]=useState<{files:File[];counts:number[]}|null>(null);
 const [limit,show]=useState(100);
 useEffect(()=>{
   if(!open)return;
   let live=true;
   Promise.all(files.map(f=>pageCount(f))).then(counts=>{if(live)set({files,counts})},()=>{if(live)set({files,counts:[]})});
   return ()=>{live=false};
 },[files,open]);
 function preview(){
  if(info?.files!==files)return pm("Reading page counts…");
  if(!info.counts.length)return pm("Could not open every input.");
  try{
    const rows=mergePlan(info.counts,options);
    return <>{options.mergeContents===true&&<p>{pm("Numbering starts after the generated contents.")}</p>}
     <ol className="max-h-60 overflow-auto">{rows.slice(0,limit).map(({file,page},i)=><li key={i}>{i+1} ← {file<0?pm("Blank page"):files[file].name+" · "+(page+1)}</li>)}</ol>
     {limit<rows.length&&<button type="button" className="btn btn-sm" onClick={()=>show(n=>n+100)}>{pm("Show more")}</button>}
    </>
  }catch{return pm("Check the page ranges.")}
 }
 return <details className="mt-3 text-sm" onToggle={e=>toggle(e.currentTarget.open)}><summary className="cursor-pointer">{pm("Preview merge order")}</summary>{open&&preview()}</details>
}
