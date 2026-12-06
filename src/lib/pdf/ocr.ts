// OCR: makes scanned pages searchable. Pages are rendered, cleaned up
// (ocrprep.ts), and read by a pool of Tesseract workers in parallel; the words
// go back onto the original page as invisible text, rotated to match the scan.

import { degrees } from "pdf-lib";
import { openForEdit, shownRotation } from "./open";
import type { PageViewport, PDFDocumentProxy } from "pdfjs-dist";
import { abortable, baseName, bytesOf, closePdf, fitScale, openPdf, pdfBlob, pdfjs, renderPage, type Output, type Progress, type Proof, type Skipped } from "./common";
import { toPdfError } from "./errors";
import { VENDOR } from "../vendor";
import { TESSDATA_CACHE } from "../ocr-packs";
import { addInvisibleText, type Word } from "./textlayer";
import { PROOF_BELOW } from "./ocr-proof";
import { PADDLE_LANGS, paddlePage } from "./paddle";
import { OCR_LANGS } from "../tools";
import { ocrLangs } from "../ocr-langs";
import { deskew, estimateSkew, flattenBackground, grayOf, grayPng, looksSideways, median3, noiseLevel, rotate90, unmapper, type Gray, type Unmap } from "./ocrprep";

// Noise level (grey levels, Immerkær) above which a page gets a median filter.
const NOISY = 4;
// The most pixels a page is read at. Reading holds several copies of it (the
// drawing, grey, cleaned and turned versions, Tesseract's own); 25 million is
// a letter page at 1,500 dpi, so only posters and plans are read at less than asked.
const OCR_PIXELS = 25e6;

type Box = { x0: number; y0: number; x1: number; y1: number };
type TessWord = { text: string; confidence: number; bbox: Box };
type TessLine = { words: TessWord[]; baseline?: Box & { has_baseline?: boolean } };
// `found`: the text lines PaddleOCR detected, read or not (Tesseract doesn't say).
type TessPage = { confidence: number; blocks: { paragraphs: { lines: TessLine[] }[] }[] | null; found?: number };
export type Recognise = (image: Gray) => Promise<TessPage>;

// Tests replace this with workers that read language data from disk.
// `signal` terminates the workers, those still starting as soon as they're up.
export const engine = {
  // `params`: Tesseract settings for every worker (the page segmentation mode, for reading one line at a time).
  async create(lang: string, count: number, signal?: AbortSignal, params?: Record<string, string>): Promise<{ recognise: Recognise; stop: () => Promise<void> }> {
    const { createWorker, createScheduler } = await import("tesseract.js");
    // Engine and language data are served from /vendor (scripts/vendor.mjs),
    // never from the tesseract.js CDN defaults. Absolute URLs: the worker
    // resolves them against its own script URL.
    const vendor = new URL(VENDOR, location.origin).href;
    const scheduler = createScheduler();
    const started: { terminate: () => Promise<unknown> }[] = [];
    const stopStarted = () => started.forEach((w) => void w.terminate());
    signal?.addEventListener("abort", stopStarted, { once: true });
    const workers = await abortable(Promise.all(Array.from({ length: count }, () => createWorker(lang, undefined, {
      workerPath: `${vendor}tesseract/worker.min.js`,
      workerBlobURL: false,
      corePath: `${vendor}tesseract/`,
      langPath: `${vendor}tessdata`,
      // tesseract.js caches language data in IndexedDB by this path; a new
      // vendor version mustn't reuse data cached for an old one (ocr-packs.ts
      // reads and fills the same cache).
      cachePath: TESSDATA_CACHE,
    }).then(async (w) => {
      started.push(w);
      if (signal?.aborted) void w.terminate();
      else if (params) await w.setParameters(params);
      return w;
    }))), signal);
    signal?.removeEventListener("abort", stopStarted);
    for (const w of workers) scheduler.addWorker(w);
    return {
      recognise: async (image) =>
        (await scheduler.addJob("recognize", new Blob([grayPng(image) as BlobPart], { type: "image/png" }), {}, { blocks: true })).data as unknown as TessPage,
      stop: () => scheduler.terminate(),
    };
  },
};

// Mean word confidence weighted by length: one guess per page orientation.
function score(page: TessPage) {
  let sum = 0, n = 0;
  for (const b of page.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) for (const w of l.words) {
    const len = w.text.trim().length;
    sum += w.confidence * len;
    n += len;
  }
  return n ? sum / n : 0;
}

