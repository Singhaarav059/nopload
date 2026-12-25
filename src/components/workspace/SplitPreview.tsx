"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { PdfThumb } from "../PdfThumb";
import { useI18n } from "../I18n";
import {mergePlan} from "@/lib/pdf/merge-plan";
import { useSmartPlan } from "./splitHints";
import { pageCount, thumbUrl } from "@/lib/pdf/thumbs";
import { baseName, parseRanges } from "@/lib/pdf/common";
import { fileNames, rangeLabel, rangesGroups } from "@/lib/pdf/split-plan";
import { GRID_H, GRID_W, findRepeats, linesWithout, type PageRef } from "@/lib/pdf/pagehash";

// Split PDF: the pages as they will be cut, one coloured box per file the
// split makes, its number and pages on the box. Updates as the options
// change. Expensive content or size checks run only on request.
// "Where the document changes" shows its parts once the text is read, each
// named by what it starts with. That line also reads the files out, so the
// drawing is hidden from screen readers. The list scrolls, so the options
// and the action stay on screen.
const HUES = [24, 205, 145, 280, 330, 60, 175, 250];
const MAX_FILES = 24;

export function SplitPreview({ file, options }: { file: File; options: Record<string, unknown> }) {
  return <SplitParts key={JSON.stringify(options)} file={file} options={options} />;
}

function SplitParts({ file, options }: { file: File; options: Record<string, unknown> }) {
  const [computed, setComputed] = useState<{name:string; pages:number[]}[]>();
  const [status, setStatus] = useState("");
  const [limit,expand]=useState(MAX_FILES);
  const [total, setTotal] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    pageCount(file).then((n) => live && setTotal(n)).catch(() => {});
    return () => {
      live = false;
    };
  }, [file]);
  const smart = options.splitMode === "smart";
  const plan = useSmartPlan(file, smart, options.dropBlank === false);
  if (!total || total < 2) return null;
  if (!computed && ["blank","bookmarks","text","size"].includes(String(options.splitMode))) {
    return <div className="mt-3">
      <button type="button" data-plan-split className="btn btn-sm" disabled={status==="Reading pages…"} onClick={async()=>{
        setStatus("Reading pages…");
        try {
          const [{previewSplit},{splitOptions}]=await Promise.all([import("@/lib/pdf/organize"),import("@/lib/pdf/run")]);
          const result=await previewSplit(file,splitOptions(options));
          if (!result.length) throw Error();
          setComputed(result);
        } catch {
          setStatus("Could not find a split. Check the file and split settings.");
        }
      }}>Preview filenames and pages</button>
      <p role="status">{status}</p>
    </div>;
  }
  const groups = computed?.map(part=>part.pages) ?? (smart ? plan?.groups : rangesGroups(options, total));
  if (!groups?.length) return null;
  const stem = baseName(file.name);
  const names = computed?.map(part=>part.name) ?? (smart && plan ? fileNames(plan.names) : []);
  const shown = groups.slice(0, limit);
  return (
    <ol data-split-preview className="mt-4 flex max-h-[min(46svh,420px)] min-h-[140px] flex-wrap content-start gap-3 overflow-y-auto overscroll-contain pe-1">
      {shown.map((pages, i) => {
        const filename = options.splitMode==="ranges" && options.mergeRanges ? stem+"-pages.pdf"
          : options.splitMode==="oddeven" ? stem+(i===0?"-odd-pages.pdf":"-even-pages.pdf")
          : names[i] ? (options.prefix ? stem+"-" : "")+names[i] : stem+"-"+rangeLabel(pages)+".pdf";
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
              <span className="max-w-[175px] break-all" data-part-name>{filename}</span>
            </p>
            <div className="flex items-end gap-1.5">
              {thumbs.map((p, k) => p === null
                ? <span key={`gap${k}`} aria-hidden className="self-center px-0.5 text-muted">…</span>
                : <PdfThumb key={p} file={file} page={p} width={56} className="rounded-[3px]" />)}
            </div>
          </li>
        );
      })}
      {groups.length > limit && (
        <li><button type="button" className="btn btn-sm" onClick={()=>expand(n=>n+MAX_FILES)}>Show more ({groups.length-limit} remaining)</button></li>
      )}
    </ol>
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

export function MergePlan({files,options}:{files:File[];options:Record<string,unknown>}){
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
  if(info?.files!==files)return "Reading page counts…";
  if(!info.counts.length)return "Could not open every input.";
  try{
    const rows=mergePlan(info.counts,options);
    return <>{options.mergeContents===true&&<p>Numbering starts after the generated contents.</p>}
     <ol className="max-h-60 overflow-auto">{rows.slice(0,limit).map(({file,page},i)=><li key={i}>{i+1} ← {file<0?"Blank":files[file].name+" · "+(page+1)}</li>)}</ol>
     {limit<rows.length&&<button type="button" className="btn btn-sm" onClick={()=>show(n=>n+100)}>Show more</button>}
    </>
  }catch{return "Check the page ranges."}
 }
 return <details className="mt-3 text-sm" onToggle={e=>toggle(e.currentTarget.open)}><summary className="cursor-pointer">Preview merge order</summary>{open&&preview()}</details>
}
