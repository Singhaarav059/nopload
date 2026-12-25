import { LIGHT_OFFICE, optionVisible, toolById, type ToolId } from "../tools";
import { baseName, type Output, type Progress, type Skipped } from "./common";
import { forFile, PdfError, ServerError, toPdfError } from "./errors";
import { STATIC } from "../mode";
import type { Say } from "./compare-export";

type Opts = Record<string, unknown>;
const s = (v: unknown) => String(v ?? "");
const b = (v: unknown) => Boolean(v);
const n = (v: unknown) => Number(v);
export function splitOptions(o: Opts, prefix = false) {
  return {
    splitMode: s(o.splitMode), ranges: s(o.ranges), every: n(o.every), mergeRanges: b(o.mergeRanges),
    ...(o.maxSize === undefined ? { maxMb: n(o.maxMb) } : { maxSize: n(o.maxSize), sizeUnit: s(o.sizeUnit) }),
    allowCompression: b(o.allowCompression), bookmarkLevel: n(o.bookmarkLevel), prefix,
    parts: n(o.splitParts), counts: s(o.splitCounts), dropBlank: o.dropBlank === undefined ? true : b(o.dropBlank),
    smartReview: prefix ? undefined : o.smartReview,
    qrStarts: prefix ? undefined : o[QR_SPLIT_STARTS_OPTION],
    outputNames: !prefix && typeof o.splitOutputNames === "string" ? o.splitOutputNames : undefined,
    textPattern: s(o.splitText), textNames: o.splitTextNames === undefined ? true : b(o.splitTextNames),
  };
}
// A paper option's value: a size by name, or "custom" as "<w>x<h>mm" from
// pageWidth and pageHeight (src/lib/pdf/impose.ts paperSize).
const paper = (o: Opts, key: string) => o[key] === "custom" ? `${n(o.pageWidth) || 210}x${n(o.pageHeight) || 297}mm` : s(o[key]);

// A PDF with no pages has nothing to convert: say so, instead of making an
// empty document or failing with a puzzling error. When pdf.js can't open it
// (a password, damage) this says nothing, and the tool reports that itself.
async function needPages(file: Blob, name: string) {
  const { openPdf, closePdf } = await import("./common");
  let pages: number | null = null;
  try {
    const doc = await openPdf(await file.arrayBuffer());
    pages = doc.numPages;
    await closePdf(doc);
  } catch {
    /* the tool reports it */
  }
  if (pages === 0) throw new PdfError("no_pages", name);
}

// Runs the per-file loop for tools that take several files and treat each alone.
// A failure names the file it happened on. In a batch, a file that fails is
// left out and listed in the first result's `skipped`, and the batch fails
// only when every file does; `strict` fails it on the first (Office's
// Automatic, which then prints the whole batch instead). Cancelling (`signal`)
// always stops it.
// `track` hears each file start, finish or fail, for a per-file list.
async function perFile(files: File[], progress: Progress | undefined, fn: (f: File, p: Progress) => Promise<Output[]>, signal?: AbortSignal, strict = false, track?: Track) {
  const out: Output[] = [];
  const skipped: Skipped[] = [];
  let first: unknown;
  for (let i = 0; i < files.length; i++) {
    signal?.throwIfAborted();
    track?.(i, "work");
    try {
      out.push(...(await forFile(files[i], () => fn(files[i], (d, t) => progress?.(i + d / Math.max(1, t), files.length)))));
      track?.(i, "done");
    } catch (e) {
      if (signal?.aborted) throw signal.reason;
      track?.(i, "fail");
      if (strict || files.length === 1) throw e;
      first ??= e;
      skipped.push({ file: files[i].name, code: toPdfError(e, files[i].name).code });
    }
    progress?.(i + 1, files.length);
  }
  if (!out.length && first) throw first;
  if (skipped.length) out[0] = { ...out[0], skipped: [...skipped, ...(out[0].skipped ?? [])] };
  return out;
}