const wordCount = (page: TessPage) =>
  (page.blocks ?? []).reduce((n, b) => n + b.paragraphs.reduce((m, p) => m + p.lines.reduce((k, l) => k + l.words.length, 0), 0), 0);

// Reads one rendered page. Returns words as corner points in the original
// image (baseline start, baseline end, top of the start), the clockwise
// quarter turns that make the page upright, and whether the reading is doubtful.
export async function readPage(recognise: Recognise, image: Gray) {
  // Speckle (phone photos, fax-grade scans) first, before flattening the background amplifies it.
  const clean = flattenBackground(noiseLevel(image) > NOISY ? median3(image) : image);
  const thin = (0.3 * Math.PI) / 180; // below a third of a degree, resampling costs more than it gains
  // Try the likeliest orientation first; upside-down or sideways text reads as
  // low-confidence noise, so keep turning until a reading is confident.
  const first = looksSideways(clean) ? 1 : 0;
  let best: { page: TessPage; score: number; turns: number; skew: number } | null = null;
  for (const turns of [first, first + 2, 1 - first, 3 - first]) {
    let g = rotate90(clean, turns);
    const found = estimateSkew(g);
    const skew = Math.abs(found) > thin ? found : 0;
    if (skew) g = deskew(g, skew);
    const page = await recognise(g);
    const s = score(page);
    const n = wordCount(page);
    if (!best || s > best.score) best = { page, score: s, turns: turns % 4, skew };
    // Confident, or almost nothing to read (a photo, a blank page): stop turning.
    // Lines PaddleOCR finds but can't read at all are text on its side: keep turning.
    if (s >= 60 || (n < 3 && !(n === 0 && page.found))) break;
  }
  const { page, turns, skew } = best!;
  const unmap: Unmap = unmapper(image, turns, skew);
  // A doubtful page (a poor scan, a photo) keeps only the words read with confidence.
  const doubtful = best!.score < 45;
  const floor = doubtful ? 70 : 25;

  // `line`: which of the lines Tesseract read the word is on, in reading order.
  const words: { text: string; corners: [number, number][]; line: number }[] = [];
  // Every word read, with its confidence and whether it made the text layer (proofreading).
  const every: { text: string; corners: [number, number][]; conf: number; on: boolean }[] = [];
  let lineNo = 0;
  for (const block of page.blocks ?? [])
    for (const para of block.paragraphs)
      for (const line of para.lines) {
        lineNo++;
        const b = line.baseline;
        const base = (x: number, fallback: number) =>
          b && b.has_baseline !== false && b.x1 !== b.x0 ? b.y0 + ((b.y1 - b.y0) * (x - b.x0)) / (b.x1 - b.x0) : fallback;
        for (const w of line.words) {
          if (!w.text.trim()) continue;
          const { x0, y0, x1, y1 } = w.bbox;
          const corners: [number, number][] = [unmap(x0, base(x0, y1)), unmap(x1, base(x1, y1)), unmap(x0, y0)];
          every.push({ text: w.text, corners, conf: w.confidence, on: w.confidence >= floor });
          if (w.confidence < floor) continue;
          words.push({ text: w.text, corners, line: lineNo });
        }
      }
  return { words, every, turns, skew, confidence: best!.score, doubtful: doubtful && words.length > 0 };
}

export function toWord(text: string, corners: [number, number][], viewport: PageViewport): Word {
  const [[ax, ay], [bx, by], [cx, cy]] = corners.map(([x, y]) => viewport.convertToPdfPoint(x, y));
  return { text, x: ax, y: ay, width: Math.hypot(bx - ax, by - ay), height: Math.hypot(cx - ax, cy - ay), angle: Math.atan2(by - ay, bx - ax) };
}

// `force`: read every page, also ones that have text already (a scan with a
// typed header, or a broken text layer); words already there aren't added twice.
type OcrOptions = { ocrLang: string; dpi: string; ocrEngine?: string; force?: boolean; proof?: boolean };

