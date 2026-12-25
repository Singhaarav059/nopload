"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useMemo, useRef, useState, ViewTransition } from "react";
import { autoDownload, setAutoDownload } from "@/lib/settings";
import { ArrowRight, Check, Copy, Download, FileArchive, RefreshCw, ShieldCheck, Server } from "lucide-react";
import { useI18n } from "../I18n";
import { ToolIcon } from "../ToolIcon";
import { PdfThumb } from "../PdfThumb";
import { ReportView } from "./ReportView";
import { ExportCheck } from "./ExportCheck";
import { PdfPages } from "./PdfPages";
import { ResultGallery } from "../ResultGallery";
import { handOff } from "@/lib/handoff";
import { humanSize, type Output } from "@/lib/pdf/common";
import { markdownToText } from "@/lib/ai/extractive";
import { TablePreview } from "./TablePreview";
import { OcrProof } from "./OcrProof";
import { CoffeeNudge } from "../Coffee";
import { CompareQuality } from "./CompareQuality";
import { blocksOf } from "@/lib/ai/format";
import { Blocks } from "./AnswerBlocks";
import { TOOLS, type Tool, type ToolId } from "@/lib/tools";
import type { RunEgress } from "@/lib/egress";

// What the results load on demand (the ZIP writer), for the offline warm-up
// (src/lib/offline.ts): the same import, so the same chunks.
export const prepareResults = () => import("@/lib/zipstream");

const NEXT: ToolId[] = ["compress", "merge", "split", "pageNumbers", "watermark", "protect", "sign", "organize", "rotate", "pdfToWord", "ocr", "edit"];
const AFTER_EDIT: ToolId[] = ["ocr", "redact", "forms", "sign"];

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function zipAll(outputs: Output[]) {
  const { zipBlob } = await prepareResults();
  // Text (Markdown, CSV, HTML) is deflated; PDFs and pictures are compressed already and are stored.
  return zipBlob(outputs.map((o) => ({ name: o.name, blob: o.blob, level: /\.(md|txt|csv|html?|json|xml|svg)$/i.test(o.name) ? 6 : 0 })));
}