// Auto-OCR for the conversions from PDF: scanned pages get a text layer
// first (ocr.ts), so the conversion has their words; the result notes it.
// Missing "ocr" (a job saved before it existed) counts as automatic.
// If OCR fails (offline, its engine not cached yet), the file is converted
// as it is, and the result says scanned pages weren't read.
async function withOcr(f: File, o: Opts, p: Progress, convert: (f: File, p: Progress) => Promise<Output[]>, signal?: AbortSignal) {
  if (o.ocr === "off") return convert(f, p);
  let scan: Awaited<ReturnType<typeof import("./ocr").autoOcr>>;
  try {
    const { autoOcr } = await import("./ocr");
    scan = await autoOcr(f, { ocrLang: s(o.ocrLang) }, (d, t) => p(d / Math.max(1, t) / 2, 1), signal);
  } catch {
    if (signal?.aborted) throw signal.reason;
    return (await convert(f, p)).map((x) => ({ ...x, note: x.note ?? "ocrSkipped" }));
  }
  if (!scan.pages) return convert(f, p);
  const out = await convert(scan.file, (d, t) => p(0.5 + d / Math.max(1, t) / 2, 1));
  return out.map((x) => ({ ...x, note: x.note ?? scan.note }));
}

// `index`: the exhibit index's title and column headings (Add page numbers).
// `say` and `locale`: the page's language, for words a tool writes into a
// file (Make PDF accessible's report); without them it is English.
export type Labels = { page: string; pageOf: string; nOf: string; index?: { title: string; file: string; numbers: string; pages: string }; say?: Say; locale?: string };
export type FileState = "wait" | "work" | "done" | "fail";
export type Track = (index: number, state: FileState) => void;

// `signal` cancels the run: the engines it started stop (workers are
// terminated, renders cancelled, documents closed) and runTool rejects with its reason.
export const QR_SPLIT_STARTS_OPTION = "qrStarts" as const;