export async function ocr(file: File, o: OcrOptions, progress?: Progress, signal?: AbortSignal): Promise<Output[]> {
  const r = await textLayer(await bytesOf(file), file.name, o, false, progress, signal);
  // Read well: how much, so the result can say what it found ("ocrRead:pages:of:words").
  const note = r.note ?? ("read" in r && r.read ? `ocrRead:${r.read.pages}:${r.pages}:${r.read.words}` : undefined);
  // Proofreading: the words and how sure each was; the file itself is kept to write the corrected text onto.
  const flagged = "proof" in r && r.proof ? r.proof.reduce((n, p) => n + p.words.filter((w) => w.conf < PROOF_BELOW).length, 0) : 0;
  const proof: Proof | undefined = "proof" in r && r.proof && flagged ? { original: file, pages: r.proof, flagged } : undefined;
  return [{ name: `${baseName(file.name)}-ocr.pdf`, blob: pdfBlob(r.bytes), note, skipped: r.skipped, proof }];
}

// For PDF to Word, Excel, PowerPoint and Markdown: scanned pages get the OCR
// tool's invisible text layer first, so the conversion finds their words.
// Only pages that are pictures of text are read: little or no text (as in
// ocr()) and a picture covering at least half the page, so a cover page with
// a logo and a title isn't. A PDF without such pages comes back as it was,
// and Tesseract isn't loaded. `note` says how the reading went.
export async function autoOcr(file: File, o: { ocrLang: string }, progress?: Progress, signal?: AbortSignal): Promise<{ file: File; pages: number; note?: string }> {
  const r = await textLayer(await bytesOf(file), file.name, { ocrLang: o.ocrLang, dpi: "200" }, true, progress, signal);
  if (!r.pages) return { file, pages: 0 };
  return { file: new File([r.bytes as BlobPart], file.name, { type: "application/pdf" }), pages: r.pages, note: r.note ?? "ocrUsed" };
}

export const IMAGE_OPS = ["paintImageXObject", "paintInlineImageXObject", "paintImageXObjectRepeat", "paintInlineImageXObjectGroup", "paintImageMaskXObject"] as const;
// Share of the page a picture must cover for the page to count as a scan.
export const SCAN_COVER = 0.5;

type Matrix = [number, number, number, number, number, number];
const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
// pdf.js hands some matrices over as typed arrays (a form XObject's /Matrix is a Float32Array).
const asMatrix = (v: unknown): Matrix | null =>
  (Array.isArray(v) || ArrayBuffer.isView(v)) && (v as ArrayLike<unknown>).length === 6 && Array.from(v as ArrayLike<unknown>).every((x) => typeof x === "number")
    ? (Array.from(v as ArrayLike<number>) as Matrix)
    : null;

// Cells per side of the grid the page's picture coverage is measured on.
const COVER_GRID = 64;

// The share of the page pictures cover together, so a scan stored as strips
// or tiles counts like one stored whole: pictures are drawn into the unit
// square under the current transform, which save, restore, transform and
// form XObjects change.
export function imageCover(ops: { fnArray: number[]; argsArray: unknown[][] }, OPS: Record<string, number>, view: number[], images: Set<number>) {
  const [vx0, vy0, vx1, vy1] = view;
  const [px0, px1, py0, py1] = [Math.min(vx0, vx1), Math.max(vx0, vx1), Math.min(vy0, vy1), Math.max(vy0, vy1)];
  const cw = (px1 - px0) / COVER_GRID || 1, ch = (py1 - py0) / COVER_GRID || 1;
  const covered = new Uint8Array(COVER_GRID * COVER_GRID);
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  ops.fnArray.forEach((fn, i) => {
    const args = ops.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) {
      const m = asMatrix(args);
      if (m) ctm = mul(ctm, m);
    } else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      const m = asMatrix(args?.[0]);
      if (m) ctm = mul(ctm, m);
    } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (images.has(fn)) {
      const xs = [ctm[4], ctm[0] + ctm[4], ctm[2] + ctm[4], ctm[0] + ctm[2] + ctm[4]];
      const ys = [ctm[5], ctm[1] + ctm[5], ctm[3] + ctm[5], ctm[1] + ctm[3] + ctm[5]];
      // Mark the grid cells whose centres the picture's bounds hold.
      const gx0 = Math.max(0, Math.ceil((Math.min(...xs) - px0) / cw - 0.5));
      const gx1 = Math.min(COVER_GRID - 1, Math.floor((Math.max(...xs) - px0) / cw - 0.5));
      const gy0 = Math.max(0, Math.ceil((Math.min(...ys) - py0) / ch - 0.5));
      const gy1 = Math.min(COVER_GRID - 1, Math.floor((Math.max(...ys) - py0) / ch - 0.5));
      for (let y = gy0; y <= gy1; y++) covered.fill(1, y * COVER_GRID + gx0, y * COVER_GRID + gx1 + 1);
    }
  });
  return covered.reduce((s, c) => s + c, 0) / covered.length;
}