// originals: the files the job was given (Compress compares its result with them).
export function Results({ tool, outputs, onReset, egress, originals,mergeOptions }: {mergeOptions?:Record<string,unknown>; tool: Tool; outputs: Output[]; onReset: () => void; egress?: RunEgress | null; originals?: File[] }) {
  const { t, href, locale } = useI18n();
  const [zipping, setZipping] = useState(false);
  // The files are too large together for one ZIP.
  const [zipTooLarge, setZipTooLarge] = useState(false);
  const pdfs = useMemo(()=>outputs.filter((o) => o.name.toLowerCase().endsWith(".pdf")),[outputs]);
  const first = outputs[0];
  // Summaries are read on the page; downloading is the user's choice.
  const summary = tool.id === "summarize";
  const overSplitLimit = tool.id === "split" ? outputs.filter(
    (o): o is Output & { splitLimit: number } => typeof o.splitLimit === "number" && Number.isFinite(o.splitLimit) && o.blob.size > o.splitLimit
  ) : [];
  // Human-readable size plus exact bytes: a rounded KB value can hide an overage.
  const splitSize = (bytes: number) => bytes >= 1024
    ? `${humanSize(bytes)} (${bytes.toLocaleString(locale, { maximumFractionDigits: 6 })} B)`
    : humanSize(bytes);

  // Focus moves to the heading, so keyboard and screen-reader users land on the result.
  const heading = useRef<HTMLHeadingElement>(null);
  // (No scroll with it: the result arrives in a view transition, and a scroll under it would jump.)
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  // The result arrives as a paper receipt printing out (bench.css .receipt: CSS only, instant with reduced motion).
  const box = useRef<HTMLDivElement>(null);

  // The download button's arrow drops into the tray on each click.
  const [drops, setDrops] = useState(0);
  // A proofread reading, saved again with its corrections.
  const [fixed, setFixed] = useState<Blob | null>(null);
  const checkedFiles=useMemo(()=>fixed?pdfs.map(x=>x===first?{...x,blob:fixed}:x):pdfs,[pdfs,first,fixed]);
  const saveZip = async () => {
    setZipping(true);
    setZipTooLarge(false);
    try {
      save(await zipAll(outputs), `${tool.slug}-${outputs.length}-files.zip`);
      setDrops((n) => n + 1);
    } catch (e) {
      const { ZipTooLargeError } = await prepareResults();
      if (!(e instanceof ZipTooLargeError)) throw e;
      setZipTooLarge(true);
    } finally {
      setZipping(false);
    }
  };
  // "Download automatically" (src/lib/settings.ts): several results save themselves as one zip,
  // once, as soon as they're shown. (A single file always starts downloading; see below.)
  const [auto, setAuto] = useState(() => autoDownload());
  const [autoDone, setAutoDone] = useState(false);
  const autoRan = useRef(false);
  const autoSave = useEffectEvent(() => {
    if (!autoDownload() || autoRan.current || outputs.length < 2) return;
    autoRan.current = true;
    void saveZip();
    setAutoDone(true);
  });
  useEffect(() => { const id = setTimeout(autoSave, 0); return () => clearTimeout(id); }, []);

  // Single file: start the download right away, like users expect.
  const autoSaved = useRef<Output[] | null>(null);
  useEffect(() => {
    if (autoSaved.current === outputs) return; // effects can run twice; download once
    autoSaved.current = outputs;
    // A reading with doubtful words waits for the proofread: the file saved is the corrected one.
    if (outputs.length === 1 && !outputs[0].note?.startsWith("notSmaller") && !summary && !outputs[0].proof) save(outputs[0].blob, outputs[0].name);
  }, [outputs, summary]);

  const next = useMemo(
    () => [...new Set(tool.id === "edit" ? [...AFTER_EDIT, ...NEXT] : NEXT)]
      .filter((id) => id !== tool.id).slice(0, 8).map((id) => TOOLS.find((x) => x.id === id)!),
    [tool.id],
  );

  // Compress: each file's sizes (a file kept as it was is the same size both
  // ways), and for a batch the totals, so one file that didn't shrink can't
  // stand for all of them.
  const sizes = outputs.map((o) => o.note?.startsWith("saved:") ? o.note.split(":").slice(1).map(Number) as [number, number]
    : o.note === "notSmaller" ? [o.blob.size, o.blob.size] as [number, number] : null);
  const sized = sizes.filter((x): x is [number, number] => !!x);
  const saved = sized.length && sized.some(([a, b]) => b < a)
    ? [0, sized.reduce((n, [a]) => n + a, 0), sized.reduce((n, [, b]) => n + b, 0)] : null;
  // Server AI wrote these (summary:cloud:<provider>, translate:cloud:<provider>):
  // "cloudflare" when the backup answered any of them. The page says "server
  // AI"; the privacy policy names the providers.
  const providers = outputs.flatMap((o) => (/^(summary|translate):cloud:/.test(o.note ?? "") ? [o.note!.split(":")[2]] : []));
  const cloud = providers.includes("cloudflare") ? "cloudflare" : providers.length ? "anthropic" : null;
  // Personal details swapped for placeholders before sending (src/lib/ai/scrub.ts): ":kept<n>".
  const kept = outputs.reduce((sum, o) => sum + Number(/:kept(\d+)/.exec(o.note ?? "")?.[1] ?? 0), 0);
  const pdfaLevel = outputs.find((o) => o.note?.startsWith("pdfaDowngraded:"))?.note?.split(":")[1];
  // Pages drawn at less than the chosen dpi (too big for the browser's canvas), and what failed.
  const lowerDpi = outputs.flatMap((o) => (o.note?.startsWith("lowerDpi:") ? [Number(o.note.slice(9))] : []));
  const skipped = outputs.flatMap((o) => o.skipped ?? []);
  // Compress to a size and the exam kit (src/lib/pdf/targetsize.ts, examkit.ts).
  const [kind, ...nums] = first?.note?.split(":") ?? [];
  const [n1, n2, n3, n4, n5] = nums.map(Number);
  const kb = (b: number) => `${(b / 1024).toFixed(1)} KB`;
  // Sanitize: what was taken out of any of the files (src/lib/pdf/structure.ts).
  // A count summed over a batch's outputs: "blankRemoved:3".
  const total = (prefix: string) => outputs.reduce((sum, o) => sum + (o.note?.startsWith(prefix) ? Number(o.note.slice(prefix.length)) || 0 : 0), 0);
  // Make PDF accessible's check (src/lib/pdf/a11yreport.ts), a11y:<passed>:<warnings>:<failed>
  // on each report; a batch's are added up.
  const a11yNotes = outputs.flatMap((o) => (o.note?.startsWith("a11y:") ? [o.note.split(":").slice(1).map(Number)] : []));
  const a11y = a11yNotes.length ? [0, 1, 2].map((k) => a11yNotes.reduce((n, x) => n + (x[k] || 0), 0)) : null;
  // Redact PDF: pages drawn as pictures (src/lib/pdf/security.ts), counted
  // from 1: "redactRaster:<pages left with no text>:<pages whose text stays>".
  // A page with no text left can go on to OCR PDF.
  const pictures = outputs.flatMap((o) => {
    if (!o.note?.startsWith("redactRaster:")) return [];
    const [bare = [], kept = []] = o.note.slice(13).split(":").map((s) => s.split(",").filter(Boolean).map(Number));
    return bare.length || kept.length ? [{ o, bare, kept }] : [];
  });
  const pageList = (ns: number[]) => {
    try {
      return new Intl.ListFormat(locale, { type: "conjunction" }).format(ns.map(String));
    } catch {
      return ns.join(", ");
    }
  };
  const ocrTool = TOOLS.find((x) => x.id === "ocr");
  const sanitized = outputs.some((o) => o.note?.startsWith("sanitized:"))
    ? [...new Set(outputs.flatMap((o) => (o.note?.startsWith("sanitized:") ? o.note.slice(10).split(",").filter(Boolean) : [])))]
    : null;

  return (
    <div ref={box} className="receipt mx-auto max-w-[760px] text-center" role="status">
      {/* Done: one tick, drawn in. */}
      <span data-badge className={`mx-auto grid place-items-center rounded-full bg-ink text-bg ${first?.proof ? "h-9 w-9" : "h-14 w-14"}`}>
        <Check size={24} strokeWidth={2.5} className="ink-check" />
      </span>
      <h2 ref={heading} tabIndex={-1} data-result className={`font-(family-name:--display-family) font-bold tracking-[-0.04em] outline-none ${first?.proof ? "mt-2 text-[1.4rem]" : "mt-5 text-[1.9rem]"}`}>
        {summary ? t(outputs.length > 1 ? "res.summaryTitlePlural" : "res.summaryTitle") : outputs.length > 1 ? t("res.doneTitlePlural") : t("res.doneTitle")}
      </h2>
      {overSplitLimit.length > 0 && (
        <div data-split-oversize className="mx-auto mt-3 max-w-[520px] rounded-lg border border-line bg-surface-2 p-3 text-start text-[14px] text-ink-2">
          <p className="font-medium">{t("res.splitOverLimit")}</p>
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
            {overSplitLimit.map((o, i) => (
              <li key={i} data-split-size={o.blob.size} data-split-limit={o.splitLimit} className="flex flex-wrap items-baseline gap-x-2">
                <bdi className="break-all font-medium">{o.name}</bdi>
                <span className="tabular">{t("res.splitOverLimitSizes", { size: splitSize(o.blob.size), limit: splitSize(o.splitLimit) })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {saved && (
        <p className="tabular mt-2 text-[15px] text-ink-2" data-saved>
          {t("res.saved", { pct: Math.round((1 - saved[2] / saved[1]) * 100), from: humanSize(saved[1]), to: humanSize(saved[2]) })}
        </p>
      )}
      {saved && <Shrink ratio={saved[2] / saved[1]} />}
      {kind === "target" && (
        <p className="tabular mt-2 text-[15px] text-ink-2">
          {t("res.target", { to: kb(n3), target: kb(n1), from: humanSize(n2) })}
          {n5 === 1 && ` ${t("res.targetGray")}`}
          {n4 < 100 && ` ${t("res.targetLowDpi", { dpi: n4 })}`}
        </p>
      )}
      {kind === "targetRaster" && (
        <p className="tabular mt-2 text-[15px] text-ink-2">
          {t("res.target", { to: kb(n3), target: kb(n1), from: humanSize(n2) })} {t("res.targetRaster", { dpi: n4 })}
          {n5 === 1 && ` ${t("res.targetGray")}`}
        </p>
      )}
      {kind === "targetMissedRaster" && <p className="tabular mt-2 text-[15px] text-ink-2">{t("res.targetMissedRaster", { to: kb(n3), target: kb(n1), from: humanSize(n2) })}</p>}
      {kind === "targetMissed" && <p className="tabular mt-2 text-[15px] text-ink-2">{t("res.targetMissed", { to: kb(n3), target: kb(n1), from: humanSize(n2) })}</p>}
      {kind === "underTarget" && <p className="tabular mt-2 text-[15px] text-muted">{t("res.underTarget", { size: kb(n2), target: kb(n1) })}</p>}
      {kind === "exam" && (
        <p className="tabular mt-2 text-[15px] text-ink-2">
          {t(nums[0] === "tooBig" ? "res.examTooBig" : "res.exam", { w: n2, h: n3, size: kb(n4), min: n5, max: Number(nums[5]) })}
          {nums[0] === "padded" && ` ${t("res.examPadded", { min: n5 })}`}
        </p>
      )}
      {sized.length > 0 && sized.every(([a, b]) => a === b) && <p className="mt-2 text-[15px] text-muted">{t(outputs.length > 1 ? "res.notSmallerAll" : "res.notSmaller")}</p>}
      {first?.note?.startsWith("textFallback:") && <p className="mt-2 text-[15px] text-muted">{t("res.textFallback", { fonts: first.note.slice(13) })}</p>}
      {first?.note === "rebuilt" && <p className="mt-2 text-[15px] text-muted">{t("res.rebuilt")}</p>}
      {kind === "bookmarks" && <p className="mt-2 text-[15px] text-ink-2">{n1 ? t("res.bookmarks", { n: n1 }) : t("res.bookmarksNone")}</p>}
      {outputs.some((o) => o.note?.startsWith("blank")) && (
        <p className="mt-2 text-[15px] text-ink-2">
          {total("blankRemoved:") ? t("res.blankRemoved", { n: total("blankRemoved:") }) : t("res.blankNone")}
        </p>
      )}
      {kind === "tagged" && (
        <p className="mt-2 text-[15px] text-ink-2">
          {t("res.tagged", { n: n1 })}{n2 > 0 && <> {t("res.taggedFigures", { n: n2 })}</>}
        </p>
      )}
      {first?.note === "tagKept" && <p className="mt-2 text-[15px] text-ink-2">{t("res.tagKept")}</p>}
      {a11y && <p className="tabular mt-2 text-[15px] text-ink-2" data-a11y>{t("res.a11y", { passed: a11y[0], warnings: a11y[1], failed: a11y[2] })}</p>}
      {outputs.some((o) => o.note?.startsWith("cleaned:")) && (
        <p className="mt-2 text-[15px] text-ink-2">{total("cleaned:") ? t("res.cleaned", { n: total("cleaned:") }) : t("res.cleanedNone")}</p>
      )}
      {total("grayPartial:") > 0 && <p className="mt-2 text-[15px] text-muted">{t("res.grayPartial", { n: total("grayPartial:") })}</p>}
      {kind === "attached" && <p className="mt-2 text-[15px] text-ink-2">{t("res.attached", { n: n1 })}</p>}
      {sanitized && (
        <p className="mt-2 text-[15px] text-ink-2">
          {sanitized.length ? t("res.sanitized", { list: sanitized.map((k) => t(`res.sanitized.${k}`)).join(", ") }) : t("res.sanitizedNone")}
        </p>
      )}
      {first?.note?.startsWith("translate:") && (
        <p className="mt-2 text-[15px] text-muted">
          {t("res.translateServer")}
        </p>
      )}
      {first?.note?.startsWith("totals:") && (() => {
        const [, n, bad] = first.note!.split(";")[0].split(":").map(Number);
        return <p className={`mt-2 text-[15px] ${bad ? "font-medium text-danger" : "text-ink-2"}`} data-totals={bad ? "bad" : "ok"}>{t(bad ? "res.totalsBad" : "res.totalsOk", { n, bad })}</p>;
      })()}
      {(() => {
        // A statement's proof in one line: opening + in − out against the closing balance.
        const part = first?.note?.split(";").find((p) => p.startsWith("stmt:"));
        if (!part) return null;
        if (part === "stmt:none") return <p className="mt-2 text-[15px] text-muted" data-statement="none">{t("res.stmtNone")}</p>;
        const [opening, moneyIn, moneyOut, closing, ok] = part.split(":").slice(1).map(Number);
        const f = (v: number) => v.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return (
          <p className={`mt-2 text-[15px] ${ok ? "text-ink-2" : "font-medium text-danger"}`} data-statement={ok ? "ok" : "bad"}>
            {t(ok ? "res.stmtOk" : "res.stmtBad", { opening: f(opening), in: f(moneyIn), out: f(moneyOut), closing: f(closing) })}
          </p>
        );
      })()}
      {first?.note?.startsWith("stmts:") && (() => {
        // Several statements in one workbook: whether they add up and chain.
        const [n, gaps, off, dup] = first.note!.split(":").slice(1).map(Number);
        return (
          <>
            <p className={`mt-2 text-[15px] ${gaps || off ? "font-medium text-danger" : "text-ink-2"}`} data-statements={gaps || off ? "bad" : "ok"}>
              {t(gaps || off ? "res.stmtsBad" : "res.stmtsOk", { n, off, gaps })}
            </p>
            {dup > 0 && <p className="mt-1 text-[15px] text-muted">{t("res.stmtsDup", { n: dup })}</p>}
          </>
        );
      })()}
      {first?.note?.startsWith("ocrRead:") && (() => {
        // Several files: added up.
        const read = outputs.map((o) => o.note?.startsWith("ocrRead:") ? o.note.split(":").slice(1).map(Number) : [0, 0, 0]);
        const [pages, total, words] = [0, 1, 2].map((k) => read.reduce((n, r) => n + (r[k] || 0), 0));
        return <p className="tabular mt-2 text-[15px] text-ink-2" data-ocr-read={words}>{t("res.ocrRead", { pages, total, words: words.toLocaleString(locale) })}</p>;
      })()}
      {first?.note === "ocrNone" && <p className="mt-2 text-[15px] text-muted">{t("res.ocrNone")}</p>}
      {first?.note === "ocrDoubtful" && <p className="mt-2 text-[15px] text-muted">{t("res.ocrDoubtful")}</p>}
      {first?.note === "ocrUsed" && <p className="mt-2 text-[15px] text-muted">{t("res.ocrUsed")}</p>}
      {first?.note === "ocrSkipped" && <p className="mt-2 text-[15px] text-muted">{t("res.ocrSkipped")}</p>}
      {outputs.some((o) => o.note === "officeTruncated") && <p className="mt-2 text-[15px] text-muted">{t("res.officeTruncated", { n: "5,000" })}</p>}
      {lowerDpi.length > 0 && <p className="mt-2 text-[15px] text-muted">{t("res.lowerDpi", { dpi: Math.min(...lowerDpi) })}</p>}
      {pictures.map(({ o, bare, kept }) => (
        <div key={o.name} data-redact-pictures={`${bare.join(",")}:${kept.join(",")}`}>
          {bare.length > 0 && (
            <p className="mt-2 text-[15px] text-muted">
              {outputs.length > 1 && `${o.name}: `}
              {bare.length > 1 ? t("res.redactPictureMany", { list: pageList(bare) }) : t("res.redactPictureOne", { page: bare[0] })}
              {ocrTool && (
                <>
                  {" "}
                  <Link href={href(`/${ocrTool.slug}`)} data-redact-ocr className="whitespace-nowrap font-medium text-ink underline underline-offset-2"
                    onClick={() => handOff([new File([o.blob], o.name, { type: "application/pdf" })])}>
                    {t("tool.ocr.name")}<ArrowRight size={14} aria-hidden className="ms-0.5 inline rtl:rotate-180" />
                  </Link>
                </>
              )}
            </p>
          )}
          {kept.length > 0 && (
            <p className="mt-2 text-[15px] text-muted">
              {outputs.length > 1 && `${o.name}: `}
              {kept.length > 1 ? t("res.redactPictureKeptMany", { list: pageList(kept) }) : t("res.redactPictureKeptOne", { page: kept[0] })}
            </p>
          )}
        </div>
      ))}
      {skipped.length > 0 && (
        <p className="mt-2 text-[15px] text-muted">
          {t("res.skipped", { list: skipped.map((x) => (x.page ? t("res.skippedPage", { file: x.file, n: x.page }) : x.file)).join("; ") })}
        </p>
      )}
      {outputs.some((o) => o.unrestricted) && <p className="mt-2 text-[15px] text-muted">{t("res.unrestricted")}</p>}
      {pdfaLevel && <p className="mt-2 text-[15px] text-muted">{t("res.pdfaDowngraded", { level: pdfaLevel })}</p>}
      {summary && (
        <p className="mt-2 text-[15px] text-muted">
          {t("res.summaryServer")}
          {/* Part of a long document: what the summary rests on. */}
          {outputs.some((o) => o.note?.includes(":truncated")) && <> {t("res.summaryTruncated")}</>}
        </p>
      )}
      <p className="mt-2 flex items-center justify-center gap-1.5 text-[13px] text-muted">
        {tool.runtime === "browser" && !cloud ? <ShieldCheck size={14} strokeWidth={1.75} /> : <Server size={14} strokeWidth={1.75} />}
        {cloud ? t("ws.processedServerAi") : tool.runtime === "browser" ? t("ws.processedLocally") : t("ws.processedServer")}
      </p>
      {cloud && kept > 0 && <p className="tabular mt-1 text-[13px] text-muted" data-kept={kept}>{t("res.kept", { n: kept })}</p>}
      {/* Not a claim: what your browser counted while this ran (src/lib/egress.ts). Uploads need the service worker. */}
      {egress && (
        <p className="tabular mt-1 text-[13px] text-muted" data-run-egress data-sent={egress.sent} data-offsite={egress.offsite} data-offline={egress.offline || undefined}>
          {egress.worker
            ? egress.sent === 0 && egress.offsite === 0 ? t("res.runZero") : t("res.runSent", { size: humanSize(egress.sent) })
            : egress.offsite === 0 ? t("res.runNoSitesPage") : t("res.runSitesPage", { n: egress.offsite })}
          {egress.worker && egress.offsite > 0 && ` ${t("res.runOffsite", { n: egress.offsite })}`}
          {egress.offline && ` ${t("res.runOffline")}`}
        </p>
      )}

      {first?.proof && outputs.length === 1 && (
        <OcrProof proof={first.proof} file={first.blob} onFixed={(blob) => { setFixed(blob); save(blob, first.name); setDrops((n) => n + 1); }} />
      )}
      {pdfs.length === 1 && outputs.length === 1 && !first?.proof && (
        <div data-sheet className="mt-6 flex justify-center">
          <PdfThumb file={pdfs[0].blob} page={0} width={150} className="rounded-sm shadow-lift" />
        </div>
      )}
      {pdfs.length > 0 && <ExportCheck repair={tool.id==="repair"} mergeOptions={mergeOptions} key={fixed?"corrected":"initial"} outputs={checkedFiles} originals={originals} />}
      {pdfs.length === 1 && outputs.length === 1 && !first?.proof && <PdfPages file={pdfs[0].blob} />}
      {first?.table && <TablePreview table={first.table} />}

      {summary && outputs.map((o, i) => <Summary key={i} output={o} named={outputs.length > 1} />)}
      <ReportView outputs={outputs} />

      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        {summary && outputs.length === 1 ? null : outputs.length === 1 ? (
          <ViewTransition name="ws-act" share="m-morph" default="none">
            <button className="btn btn-primary btn-lg" onClick={() => { save(fixed ?? first.blob, first.name); setDrops((n) => n + 1); }}>
              <Download key={drops} size={20} className={drops ? "dl-drop" : ""} /> {t("res.download")}
            </button>
          </ViewTransition>
        ) : (
          <ViewTransition name="ws-act" share="m-morph" default="none">
            <button className="btn btn-primary btn-lg" disabled={zipping} onClick={saveZip}>
              <FileArchive key={drops} size={20} className={drops ? "dl-drop" : ""} /> {t("res.downloadAll")}
            </button>
          </ViewTransition>
        )}
        <button className="btn btn-quiet btn-lg" onClick={onReset}><RefreshCw size={18} /> {t("res.startOver")}</button>
      </div>
      {outputs.length > 1 && (
        <div className="mt-3 flex flex-col items-center gap-1 text-[13px] text-muted">
          {autoDone && <p data-auto-downloaded>{t("res.autoDone")}</p>}
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={auto} data-auto-download onChange={(e) => { setAuto(e.target.checked); setAutoDownload(e.target.checked); }} />
            {t("res.autoDownload")}
          </label>
        </div>
      )}
      {zipTooLarge && <p role="alert" className="mx-auto mt-3 max-w-[520px] text-[14px] text-danger">{t("res.zipTooLarge")}</p>}
      {/* Under the buttons, so opening it doesn't push Download away. */}
      {tool.id === "compress" && pdfs.length === 1 && outputs.length === 1 && originals?.length === 1 && <CompareQuality before={originals[0]} after={pdfs[0].blob} />}

      {outputs.length > 1 && !summary && (
        <div className="mx-auto mt-6 max-w-[980px] rounded-xl border border-line bg-surface p-4 text-start">
          <ResultGallery items={outputs.map((o, i) => ({ name: o.name, blob: o.blob, detail: sizes[i] ? (sizes[i]![1] < sizes[i]![0] ? t("res.fileSaved", { pct: Math.round((1 - sizes[i]![1] / sizes[i]![0]) * 100) }) : t("res.fileKept")) : undefined }))} zipName={`${tool.slug}-${outputs.length}-files.zip`} tool={tool.slug} />
        </div>
      )}

      {pdfs.length > 0 && (
        <div className="ws-next">
          <p className="ws-next-label">{t("res.continue")}</p>
          <div className="ws-next-grid">
            {next.map((n) => (
              <Link
                key={n.id}
                href={href(`/${n.slug}`)}
                onClick={() => handOff(checkedFiles.map((o) => new File([o.blob], o.name, { type: "application/pdf" })))}
                className="desk-opt"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <ToolIcon tool={n} size={26} />
                  <span className="truncate">{t(`tool.${n.id}.name`)}</span>
                </span>
                <ArrowRight size={15} aria-hidden className="desk-opt-go rtl:rotate-180" />
              </Link>
            ))}
          </div>
        </div>
      )}
      <CoffeeNudge />
    </div>
  );
}

// One summary, readable on the page, to copy or save as Markdown or text.
function Summary({ output, named }: { output: Output; named: boolean }) {
  const { t } = useI18n();
  const [parsed, setParsed] = useState<{ blob: Blob; md: string | null } | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    const blob = output.blob;
    blob.text().then((md) => { if (live) setParsed({ blob, md }); }, () => { if (live) setParsed({ blob, md: null }); });
    return () => {
      live = false;
    };
  }, [output.blob]);
  const current = parsed?.blob === output.blob ? parsed : null;
  const md = current?.md ?? "";
  const readable = current?.md != null;
  const text = useMemo(() => markdownToText(md), [md]);
  const blocks = useMemo(() => blocksOf(md, []), [md]);
  const base = output.name.replace(/\.md$/i, "");
  return (
    <section className="mx-auto mt-6 max-w-[640px] rounded-xl border border-line bg-surface text-start">
      {named && <h3 className="truncate border-b border-line px-4 py-2.5 text-[14px] font-medium">{base}</h3>}
      <div data-summary aria-busy={!current} className="max-h-[60dvh] overflow-auto overscroll-contain px-5 py-4 text-[15px] leading-relaxed [overflow-wrap:anywhere]">
        {!current ? <p className="text-muted">{t("ws.processing")}</p> : readable ? <Blocks blocks={blocks} /> : <p role="alert">{t("res.error")}</p>}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-line px-4 py-2.5">
        <button className="btn btn-quiet" disabled={!readable} onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            /* clipboard blocked: the text can still be selected */
          }
        }}>
          {copied ? <Check size={17} /> : <Copy size={17} />} <span aria-live="polite">{t(copied ? "res.copied" : "res.copy")}</span>
        </button>
        <button className="btn btn-quiet" onClick={() => save(output.blob, output.name)}><Download size={17} /> {t("res.downloadMd")}</button>
        <button className="btn btn-quiet" disabled={!readable} onClick={() => save(new Blob([text + "\n"], { type: "text/plain" }), `${base}.txt`)}><Download size={17} /> {t("res.downloadTxt")}</button>
      </div>
    </section>
  );
}

// Compress: the file's size as a bar that shrinks from what it was to what it
// is now, once the result is in. The sentence above says the same in words.
function Shrink({ ratio }: { ratio: number }) {
  const [now, setNow] = useState(1);
  useEffect(() => {
    const id = requestAnimationFrame(() => setNow(Math.max(0.02, ratio)));
    return () => cancelAnimationFrame(id);
  }, [ratio]);
  return (
    <div aria-hidden data-shrink className="mx-auto mt-3 h-2.5 w-full max-w-[320px] overflow-hidden rounded-full bg-surface-2">
      <div className="shrink-bar h-full rounded-full bg-ink" style={{ width: `${now * 100}%` }} />
    </div>
  );
}