export async function runTool(id: ToolId, files: File[], o: Opts, progress?: Progress, labels?: Labels, signal?: AbortSignal, track?: Track): Promise<Output[]> {
  const each = (list: File[], p: Progress | undefined, fn: (f: File, p: Progress) => Promise<Output[]>, sig?: AbortSignal, strict = false) =>
    perFile(list, p, fn, sig, strict, track);
  switch (id) {
    case "merge": {
      const { merge } = await import("./organize");
      return merge(files, { bookmarks: b(o.bookmarks), duplex: b(o.mergeDuplex), separator: b(o.mergeSeparator), ranges: s(o.mergePages).split(/\r?\n/), firstPages: b(o.mergeFirstPages), turns: s(o.mergeTurns).split(",").map(Number), contents: b(o.mergeContents) ? (s(o.mergeContentsFrom) === "bookmarks" ? "bookmarks" : "names") : undefined, contentsTitle: labels?.say?.("merge.contentsTitle") }, progress);
    }
    case "split": {
      const { split } = await import("./organize");
      // Each file is split the same way; a file the ranges don't fit is listed as skipped.
      const opts = splitOptions(o, files.length > 1);
      if (files.length === 1) return split(files[0], opts, progress);
      return each(files, progress, (f, p) => split(f, opts, p), signal);
    }
    case "rotate": {
      const { rotateAll } = await import("./organize");
      return each(files, progress, (f) => rotateAll(f, n(o.angle)), signal);
    }
    case "compress": {
      // A size to reach (KB of 1,024 bytes), or a level.
      const kb = o.targetKb === "custom" ? n(o.customKb) : n(o.targetKb);
      const strip = { meta: b(o.stripMeta), files: b(o.stripFiles) };
      if (kb > 0) {
        const { compressToSize } = await import("./targetsize");
        return each(files, progress, (f, p) => compressToSize(f, { targetBytes: kb * 1024, gray: b(o.allowGray), raster: b(o.allowRaster), strip }, p, signal), signal);
      }
      const { compress } = await import("./optimize");
      return each(files, progress, (f, p) => compress(f, { level: s(o.level), dpi: n(o.imageDpi), quality: n(o.imageQuality), gray: b(o.compressGray), strip, perImage: files.length === 1 ? (o.imagePlan as Record<string, "keep" | "medium" | "strong"> | undefined) : undefined }, p, signal), signal);
    }
    case "examKit": {
      const { examKit, examSpec } = await import("./examkit");
      const spec = examSpec({ preset: s(o.examPreset), w: n(o.examWidth), h: n(o.examHeight), minKb: n(o.examMinKb), maxKb: n(o.examMaxKb) });
      return examKit(files, { spec, fit: o.examFit === "pad" ? "pad" : "crop", gray: b(o.examGray), anchor: s(o.examAnchor) || undefined, dpi: s(o.examDpi) === "none" ? undefined : n(o.examDpi) || undefined, caption: ["photo", "passport", "custom"].includes(s(o.examPreset) || "photo") ? [s(o.examName), s(o.examDate)] : [] }, progress);
    }
    case "repair": {
      const { repair } = await import("./optimize");
      // A file can look empty and still be repaired, so it's the result that must have pages.
      return each(files, progress, async (f) => {
        const out = await repair(f);
        for (const x of out) await needPages(x.blob, f.name);
        return out;
      }, signal);
    }
    case "ocr": {
      const { ocr } = await import("./optimize");
      return each(files, progress, (f, p) => ocr(f, { ocrLang: s(o.ocrLang), dpi: s(o.dpi), ocrEngine: s(o.ocrEngine), force: b(o.ocrForce), proof: o.ocrProof !== false }, p, signal), signal);
    }
    case "cleanScans": {
      const { cleanScans } = await import("./cleanscan");
      // A step saved before an option existed gets its default (on).
      const on = (v: unknown) => v !== false;
      return each(files, progress, (f, p) => cleanScans(f, {
        straighten: on(o.cleanStraighten), whiten: on(o.cleanWhiten), upright: on(o.cleanUpright), borders: on(o.cleanBorders), marks: on(o.cleanMarks),
        color: s(o.cleanColor) || "keep", dpi: s(o.dpi) || "200", ocr: on(o.cleanOcr), ocrLang: s(o.ocrLang) || "eng",
      }, p, signal), signal);
    }
    case "jpgToPdf": {
      const { imagesToPdf } = await import("./convert");
      return imagesToPdf(files, files.map((f) => f.name), {
        orientation: s(o.orientation), pageSize: s(o.pageSize), margin: n(o.margin), width: n(o.pageWidth), height: n(o.pageHeight),
        separate: b(o.separate), fit: s(o.imageFit), perPage: n(o.perPage) || 1,
      }, progress, { signal, track });
    }
    case "scan": {
      const { imagesToPdf } = await import("./convert");
      return imagesToPdf(files, files.map((_, i) => `scan-${i + 1}`), {
        orientation: s(o.orientation) || "auto", pageSize: s(o.pageSize), margin: n(o.margin) || 0, width: n(o.pageWidth), height: n(o.pageHeight), separate: b(o.separate),
      }, progress, { filter: s(o.filter), signal, track }).then((r) => r.length > 1 ? r : r.map((x) => ({ ...x, name: `scan-${new Date().toISOString().slice(0, 10)}.pdf` })));
    }
    case "pdfToJpg": {
      const { pdfToImages, extractImages, extractFigures } = await import("./convert");
      return each(files, progress, async (f, p) => {
        await needPages(f, f.name);
        if (s(o.jpgMode) === "figures") return extractFigures(f, { figDpi: s(o.figDpi) || "300", figMin: n(o.figMin) || 50, figVector: o.figVector !== false, format: s(o.format) || "png", pageRange: s(o.pageRange), quality: n(o.imageQuality) || undefined }, p, signal);
        return s(o.jpgMode) === "images" ? extractImages(f, signal, o.imageMin === undefined ? 64 : n(o.imageMin))
          : pdfToImages(f, { dpi: s(o.dpi), customDpi: s(o.customDpi), format: s(o.format), pageRange: s(o.pageRange), transparent: b(o.transparent), quality: n(o.imageQuality) || undefined, pxWidth: n(o.pxWidth), gray: b(o.grayPages) }, p, signal);
      }, signal);
    }
    case "pdfToWord": {
      const { pdfToWord } = await import("./convert");
      return each(files, progress, async (f, p) => {
        await needPages(f, f.name);
        return withOcr(f, o, p, (g, q) => pdfToWord(g, { wordMode: s(o.wordMode), quality: s(o.pictureQuality), rerender: b(o.wordRerender) }, q), signal);
      }, signal);
    }
    case "pdfToPpt": {
      const { pdfToPpt } = await import("./convert");
      return each(files, progress, async (f, p) => {
        await needPages(f, f.name);
        return withOcr(f, o, p, (g, q) => pdfToPpt(g, { pptText: b(o.pptText), quality: s(o.pictureQuality) }, q), signal);
      }, signal);
    }
    case "pdfToExcel": {
      const { pdfToExcel, readStatementFile, statementsToExcel } = await import("./convert");
      const opts = { sheetPer: s(o.sheetPer), excelMode: s(o.excelMode), excelFormat: s(o.excelFormat), totalsCheck: o.totalsCheck !== false, payeeRules: s(o.payeeRules) };
      // Several statements, one workbook: every transaction by date, the balances chained.
      if (opts.excelMode === "statement" && files.length > 1 && o.oneBook !== false) {
        const read = new Map<File, Awaited<ReturnType<typeof readStatementFile>>>();
        const done = await each(files, progress, async (f, p) => {
          await needPages(f, f.name);
          await withOcr(f, o, p, async (g, q) => {
            const got = await readStatementFile(g, q);
            if (got.st) read.set(f, { ...got, stem: f.name.replace(/\.[^.]+$/, "") });
            return [];
          }, signal);
          return [{ name: f.name, blob: new Blob() }];
        }, signal);
        const found = files.flatMap((f) => (read.get(f)?.st ? [read.get(f)!] : []));
        if (!found.length) throw new PdfError("no_match", files[0].name);
        const [book] = await statementsToExcel(found as { stem: string; st: NonNullable<(typeof found)[number]["st"]> }[], opts);
        const skipped = [...(done[0]?.skipped ?? []), ...files.filter((f) => !read.get(f)?.st && !done[0]?.skipped?.some((k) => k.file === f.name)).map((f) => ({ file: f.name, code: "no_match" }))];
        return [skipped.length ? { ...book, skipped } : book];
      }
      return each(files, progress, async (f, p) => {
        await needPages(f, f.name);
        return withOcr(f, o, p, (g, q) => pdfToExcel(g, opts, q), signal);
      }, signal);
    }
    case "pdfToPdfa": {
      const { pdfToPdfa } = await import("./convert");
      return each(files, progress, (f, p) => pdfToPdfa(f, { pdfaDpi: s(o.pdfaDpi), keepText: b(o.keepText), pdfaLevel: s(o.pdfaLevel) }, p), signal);
    }
    case "pdfToMarkdown": {
      const { pdfToMarkdown } = await import("./convert");
      return each(files, progress, (f, p) => withOcr(f, o, p, (g, q) => pdfToMarkdown(g, { pageBreaks: b(o.pageBreaks) }, q), signal), signal);
    }
    case "summarize": {
      const { summarizePdf } = await import("../ai/summarize");
      return each(files, progress, (f, p) => summarizePdf(f, { summaryLength: s(o.summaryLength), summaryLang: s(o.summaryLang), scrub: o.scrub !== false }, p));
    }
    case "translate": {
      const { translatePdf } = await import("../ai/translate");
      return each(files, progress, (f, p) => translatePdf(f, { translateLang: s(o.translateLang), translateFormat: s(o.translateFormat), scrub: o.scrub !== false }, p));
    }
    case "pageNumbers": {
      const { pageNumbers, numberedPages, exhibitIndex } = await import("./edit");
      const opts = {
        position: s(o.position), numberFormat: s(o.numberFormat), startAt: n(o.startAt), pageRange: s(o.pageRange),
        skipFirst: n(o.skipFirstPages), skipLast: n(o.skipLastPages), fontSize: n(o.fontSize), color: s(o.color), facing: b(o.facing),
        template: s(o.template), numberStyle: s(o.numberStyle), margin: s(o.margin), font: s(o.font), fontFile: o.fontFile as File | undefined,
        batesPrefix: s(o.batesPrefix), batesDigits: n(o.batesDigits), freeMargin: b(o.freeMargin),
        labels,
      };
      const shown = (key: string) => {
        const defs = toolById("pageNumbers").options;
        return b(o[key]) && optionVisible(defs.find((d) => d.key === key)!, o, defs);
      };
      // Bates numbers run on across files unless turned off (a job saved before the choice existed has it unset).
      const runOn = o.numberFormat === "bates" && (o.continueNumbers === undefined || shown("continueNumbers"));
      const index = runOn && shown("exhibitIndex");
      if (!runOn || (files.length < 2 && !index)) return each(files, progress, (f) => pageNumbers(f, opts), signal);
      // Numbered as one set, in the order given: first every file's page count,
      // so each knows where its numbers start and what the total is. A file
      // that can't be read stops the run, since numbering on without it would
      // give every later file the wrong numbers.
      const { loadPdf } = await import("./organize");
      const rows: import("./edit").IndexRow[] = [];
      let used = 0;
      for (let i = 0; i < files.length; i++) {
        signal?.throwIfAborted();
        const pages = await forFile(files[i], () => loadPdf(files[i], files[i].name)).then((d) => d.getPageCount()).catch((e) => {
          track?.(i, "fail");
          throw e;
        });
        const count = numberedPages(pages, opts).length;
        rows.push({ name: files[i].name, pages, first: opts.startAt + used, last: opts.startAt + used + count - 1 });
        used += count;
      }
      // Files are numbered one after another, so the k-th call is the k-th file.
      let k = 0;
      const out = await each(files, progress, (f) => pageNumbers(f, { ...opts, offset: rows[k++].first - opts.startAt, setCount: used }), signal, true);
      if (!index) return out;
      return [...out, await exhibitIndex(rows, { ...opts, labels: labels?.index && { ...labels.index, pageOf: labels.pageOf } })];
    }
    case "watermark": {
      const { watermark } = await import("./edit");
      return each(files, progress, (f) => watermark(f, {
        markType: s(o.markType), markText: s(o.markText), markImage: o.markImage as File | undefined,
        fontSize: n(o.fontSize), color: s(o.color), imageScale: n(o.imageScale), position: s(o.position),
        mosaic: b(o.mosaic), opacity: n(o.opacity), rotation: n(o.rotation), layer: s(o.layer), pageRange: s(o.pageRange),
        font: s(o.font), fontFile: o.fontFile as File | undefined, markBox: b(o.markBox), tileSpacing: n(o.tileSpacing), inset: o.markInset === undefined ? undefined : n(o.markInset),
        recipients: s(o.recipients),
      }), signal);
    }
    case "metadata": {
      const { editMetadata } = await import("./structure");
      return each(files, progress, (f) => editMetadata(f, { mode: s(o.metaMode), title: s(o.metaTitle), author: s(o.metaAuthor), subject: s(o.metaSubject), keywords: s(o.metaKeywords), creator: s(o.metaCreator), producer: s(o.metaProducer), created: s(o.metaCreated), lang: s(o.metaLang) }), signal);
    }
    case "bookmarks": {
      const { bookmarks } = await import("./structure");
      return each(files, progress, (f, p) => bookmarks(f, { mode: s(o.bookmarkMode), depth: n(o.bookmarkDepth), list: s(o.bookmarkList) }, p), signal);
    }
    case "flatten": {
      const { flatten } = await import("./structure");
      return each(files, progress, (f) => flatten(f, { flattenWhat: s(o.flattenWhat) }), signal);
    }
    case "attachments": {
      const { attachments } = await import("./structure");
      const attachMode = s(o.attachMode);
      if (attachMode !== "extract") return attachments(files, { attachMode }, progress);
      const multiplePdfs = files.filter((file) => /\.pdf$/i.test(file.name)).length > 1;
      return each(files, progress, async (file, p) => {
        if (!/\.pdf$/i.test(file.name)) throw new PdfError("not_pdf", file.name);
        const outputs = await attachments([file], { attachMode }, p);
        signal?.throwIfAborted();
        return multiplePdfs ? outputs.map((output) => ({ ...output, name: `${baseName(file.name)}-${output.name}` })) : outputs;
      }, signal);
    }
    case "sanitize": {
      const { sanitize } = await import("./structure");
      return each(files, progress, (f) => sanitize(f, {
        scripts: b(o.sanScripts ?? true), files: b(o.sanFiles ?? true), links: b(o.sanLinks ?? true), metadata: b(o.sanMetadata ?? true), forms: b(o.sanForms),
      }), signal);
    }
    case "linearize": {
      const { linearize } = await import("./structure");
      return each(files, progress, (f) => linearize(f), signal);
    }
    case "nUp": {
      const { nUp } = await import("./impose");
      return each(files, progress, (f, p) => nUp(f, { per: Number(o.nupPages) || 2, paper: paper(o, "sheetSize"), frame: b(o.nupFrame), order: s(o.nupOrder), margin: s(o.nupMargin) }, p), signal);
    }
    case "booklet": {
      const { booklet } = await import("./impose");
      const direction = s(o.creepDirection);
      const amount = direction === "inner" || direction === "outer" ? n(o.creepAmount ?? 0) : 0;
      if (amount < 0) throw new PdfError("bad_creep", files[0]?.name);
      return each(files, progress, (f, p) => booklet(f, {
        paper: paper(o, "sheetSize"), binding: s(o.binding),
        sheets: o.signatureSheets === undefined || s(o.signatureSheets) === "all" ? 0 : n(o.signatureSheets),
        creepMm: direction === "inner" ? -amount : amount,
      }, p), signal);
    }
    case "removeBlank": {
      const { removeBlank } = await import("./impose");
      return each(files, progress, async (f, p) => {
        await needPages(f, f.name);
        return removeBlank(f, { level: s(o.blankLevel), inkPercent: n(o.blankInk), edges: o.blankEdges === undefined ? true : b(o.blankEdges) }, p, signal);
      }, signal);
    }
    case "mix": {
      const { mix } = await import("./impose");
      return mix(files, { reverse: b(o.mixReverse), reverseFirst: b(o.mixReverseFirst), step: Number(o.mixStep) || 1, step2: Number(o.mixStep2) || 1 });
    }
    case "resize": {
      const { resize } = await import("./impose");
      return each(files, progress, (f) => resize(f, { paper: paper(o, "pageSize"), orientation: s(o.orientation) || "auto", margin: n(o.margin) || 0, noUp: b(o.resizeNoUp) }), signal);
    }
    case "accessible": {
      const { tagPdf } = await import("./tag");
      return each(files, progress, async (f, p) => {
        const out = await tagPdf(f, { title: s(o.accTitle), lang: s(o.accLang) }, (d, t) => p(d / Math.max(1, t) * 0.7, 1));
        return [...out, ...(await a11yReportFor(f, out[0], labels, (d, t) => p(0.7 + d / Math.max(1, t) * 0.3, 1), signal))];
      }, signal);
    }
    case "grayscale": {
      const { grayscale } = await import("./gray");
      return each(files, progress, (f, p) => grayscale(f, p, { images: o.grayImages !== false }), signal);
    }
    case "headerFooter": {
      const { headerFooter } = await import("./edit");
      return each(files, progress, (f) => headerFooter(f, {
        header: s(o.hfHeader), footer: s(o.hfFooter), align: s(o.hfAlign), font: s(o.font), fontFile: o.fontFile as File | undefined, fontSize: n(o.fontSize), color: s(o.color),
        margin: s(o.margin), pageRange: s(o.pageRange), skipFirst: n(o.hfSkipFirst),
        startAt: o.startAt === undefined ? 1 : n(o.startAt), numberStyle: s(o.numberStyle) || "1",
      }), signal);
    }
    case "protect": {
      const { protect } = await import("./security");
      return each(files, progress, (f) => protect(f, {
        password: o.openPassword === false ? "" : s(o.password), allowPrint: b(o.allowPrint), allowCopy: b(o.allowCopy), allowModify: b(o.allowModify),
        allowPrintHigh: b(o.allowPrintHigh ?? true), allowAnnotate: b(o.allowAnnotate), allowForms: b(o.allowForms), allowAssemble: b(o.allowAssemble),
        ownerPassword: s(o.ownerPassword), encryption: s(o.encryption || "aes256"),
      }).catch((e) => {
        // qpdf can't open a file that already has an open password.
        throw (e as { code?: string }).code === "encrypted" ? new PdfError("already_encrypted", f.name, e) : e;
      }), signal);
    }
    case "unlock": {
      const { unlock } = await import("./security");
      return each(files, progress, (f) => unlock(f, { password: s(o.password) }), signal);
    }
    case "wordToPdf":
    case "pptToPdf":
    case "excelToPdf": {
      // The static build always converts here; the server build when "In your browser" is chosen.
      if (STATIC || o.officeWhere === "browser") {
        // LibreOffice writes the PDF unless Standard is chosen; formats only it reads always use it.
        // Automatic (the workspace has already ruled out phones) prints instead when
        // LibreOffice can't run here or fails. The whole batch goes one way, so
        // results are all PDFs or all print pages.
        const ext = (f: File) => f.name.split(".").pop()?.toLowerCase() ?? "";
        const light = files.every((f) => LIGHT_OFFICE.includes(ext(f)));
        const print = async () => {
          const { printable } = await import("@/lib/office/print");
          return each(files, progress, async (f) => [await printable(f, { orientation: s(o.orientation || "auto") })], signal);
        };
        if (light && o.fidelity === "standard") return print();
        const { officeAvailable, officeToPdf } = await import("@/lib/office/libreoffice");
        const fallback = light && o.fidelity !== "high";
        if (fallback && !officeAvailable()) return print();
        try {
          return await each(files, progress, async (f, p) => [await officeToPdf(f, p, o, signal)], signal, true);
        } catch (e) {
          if (!fallback || signal?.aborted) throw e;
          return print();
        }
      }
      return each(files, progress, async (f, p) => {
        const form = new FormData();
        form.append("file", f);
        form.append("orientation", s(o.orientation || "auto"));
        const blob = await upload("/api/convert/office", form, p, signal);
        return [{ name: `${baseName(f.name)}.pdf`, blob }];
      }, signal);
    }
    case "htmlToPdf": {
      if (STATIC) {
        const { printable } = await import("@/lib/office/print");
        return [await printable(files[0], { pageSize: paper(o, "pageSize"), orientation: s(o.orientation), margin: s(o.margin), screenWidth: s(o.screenWidth), hideOverlays: o.hideOverlays === undefined ? true : b(o.hideOverlays) })];
      }
      const form = new FormData();
      if (files[0]) form.append("file", files[0]);
      else form.append("url", s(o.url));
      for (const k of ["pageSize", "orientation", "screenWidth", "hideOverlays"]) form.append(k, s(o[k]));
      const blob = await upload("/api/convert/html", form, progress, signal);
      const name = files[0] ? baseName(files[0].name) : hostName(s(o.url));
      return [{ name: `${name}.pdf`, blob }];
    }
    default:
      throw new Error(`${id} needs its own workspace`);
  }
}