type Rect = { x0: number; y0: number; x1: number; y1: number };
const rectOf = (pts: [number, number][]): Rect => ({
  x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])),
  x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])),
});

// Where a page's existing text sits, in PDF points.
function textRect(t: number[], width: number, height: number): Rect {
  const run = Math.hypot(t[0], t[1]) || 1;
  const rise = Math.hypot(t[2], t[3]) || 1;
  const h = height || rise;
  const [ux, uy, vx, vy] = [t[0] / run, t[1] / run, t[2] / rise, t[3] / rise];
  return rectOf([[t[4], t[5]], [t[4] + ux * width, t[5] + uy * width], [t[4] + vx * h, t[5] + vy * h], [t[4] + ux * width + vx * h, t[5] + uy * width + vy * h]]);
}
function wordRect(w: Word): Rect {
  const [c, s] = [Math.cos(w.angle), Math.sin(w.angle)];
  return rectOf([[w.x, w.y], [w.x + c * w.width, w.y + s * w.width], [w.x - s * w.height, w.y + c * w.height], [w.x + c * w.width - s * w.height, w.y + s * w.width + c * w.height]]);
}
// A word OCR read off text the page already has (half or more of it lies on that text).
function alreadyThere(w: Word, text: Rect[]) {
  const r = wordRect(w);
  const area = (r.x1 - r.x0) * (r.y1 - r.y0);
  if (area <= 0) return false;
  return text.some((t) => {
    const ix = Math.min(r.x1, t.x1) - Math.max(r.x0, t.x0);
    const iy = Math.min(r.y1, t.y1) - Math.max(r.y0, t.y0);
    return ix > 0 && iy > 0 && ix * iy >= area / 2;
  });
}

// The OCR tool opens the file as readers see it (openForEdit: decrypted when
// only an owner password locks it, duplicate objects resolved as the
// cross-reference table says), so the text goes onto the pages that were
// read. A conversion first checks for scans in the file as given, and only
// opens it for writing when it has some, so a PDF without scans skips qpdf.
// A page that can't be drawn or read is left as it is and named in `skipped`.
// `signal` stops everything at once: the Tesseract workers are terminated and
// the pdf.js document closed, whatever they were in the middle of.
async function textLayer(bytes: Uint8Array, name: string, o: OcrOptions, scansOnly: boolean, progress?: Progress, signal?: AbortSignal) {
  const opened = scansOnly ? null : await openForEdit(bytes, name);
  signal?.throwIfAborted();
  const src = await openPdf(opened?.bytes ?? bytes);
  try {
    return await readScans(src, bytes, name, opened, o, scansOnly, progress, signal);
  } finally {
    await closePdf(src);
  }
}