// Loads the code runTool(id) loads, without running anything, for
// src/lib/offline.ts. The imports are written here, like runTool's, so they
// fetch the same chunks a real run does. OCR and Office conversion fetch
// tens of megabytes on first use and are left to that first use.
export async function prepare(id: ToolId): Promise<unknown> {
  switch (id) {
    case "merge":
    case "split":
    case "rotate":
      return (await import("./organize")).prepare();
    case "compress":
      return Promise.all([(await import("./optimize")).prepare(), import("./targetsize")]);
    case "repair":
      return (await import("./optimize")).prepare();
    case "examKit":
      return Promise.all([(await import("./jpeg")).prepareJpeg(), import("./examkit"), import("./images")]);
    case "jpgToPdf":
    case "scan":
      return import("./convert");
    case "pdfToJpg":
    case "pdfToPdfa":
      return (await import("./convert")).prepare("pdf");
    // With the auto-OCR code, which checks every file for scanned pages
    // (Tesseract itself is still left to first use).
    case "pdfToMarkdown":
      return Promise.all([(await import("./convert")).prepare("pdf"), import("./ocr")]);
    case "pdfToWord":
      return Promise.all([(await import("./convert")).prepare("word"), import("./ocr")]);
    case "pdfToExcel":
      return Promise.all([(await import("./convert")).prepare("excel"), import("./ocr")]);
    case "pdfToPpt":
      return Promise.all([(await import("./convert")).prepare("ppt"), import("./ocr")]);
    case "summarize":
      return (await import("@/lib/ai/summarize")).prepare();
    case "translate":
      return import("../ai/translate");
    // LibreOffice's own files only once they're kept on this device (the user agreed to the download).
    case "wordToPdf":
    case "pptToPdf":
    case "excelToPdf":
      return (await import("@/lib/office/libreoffice")).prepareOffice();
    case "pageNumbers":
    case "watermark":
    case "headerFooter":
      return import("./edit");
    case "nUp":
    case "booklet":
    case "mix":
    case "resize":
    case "removeBlank":
      return Promise.all([import("./impose"), (await import("./qpdf")).prepareQpdf(), (await import("./common")).pdfjs()]);
    case "accessible":
      return Promise.all([import("./tag"), import("./a11ycheck"), import("./a11yreport"), (await import("./qpdf")).prepareQpdf(), (await import("./common")).pdfjs()]);
    case "grayscale":
      return Promise.all([import("./gray"), (await import("./qpdf")).prepareQpdf(), (await import("./jpeg")).prepareJpeg()]);
    // Tesseract, which making the result searchable needs, is left to first use as for OCR.
    case "cleanScans":
      return Promise.all([import("./cleanscan"), (await import("./qpdf")).prepareQpdf(), (await import("./jpeg")).prepareJpeg(), (await import("./common")).pdfjs()]);
    case "protect":
    case "unlock":
      return (await import("./security")).prepare();
    case "metadata":
    case "bookmarks":
    case "flatten":
    case "attachments":
    case "sanitize":
    case "linearize":
      return Promise.all([import("./structure"), (await import("./qpdf")).prepareQpdf(), (await import("./common")).pdfjs()]);
    default:
      return null;
  }
}

// Make PDF accessible's report: the check run on the tagged file the user
// downloads, and on the original to say what tagging fixed. If the check
// can't run (a file pdf.js can't read), the PDF comes back alone.
async function a11yReportFor(f: File, tagged: Output, labels: Labels | undefined, p: Progress, signal?: AbortSignal): Promise<Output[]> {
  try {
    const { checkA11y } = await import("./a11ycheck");
    const { a11yOutput } = await import("./a11yreport");
    const after = await checkA11y(new Uint8Array(await tagged.blob.arrayBuffer()), (d, t) => p(d / Math.max(1, t) * 0.6, 1), signal);
    let before = null;
    try {
      before = await checkA11y(new Uint8Array(await f.arrayBuffer()), (d, t) => p(0.6 + d / Math.max(1, t) * 0.4, 1), signal);
    } catch (e) {
      if (signal?.aborted) throw e;
      // The original didn't open as it was (tagging repaired it): the report leaves out what was fixed.
    }
    return [a11yOutput(after, { file: f.name, before, t: labels?.say, locale: labels?.locale })];
  } catch (e) {
    if (signal?.aborted) throw e;
    return [];
  }
}

function hostName(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "page";
  }
}

// XHR rather than fetch so uploads can report progress.
export function upload(url: string, body: FormData, progress?: Progress, signal?: AbortSignal): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const xhr = new XMLHttpRequest();
    signal?.addEventListener("abort", () => {
      xhr.abort();
      reject(signal.reason);
    }, { once: true });
    xhr.open("POST", url);
    xhr.responseType = "blob";
    xhr.upload.onprogress = (e) => e.lengthComputable && progress?.(e.loaded / e.total * 0.6, 1);
    xhr.onprogress = () => progress?.(0.9, 1);
    xhr.onload = async () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response);
      else {
        let text: unknown;
        try {
          text = JSON.parse(await (xhr.response as Blob).text()).error;
        } catch {
          /* not JSON */
        }
        reject(new ServerError(xhr.status, typeof text === "string" ? text : undefined));
      }
    };
    xhr.onerror = () => reject(new ServerError(0));
    xhr.send(body);
  });
}