async function readScans(src: PDFDocumentProxy, bytes: Uint8Array, name: string, opened: Awaited<ReturnType<typeof openForEdit>> | null, o: OcrOptions, scansOnly: boolean, progress?: Progress, signal?: AbortSignal) {
  const { OPS } = await pdfjs();
  const images = new Set<number>(IMAGE_OPS.map((k) => OPS[k]));

  // Pages that already carry real text don't need OCR. The little text a
  // page to read may have is kept, and OCR doesn't write it a second time.
  const todo: number[] = [];
  const existingText = new Map<number, Rect[]>();
  for (let i = 1; i <= src.numPages; i++) {
    signal?.throwIfAborted();
    const page = await src.getPage(i);
    const existing = await page.getTextContent();
    const chars = existing.items.reduce((s, it) => s + ("str" in it ? it.str.trim().length : 0), 0);
    // The operator list decodes the page's pictures; cleanup lets them go again.
    const scan = (!scansOnly && !!o.force) || (chars <= 40 && (!scansOnly || imageCover(await page.getOperatorList(), OPS as Record<string, number>, page.view, images) >= SCAN_COVER));
    page.cleanup();
    if (!scan) continue;
    todo.push(i);
    existingText.set(i, existing.items.flatMap((it) => ("str" in it && it.str.trim() ? [textRect(it.transform, it.width, it.height)] : [])));
  }
  if (scansOnly && !todo.length) return { bytes, pages: 0 };
  opened ??= await openForEdit(bytes, name);
  signal?.throwIfAborted();
  const doc = opened.doc;
  const pages = doc.getPages();
  const scale = Number(o.dpi) / 72;

  // One worker per two cores, up to four (six below): each holds its own copy of the language model.
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 2 : 2;
  // One or more languages, "eng+hin", as Tesseract takes them.
  const lang = ocrLangs(o.ocrLang, OCR_LANGS).join("+");
  // High accuracy (PaddleOCR) reads one page at a time; it only covers some languages, one at a time.
  const accurate = o.ocrEngine === "accurate" && PADDLE_LANGS.includes(lang);
  // Six on a device that reports 8 GB or more, when one or two languages are read
  // (each worker holds every language's model).
  const memory = typeof navigator !== "undefined" ? (navigator as { deviceMemory?: number }).deviceMemory ?? 0 : 0;
  const most = memory >= 8 && lang.split("+").length <= 2 ? 6 : 4;
  const count = accurate ? 1 : Math.max(1, Math.min(most, Math.floor(cores / 2), todo.length));
  let recognised = 0;
  let doubtfulPages = 0;
  let wordsRead = 0;
  const proofPages: Proof["pages"] = [];
  const skipped: Skipped[] = [];
  let done = src.numPages - todo.length;
  progress?.(done, src.numPages);
  const ocrEngine = !todo.length ? null
    : accurate ? { recognise: ((g) => paddlePage(g, signal)) as Recognise, stop: async () => {} }
    : await engine.create(lang, count, signal);
  // Work the workers are doing when the run is cancelled never finishes: stop waiting for it.
  const recognise: Recognise = (g) => abortable(ocrEngine!.recognise(g), signal);
  try {
    // Render the next page while the workers read the last ones, holding at most count + 1 pages.
    let next = 0;
    await Promise.all(Array.from({ length: count + 1 }, async () => {
      while (next < todo.length) {
        const i = todo[next++];
        // pdf.js and pdf-lib read the same pages; should they not, a page pdf-lib lacks is skipped.
        if (!pages[i - 1]) {
          progress?.(++done, src.numPages);
          continue;
        }
        let read: Awaited<ReturnType<typeof readPage>>, viewport: PageViewport;
        try {
          const page = await abortable(src.getPage(i), signal);
          // A page too big to draw at this dpi is read at the most that fits.
          viewport = page.getViewport({ scale: fitScale(page, scale, undefined, OCR_PIXELS) });
          const canvas = await renderPage(page, viewport.scale, "#ffffff", { signal });
          let image: Gray;
          try {
            image = grayOf(canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height));
          } finally {
            canvas.width = canvas.height = 0;
            page.cleanup();
          }
          read = await readPage(recognise, image);
        } catch (e) {
          if (signal?.aborted) throw signal.reason;
          skipped.push({ file: name, page: i, code: toPdfError(e, name).code });
          progress?.(++done, src.numPages);
          continue;
        }
        const { words, turns, confidence, doubtful } = read;
        if (words.length) recognised++;
        wordsRead += words.length;
        if (doubtful) doubtfulPages++;
        const text = existingText.get(i) ?? [];
        addInvisibleText(doc, pages[i - 1], words.map((w) => toWord(w.text, w.corners, viewport)).filter((w) => !alreadyThere(w, text)));
        // Scanned sideways or upside down: turn the page so it displays (and reads) upright.
        if (turns && confidence >= 60) pages[i - 1].setRotation(degrees((shownRotation(pages[i - 1]) + turns * 90) % 360));
        if (o.proof) {
          const all = read.every.map((w) => ({ ...toWord(w.text, w.corners, viewport), conf: w.conf, on: w.on })).filter((w) => !alreadyThere(w, text));
          proofPages.push({ page: i, turns: turns && confidence >= 60 ? turns : 0, words: all.map(({ text, x, y, width, height, angle, conf, on }) => ({ text, x, y, width, height, angle, conf, on })) });
        }
        progress?.(++done, src.numPages);
      }
    }));
  } finally {
    await ocrEngine?.stop();
  }
  signal?.throwIfAborted();
  const note = recognised === 0 ? "ocrNone" : doubtfulPages ? "ocrDoubtful" : undefined;
  return { bytes: await doc.save({ useObjectStreams: true, addDefaultPage: false }), pages: todo.length, note, skipped: skipped.length ? skipped : undefined, read: { pages: recognised, words: wordsRead }, proof: o.proof ? proofPages.sort((a, b) => a.page - b.page) : undefined };
}
