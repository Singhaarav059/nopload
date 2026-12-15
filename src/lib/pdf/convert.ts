import type { PDFPageProxy } from "pdfjs-dist";
import {
  PDFDict, PDFDocument, type PDFPage, PDFName, PDFRawStream, PDFRef, PDFNumber, PDFHexString, PDFString,
  clip, concatTransformationMatrix, drawObject, endPath, popGraphicsState, pushGraphicsState, rectangle,
} from "pdf-lib";
import {
  baseName, bytesOf, canvasToBlob, closePdf, fitScale, openPdf, pageSet, pdfBlob, pdfjs, renderPage,
  type Output, type Progress, type Skipped,
} from "./common";
import { encodePng } from "./png";
import { decodeByPdfjs } from "./pdfjsimage";
import { cmykToRgb, resample, type Pixels } from "./pixels";
import { pageText, blocks, bodySizeOf, spans, dropChars, lineChars, type Line, type Run, type Span } from "./text";
import { allLines, flow, grid, type Layout, type Table } from "./tables";
import { documentLayout, figureBoxes, figuresOf, type Figure, type PageLayout } from "./layout";
import { addInvisibleText } from "./textlayer";
import { srgbProfile } from "./icc";
import { loadPdf } from "./organize";
import { openForEdit } from "./open";
import { forFile, PdfError, toPdfError } from "./errors";
import { loadImage, pdfImageMatrix, pdfImages } from "./images";
import { prepareDocx } from "./word";

// Page sizes in millimetres, portrait.
const SIZES = { a3: [297, 420], a4: [210, 297], a5: [148, 210], letter: [215.9, 279.4], legal: [215.9, 355.6] } as const;
const MM = 72 / 25.4;
// The largest page PDF readers accept (Acrobat's limit), in points.
const MAX_PAGE = 14400;
// The smallest, in points (ISO 32000 Annex C); some readers clamp or refuse smaller.
const MIN_PAGE = 3;

// ── Images → PDF
// `pageSize` "fit" makes each page the image's own size (no margin);
// "custom" uses `width` × `height`. `margin` and those are in millimetres.
// How many columns and rows a page of n pictures has: upright pages stack
// (2 = one above the other, like an ID card's front and back), wide pages
// sit side by side.
export function cellsFor(n: number, landscape: boolean): [number, number] {
  const [c, r] = n <= 1 ? [1, 1] : n === 2 ? [1, 2] : n <= 4 ? [2, 2] : n <= 6 ? [2, 3] : [3, 3];
  return landscape ? [r, c] : [c, r];
}

export async function imagesToPdf(
  files: Blob[],
  names: string[],
  // `fit`: "contain" (whole image, centred; the default), "cover" (fills the area inside the margins, the overflow cut off) or "stretch".
  // `perPage`: pictures on each page, in a grid inside the margins, the margin also between them (not with "fit").
  o: { orientation: string; pageSize: string; margin: number; width?: number; height?: number; separate: boolean; fit?: string; perPage?: number },
  progress?: Progress,
  batch: { filter?: string; signal?: AbortSignal; track?: (index: number, state: "work" | "done" | "fail") => void } = {},
): Promise<Output[]> {
  const { filter, signal, track } = batch;
  const skipped: Skipped[] = [];
  let firstError: PdfError | undefined;
  const perPage = o.pageSize === "fit" ? 1 : Math.max(1, Math.min(9, Math.round(o.perPage || 1)));
  const make = async (subset: number[]) => {
    const doc = await PDFDocument.create();
    // The page being filled, and the next free cell on it.
    let sheet: { page: PDFPage; cells: { x: number; y: number; w: number; h: number }[]; next: number } | null = null;
    const used: number[] = [];
    for (const i of subset) {
      signal?.throwIfAborted();
      const file = files[i] as Blob & { name?: string };
      const name = file.name || names[i];
      track?.(i, "work");
      let drew = false;
      try {
        await forFile(file, async () => {
          const source = filter === undefined || filter === "color" ? file : await scanFilter(file, filter);
          signal?.throwIfAborted();
          for await (const img of pdfImages(source)) {
            signal?.throwIfAborted();
            const embedded = img.kind === "png" ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes);
            signal?.throwIfAborted();
            if (!sheet || sheet.next >= sheet.cells.length) {
              let pw: number, ph: number;
              if (o.pageSize === "fit") {
                [pw, ph] = img.points;
                // A tiny image (an icon, a 1-pixel line) is scaled up to a page readers accept.
                const small = Math.min(pw, ph) / MIN_PAGE;
                if (small < 1) [pw, ph] = [pw / small, ph / small];
              } else if (o.pageSize === "custom") {
                // Exactly as entered: the orientation choice doesn't apply.
                [pw, ph] = [o.width || SIZES.a4[0], o.height || SIZES.a4[1]].map((v) => Math.min(Math.max(v, 10), MAX_PAGE / MM) * MM);
              } else {
                const [w, h] = (SIZES[o.pageSize as keyof typeof SIZES] ?? SIZES.a4).map((v) => v * MM);
                // Several to a page: "auto" keeps the page upright.
                const landscape = o.orientation === "landscape" || (o.orientation === "auto" && perPage === 1 && img.width > img.height);
                [pw, ph] = landscape ? [h, w] : [w, h];
              }
              const margin = o.pageSize === "fit" ? 0 : Math.max(0, Math.min((o.margin || 0) * MM, Math.min(pw, ph) / 2 - 1));
              // A huge image at 96 DPI would make a page readers refuse.
              const big = Math.max(pw, ph) / MAX_PAGE;
              if (big > 1) [pw, ph] = [pw / big, ph / big];
              // Only an image over 4800 times longer than wide gets here: its page
              // is widened, and the image keeps its shape in the middle.
              [pw, ph] = [Math.max(pw, MIN_PAGE), Math.max(ph, MIN_PAGE)];
              const page = doc.addPage([pw, ph]);
              const [cols, rows] = cellsFor(perPage, pw > ph);
              const cw = (pw - margin * (cols + 1)) / cols;
              const chh = (ph - margin * (rows + 1)) / rows;
              // Left to right, top to bottom.
              const cells = Array.from({ length: cols * rows }, (_, k) => ({ x: margin + (k % cols) * (cw + margin), y: ph - margin - (Math.floor(k / cols) + 1) * chh - Math.floor(k / cols) * margin, w: cw, h: chh }));
              sheet = { page, cells, next: 0 };
            }
            const { page } = sheet;
            const cell = sheet.cells[sheet.next++];
            // A page sized to the image ("fit") is filled either way.
            const fit = o.pageSize === "fit" ? "contain" : o.fit === "cover" || o.fit === "stretch" ? o.fit : "contain";
            const scale = (fit === "cover" ? Math.max : Math.min)(cell.w / img.width, cell.h / img.height);
            const w = fit === "stretch" ? cell.w : img.width * scale;
            const h = fit === "stretch" ? cell.h : img.height * scale;
            const x = cell.x + (cell.w - w) / 2;
            const y = cell.y + (cell.h - h) / 2;
            // What spills past the margins when filling is cut off there.
            if (fit === "cover") page.pushOperators(pushGraphicsState(), rectangle(cell.x, cell.y, cell.w, cell.h), clip(), endPath());
            if (img.orientation === 1) {
              page.drawImage(embedded, { x, y, width: w, height: h });
            } else {
              // Turned in the PDF, so the JPEG is kept byte for byte.
              const [sw, sh] = img.orientation >= 5 ? [img.height, img.width] : [img.width, img.height];
              const name = page.node.newXObject("Image", embedded.ref);
              page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...pdfImageMatrix(img.orientation, sw, sh, x, y, w, h)), drawObject(name), popGraphicsState());
            }
            if (fit === "cover") page.pushOperators(popGraphicsState());
            drew = true;
          }
          if (!drew) throw new PdfError("no_images", name);
        });
        signal?.throwIfAborted();
        track?.(i, "done");
      } catch (error) {
        signal?.throwIfAborted();
        const typed = toPdfError(error, name);
        firstError ??= typed;
        skipped.push({ file: name, code: typed.code });
        track?.(i, "fail");
      }
      // A late frame failure does not displace any successfully drawn frames.
      if (drew) used.push(i);
      progress?.(i + 1, files.length);
    }
    signal?.throwIfAborted();
    if (!used.length) return undefined;
    const blob = pdfBlob(await doc.save({ useObjectStreams: true }));
    signal?.throwIfAborted();
    return { name: `${baseName(names[used[0]])}${used.length > 1 ? "-and-more" : ""}.pdf`, blob };
  };
  const all = files.map((_, i) => i);
  const out: Output[] = [];
  for (const subset of (o.separate ? all.map((i) => [i]) : [all])) {
    const result = await make(subset);
    if (result) out.push(result);
  }
  if (!out.length) throw firstError ?? new PdfError("no_images");
  if (skipped.length) out[0] = { ...out[0], skipped };
  return out;
}

// ── Scan filters (document / greyscale / colour)
export async function scanFilter(image: Blob, filter: string): Promise<Blob> {
  if (filter === "color") return image;
  const bmp = await loadImage(image);
  if (filter === "bw") {
    // Black and white by an adaptive threshold (quad.ts), at full size.
    const { enhance } = await import("./quad");
    const c = document.createElement("canvas");
    c.width = bmp.width;
    c.height = bmp.height;
    const cx = c.getContext("2d")!;
    cx.drawImage(bmp, 0, 0);
    bmp.close();
    const bw = enhance(cx.getImageData(0, 0, c.width, c.height), "bw");
    cx.putImageData(new ImageData(bw.data as Uint8ClampedArray<ArrayBuffer>, bw.width, bw.height), 0, 0);
    return canvasToBlob(c, "image/png");
  }
  // About 300 dpi on A4 (3508 px); 2400 on a device with under 4 GB.
  const memory = typeof navigator !== "undefined" ? (navigator as { deviceMemory?: number }).deviceMemory : undefined;
  const maxSide = memory !== undefined && memory < 4 ? 2400 : 3508;
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * s);
  canvas.height = Math.round(bmp.height * s);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  const grey = new Float32Array(canvas.width * canvas.height);
  for (let i = 0, j = 0; i < px.length; i += 4, j++) grey[j] = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
  if (filter === "document") {
    // Flatten uneven lighting: divide by a blurred background estimate, then stretch.
    const bg = boxBlur(grey, canvas.width, canvas.height, Math.max(8, Math.round(canvas.width / 40)));
    for (let j = 0; j < grey.length; j++) {
      const v = Math.min(255, (grey[j] / Math.max(1, bg[j])) * 245);
      grey[j] = v > 200 ? 255 : v < 90 ? Math.max(0, v - 40) : v * 1.25 - 50;
    }
  }
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    const v = Math.max(0, Math.min(255, grey[j]));
    px[i] = px[i + 1] = px[i + 2] = v;
  }
  ctx.putImageData(data, 0, 0);
  return canvasToBlob(canvas, "image/jpeg", 0.9);
}

function boxBlur(src: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc / (2 * r + 1);
      acc += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / (2 * r + 1);
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

// ── PDF → images
// `quality`: JPG and WebP, 1 to 100 (92 when unset).
// dpi "width": each page drawn `pxWidth` pixels wide. gray: shades of grey only.
type ImageOptions = { dpi: string; customDpi?: string; format: string; pageRange?: string; transparent?: boolean; quality?: number; pxWidth?: number; gray?: boolean };
// The most dpi asked for; past what the device can draw, fitScale lowers it and the image says so.
export const MAX_IMAGE_DPI = 2400;
const IMAGE_TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif", "image/tiff": "tiff", "image/bmp": "bmp", "image/gif": "gif" };
// Formats the browser's canvas doesn't write: the image tools' own encoders.
const KIT_FORMATS = new Set(["avif", "tiff", "bmp", "gif"]);

// Each chosen page as an image. A page too big to draw at the chosen dpi is
// drawn at the most that fits, and its image notes the dpi it got
// ("lowerDpi:50"); a page that still fails is left out and named in `skipped`.
export async function pdfToImages(file: File, o: ImageOptions, progress?: Progress, signal?: AbortSignal): Promise<Output[]> {
  const doc = await openPdf(await file.arrayBuffer());
  try {
    const dpi = o.dpi === "custom" ? Math.min(MAX_IMAGE_DPI, Math.max(10, Number(o.customDpi) || 150)) : Number(o.dpi) || 150;
    const quality = o.quality && o.quality > 0 ? Math.min(100, o.quality) / 100 : 0.92;
    const kit = KIT_FORMATS.has(o.format);
    const type = kit ? `image/${o.format}` : IMAGE_TYPES[o.format as keyof typeof IMAGE_TYPES] ?? IMAGE_TYPES.jpg;
    // JPEG and BMP have no alpha: a clear background would come out black.
    const background = o.transparent && type !== "image/jpeg" && type !== "image/bmp" ? "rgba(0,0,0,0)" : "#ffffff";
    const enc = kit ? await import("@/lib/kit/lib/img") : null;
    const pages = [...pageSet(o.pageRange, doc.numPages)].sort((a, b) => a - b);
    if (!pages.length) throw new PdfError("bad_ranges", file.name);
    const out: Output[] = [];
    const skipped: Skipped[] = [];
    let first: unknown;
    const pad = String(doc.numPages).length;
    for (const [k, i] of pages.entries()) {
      signal?.throwIfAborted();
      let canvas: HTMLCanvasElement | undefined;
      try {
        const page = await doc.getPage(i + 1);
        // By width: the scale that makes the page (as shown, turned) that many pixels wide.
        const want = o.dpi === "width" ? Math.max(16, Math.min(20000, Number(o.pxWidth) || 1600)) / page.getViewport({ scale: 1 }).width : dpi / 72;
        const scale = fitScale(page, want);
        canvas = await renderPage(page, scale, background, { signal });
        page.cleanup();
        if (o.gray) {
          const g = canvas.getContext("2d")!, img = g.getImageData(0, 0, canvas.width, canvas.height), d = img.data;
          for (let k = 0; k < d.length; k += 4) d[k] = d[k + 1] = d[k + 2] = Math.round(0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2]);
          g.putImageData(img, 0, 0);
        }
        let blob: Blob;
        if (enc) {
          const off = new OffscreenCanvas(canvas.width, canvas.height);
          off.getContext("2d")!.drawImage(canvas, 0, 0);
          blob = await enc.encode(off, o.format as "avif", quality);
        } else blob = await canvasToBlob(canvas, type, quality); // Safari writes PNG when asked for WebP: the name follows what it got.
        out.push({
          name: `${baseName(file.name)}-${String(i + 1).padStart(pad, "0")}.${EXT[blob.type] ?? EXT[type]}`,
          blob,
          note: scale < want ? `lowerDpi:${Math.floor(scale * 72)}` : undefined,
        });
      } catch (e) {
        if (signal?.aborted) throw signal.reason;
        first ??= e;
        skipped.push({ file: file.name, page: i + 1, code: toPdfError(e, file.name).code });
      } finally {
        if (canvas) canvas.width = canvas.height = 0;
      }
      progress?.(k + 1, pages.length);
    }
    if (!out.length) throw first;
    if (skipped.length) out[0].skipped = skipped;
    return out;
  } finally {
    await closePdf(doc);
  }
}

// Figures mode: each chart, diagram and photo on the chosen pages, cropped out of the
// page drawn at `figDpi` and named from its caption ("report-p3-figure-2-revenue-by-quarter.png").
// A page that can't be drawn that sharp is drawn at the most that fits, and says so.
type FigureOptions = { figDpi: string; figMin: number; figVector: boolean; format: string; pageRange?: string; quality?: number };
export async function extractFigures(file: File, o: FigureOptions, progress?: Progress, signal?: AbortSignal): Promise<Output[]> {
  const doc = await openPdf(await file.arrayBuffer());
  try {
    const pages = [...pageSet(o.pageRange, doc.numPages)].sort((a, b) => a - b);
    if (!pages.length) throw new PdfError("bad_ranges", file.name);
    const layouts = await documentLayout(doc, (i) => progress?.(i / 2, doc.numPages));
    const dpi = Math.min(MAX_IMAGE_DPI, Math.max(72, Number(o.figDpi) || 300));
    const quality = o.quality && o.quality > 0 ? Math.min(100, o.quality) / 100 : 0.92;
    const kit = KIT_FORMATS.has(o.format);
    const type = kit ? `image/${o.format}` : IMAGE_TYPES[o.format as keyof typeof IMAGE_TYPES] ?? IMAGE_TYPES.png;
    const enc = kit ? await import("@/lib/kit/lib/img") : null;
    const out: Output[] = [];
    const used = new Set<string>();
    for (const [k, i] of pages.entries()) {
      signal?.throwIfAborted();
      const layout = layouts[i];
      const found = figureBoxes(layout, { vector: o.figVector, min: Math.max(8, o.figMin) });
      if (!found.length) continue;
      const page = await doc.getPage(i + 1);
      const want = dpi / 72;
      const scale = fitScale(page, want, layout.rotation);
      const canvas = await renderPage(page, scale, "#ffffff", { signal, rotation: layout.rotation });
      page.cleanup();
      try {
        for (const [n, f] of found.entries()) {
          const x = Math.floor(f.x0 * scale), y = Math.floor(f.y0 * scale);
          const w = Math.max(1, Math.min(canvas.width - x, Math.ceil((f.x1 - f.x0) * scale))), h = Math.max(1, Math.min(canvas.height - y, Math.ceil((f.y1 - f.y0) * scale)));
          const crop = document.createElement("canvas");
          crop.width = w;
          crop.height = h;
          crop.getContext("2d")!.drawImage(canvas, x, y, w, h, 0, 0, w, h);
          let blob: Blob;
          if (enc) {
            const off = new OffscreenCanvas(w, h);
            off.getContext("2d")!.drawImage(crop, 0, 0);
            blob = await enc.encode(off, o.format as "avif", quality);
          } else blob = await canvasToBlob(crop, type, quality);
          crop.width = crop.height = 0;
          const words = f.caption.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 60).replace(/-$/, "");
          let stem = `${baseName(file.name)}-p${i + 1}-${words || `figure-${n + 1}`}`;
          for (let c = 2; used.has(stem); c++) stem = `${stem.replace(/-\d+$/, "")}-${c}`;
          used.add(stem);
          out.push({ name: `${stem}.${EXT[blob.type] ?? EXT[type]}`, blob, note: scale < want ? `lowerDpi:${Math.floor(scale * 72)}` : undefined });
        }
      } finally {
        canvas.width = canvas.height = 0;
      }
      progress?.(0.5 + (k + 1) / pages.length / 2, 1);
    }
    if (!out.length) throw new PdfError("no_images", file.name);
    return out;
  } finally {
    await closePdf(doc);
  }
}

// Pulls out the pictures stored in the file, each once: JPEGs byte for byte,
// the rest as PNG with their soft mask as alpha. Palettes, ICC profiles, PNG
// predictors, 16-bit and CMYK samples are read as Compress reads them.
// Pictures smaller than `minSide` × `minSide` pixels in area (64 by default:
// icons and spacers) are left out; 0 keeps every one.
export async function extractImages(file: File, signal?: AbortSignal, minSide = 64): Promise<Output[]> {
  const { doc } = await openForEdit(await bytesOf(file), file.name);
  const ctx = doc.context;
  const { readImage, colourOf, filterNames, num } = await import("./optimize");
  // Soft masks are other images' alpha, not pictures of their own.
  const masks = new Set<string>();
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    const m = obj instanceof PDFRawStream ? obj.dict.get(PDFName.of("SMask")) : undefined;
    if (m instanceof PDFRef) masks.add(m.toString());
  }
  const seen = new Set<string>();
  const out: Output[] = [];
  // Raw image bytes do not include the soft mask or decode parameters.
  // Compare the exported asset after decoding, so distinct alpha is preserved.
  async function emit(bytes: Uint8Array, ext: "jpg" | "png") {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
    const key = `${ext}:${digest.join(",")}`;
    if (seen.has(key)) return;
    seen.add(key);
    const type = ext === "jpg" ? "image/jpeg" : "image/png";
    out.push({ name: `${baseName(file.name)}-image-${out.length + 1}.${ext}`, blob: new Blob([bytes as BlobPart], { type }) });
  }
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    signal?.throwIfAborted();
    if (!(obj instanceof PDFRawStream) || masks.has(ref.toString())) continue;
    const d = obj.dict;
    if (d.get(PDFName.of("Subtype")) !== PDFName.of("Image") || d.lookup(PDFName.of("ImageMask"))) continue;
    const w = num(d, "Width"), h = num(d, "Height");
    if (!w || !h || w * h < minSide * minSide) continue; // icons and spacer pixels
    const smask = d.lookup(PDFName.of("SMask"));
    const filters = filterNames(d);
    if (filters.length === 1 && filters[0] === "/DCTDecode" && !(smask instanceof PDFRawStream)) {
      await emit(obj.contents, "jpg");
      continue;
    }
    const colour = colourOf(ctx, d.get(PDFName.of("ColorSpace")));
    let px = colour && (await readImage(obj, w, h, colour).catch(() => null));
    let alpha: Uint8Array | undefined;
    if (!px) {
      // Lab, Separation, DeviceN, JPEG 2000, JBIG2, CCITT: pdf.js decodes them.
      const got = await decodeByPdfjs(ctx, obj, w, h).catch(() => null);
      if (!got) continue;
      px = got.px;
      alpha = got.alpha;
    } else if (smask instanceof PDFRawStream) {
      const mw = num(smask.dict, "Width"), mh = num(smask.dict, "Height");
      let m = mw && mh ? await readImage(smask, mw, mh, { n: 1, space: PDFName.of("DeviceGray") }).catch(() => null) : null;
      if (m && (m.w !== w || m.h !== h)) m = resample(m, w, h);
      alpha = m?.data;
    }
    if (px.ch === 4) px = cmykToRgb(px);
    const png = encodePng(px as Pixels & { ch: 1 | 3 }, alpha);
    await emit(png, "png");
  }
  if (!out.length) throw new PdfError("no_images", file.name);
  return out;
}

// ── Table-ish layout: split lines into cells by wide gaps, then align columns.
type Cell = { x: number; text: string; bold: boolean };

function lineCells(line: Line): Cell[] {
  const cells: Cell[] = [];
  let cur: Cell | null = null;
  let lastEnd = -Infinity;
  for (const r of line.runs) {
    const gap = r.x - lastEnd;
    if (!cur || gap > Math.max(r.size * 1.2, 9)) {
      cur = { x: r.x, text: r.text, bold: r.bold };
      cells.push(cur);
    } else cur.text += (gap > r.size * 0.18 && !cur.text.endsWith(" ") ? " " : "") + r.text;
    lastEnd = r.x + r.w;
  }
  return cells.map((c) => ({ ...c, text: c.text.replace(/\s+/g, " ").trim() })).filter((c) => c.text);
}

function columnAnchors(rows: Cell[][], tolerance: number) {
  const xs = rows.flat().map((c) => c.x).sort((a, b) => a - b);
  const anchors: number[] = [];
  for (const x of xs) {
    const last = anchors[anchors.length - 1];
    if (last === undefined || x - last > tolerance) anchors.push(x);
  }
  return anchors;
}

function toGrid(lines: Line[]): (Cell | null)[][] {
  const rows = lines.map(lineCells);
  const size = lines.length ? lines.reduce((s, l) => s + l.size, 0) / lines.length : 10;
  const anchors = columnAnchors(rows, size * 2);
  return rows.map((cells) => {
    const row: (Cell | null)[] = new Array(anchors.length).fill(null);
    for (const c of cells) {
      let best = 0;
      for (let k = 1; k < anchors.length; k++) if (Math.abs(anchors[k] - c.x) < Math.abs(anchors[best] - c.x)) best = k;
      while (row[best] && best < anchors.length - 1) best++;
      row[best] = row[best] ? { ...row[best]!, text: `${row[best]!.text} ${c.text}` } : c;
    }
    return row;
  });
}

function asNumber(text: string): number | null {
  const t = text.replace(/[\s ]/g, "");
  if (!/^[-+(]?[$€£¥₹]?\d[\d,.]*%?\)?$/.test(t)) return null;
  const neg = t.startsWith("-") || t.startsWith("(");
  let core = t.replace(/[^\d.,]/g, "");
  if (/,\d{1,2}$/.test(core) && core.includes(".")) core = core.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(core)) core = core.replace(/\./g, "").replace(",", ".");
  else core = core.replace(/,/g, "");
  const n = Number(core);
  if (!Number.isFinite(n)) return null;
  const v = t.endsWith("%") || t.endsWith("%)") ? n / 100 : n;
  return neg ? -v : v;
}

// ── PDF → Excel
// A file name as a sheet name Excel accepts: none of * ? : \ / [ ], no
// apostrophe at either end, at most 31 characters, and not "History",
// which Excel keeps for itself.
export function sheetName(stem: string) {
  const name = stem.replace(/[*?:\\/[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31).replace(/^'+|'+$/g, "").trim();
  return !name ? "Sheet1" : name.toLowerCase() === "history" ? `${name} 1` : name;
}

// A statement in a document's tables: the tables joined across pages, and the one list
// of transactions (several tables with one header are one list) with the tables it came from.
type SheetsMod = typeof import("./sheets");
const cellRows = (t: Table) => grid(t).map((r) => r.map((c) => c?.text.replace(/\s*\n\s*/g, " ") ?? ""));
function findStatement(layouts: Layout[], joinTables: SheetsMod["joinTables"], readStatement: SheetsMod["readStatement"]) {
  const perPage = layouts.flatMap((l, page) => l.tables.map((t, k) => ({ page, rows: cellRows(t), first: k === 0, last: k === l.tables.length - 1 })));
  const tables = joinTables(perPage);
  const context = layouts.flatMap((l) => l.lines.map((x) => x.text));
  // The tables that read as transactions (a date, money in and out or an amount, a balance).
  const found = tables.map((t) => readStatement(t.rows, context));
  const firstAt = found.findIndex((s) => s);
  const key = (r: string[]) => r.map((c) => c.trim().toLowerCase()).join("|");
  const parts = firstAt < 0 ? [] : tables.map((t, i) => (found[i] && key(t.rows[0]) === key(tables[firstAt].rows[0]) ? i : -1)).filter((i) => i >= 0);
  const st = parts.length ? readStatement([tables[parts[0]].rows[0], ...parts.flatMap((i) => tables[i].rows.slice(1))], context) : null;
  return { tables, st, parts };
}

type ExcelOptions = { sheetPer: string; excelMode?: string; excelFormat?: string; totalsCheck?: boolean; payeeRules?: string };

export async function pdfToExcel(file: File, o: ExcelOptions, progress?: Progress): Promise<Output[]> {
  const [ExcelJS, { joinTables, checkTable, readStatement, cellNumber }] = await Promise.all([import("exceljs").then((m) => m.default), import("./sheets")]);
  const { parseRules, categoryOf } = await import("./sheets");
  const doc = await openPdf(await file.arrayBuffer());
  const layouts = await documentLayout(doc, (i) => progress?.(i, doc.numPages));
  await closePdf(doc);
  const wb = new ExcelJS.Workbook();
  wb.creator = "AllKit";
  const thin = { style: "thin" as const };
  const textRows = (t: Table) => grid(t).map((r) => r.map((c) => c?.text.replace(/\s*\n\s*/g, " ") ?? ""));
  // Checked cells: green when they add up, red with the right figure in a note when they don't.
  const checks: (import("./sheets").Check & { sheet: string; cell: string })[] = [];
  const mark = (ws: import("exceljs").Worksheet, row: number, col: number, c: import("./sheets").Check) => {
    const cell = ws.getCell(row, col);
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: c.ok ? "FFD9F2E6" : "FFFAD4D4" } };
    if (!c.ok) cell.note = `${c.kind === "total" ? "Adds up to" : "Expected"} ${Math.round(c.computed * 100) / 100}`;
    checks.push({ ...c, sheet: ws.name, cell: cell.address });
  };
  const put = (cell: import("exceljs").Cell, text: string, bold: boolean) => {
    const v = asNumber(text);
    cell.value = v ?? text;
    if (bold) cell.font = { bold: true };
    if (v !== null && /%\)?$/.test(text)) cell.numFmt = "0.##%";
  };
  let tableNo = 0;
  const write = (ws: import("exceljs").Worksheet, layout: Layout) => {
    const widths: number[] = [];
    const fit = (k: number, chars: number) => (widths[k] = Math.max(widths[k] ?? 8, Math.min(60, chars + 2)));
    for (const part of flow(layout)) {
      if (part.kind === "lines") {
        for (const row of toGrid(part.lines)) {
          const added = ws.addRow([]);
          row.forEach((c, k) => {
            if (!c) return;
            put(added.getCell(k + 1), c.text, c.bold);
            fit(k, c.text.length);
          });
        }
        continue;
      }
      // Detected tables keep their cells, merges and borders.
      const t = part.table;
      const top = ws.rowCount + 1;
      for (let r = 0; r < t.rows; r++) ws.addRow([]);
      for (const c of t.cells) {
        const cell = ws.getCell(top + c.row, c.col + 1);
        if (c.text) put(cell, c.text, c.bold);
        if (t.ruled) cell.border = { top: thin, left: thin, bottom: thin, right: thin };
        else if (c.row === 0) cell.border = { top: thin, bottom: thin };
        else if (c.row + c.rowSpan === t.rows) cell.border = { bottom: thin };
        if (c.lines.length > 1) cell.alignment = { wrapText: true, vertical: "top" };
        if (c.rowSpan > 1 || c.colSpan > 1) ws.mergeCells(top + c.row, c.col + 1, top + c.row + c.rowSpan - 1, c.col + c.colSpan);
        if (c.colSpan === 1) fit(c.col, Math.max(...c.lines.map((l) => l.text.length), 0));
      }
      if (o.totalsCheck) for (const c of checkTable(textRows(t), tableNo)) mark(ws, top + c.row, c.col + 1, c);
      tableNo++;
      ws.addRow([]);
    }
    widths.forEach((w, k) => (ws.getColumn(k + 1).width = w));
  };
  const stem = baseName(file.name);
  const notes: string[] = [];
  if (o.excelMode === "statement") {
    // A statement: its transactions on one sheet, a summary that proves them, other tables as data.
    const { tables, st, parts } = findStatement(layouts, joinTables, readStatement);
    const rules = parseRules(o.payeeRules ?? "");
    // Payee rules: one more column, the category of each transaction.
    if (st && rules.length) {
      st.rows[0].push("Category");
      st.rows.slice(1).forEach((r) => r.push(categoryOf(r.join(" "), rules)));
    }
    if (st) {
      const sum = wb.addWorksheet("Summary");
      const ws = wb.addWorksheet("Transactions");
      const { cols, summary } = st;
      const money = new Set([cols.debit, cols.credit, cols.amount, cols.balance].filter((k) => k >= 0));
      st.rows.forEach((r, i) => {
        const added = ws.addRow([]);
        r.forEach((text, k) => {
          if (!text.trim()) return;
          const cell = added.getCell(k + 1);
          if (i === 0) {
            cell.value = text;
            cell.font = { bold: true };
            return;
          }
          const d = cols.dates.indexOf(k) >= 0 ? st.dates[i][cols.dates.indexOf(k)] : null;
          const v = money.has(k) ? cellNumber(text) : null;
          if (d) {
            cell.value = d;
            cell.numFmt = "dd mmm yyyy";
          } else if (v !== null) {
            cell.value = v;
            cell.numFmt = "#,##0.00";
          } else cell.value = text; // references and cheque numbers stay text: leading zeros, 16 digits
        });
      });
      ws.views = [{ state: "frozen", ySplit: 1 }];
      ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: st.rows[0].length } };
      st.rows[0].forEach((_, k) => (ws.getColumn(k + 1).width = cols.dates.includes(k) ? 13 : Math.min(60, Math.max(8, ...st.rows.map((r) => (r[k] ?? "").length + 2)))));
      if (o.totalsCheck) for (const c of checkTable(st.rows, 0)) mark(ws, c.row + 1, c.col + 1, c);
      // The summary works from the Transactions sheet with formulas, so it can be checked, and still holds if a row is fixed.
      const col = (k: number) => ws.getColumn(k + 1).letter;
      const span = (k: number) => `Transactions!${col(k)}2:${col(k)}${st.rows.length}`;
      const inF = cols.amount >= 0 ? `SUMIF(${span(cols.amount)},">0")` : `SUM(${span(cols.credit)})`;
      const outF = cols.amount >= 0 ? `-SUMIF(${span(cols.amount)},"<0")` : `SUMPRODUCT(ABS(${span(cols.debit)}))`;
      const fmt = "#,##0.00";
      const line = (label: string, value: import("exceljs").CellValue, numFmt?: string) => {
        const row = sum.addRow([label, value]);
        if (numFmt) row.getCell(2).numFmt = numFmt;
        return row;
      };
      sum.addRow(["Statement", stem]).font = { bold: true };
      if (summary.from && summary.to) {
        line("From", summary.from, "dd mmm yyyy");
        line("To", summary.to, "dd mmm yyyy");
      }
      line("Transactions", summary.count);
      const at = sum.rowCount + 1;
      line("Opening balance", summary.opening, fmt);
      line("Money in", { formula: inF, result: summary.moneyIn }, fmt);
      line("Money out", { formula: outF, result: summary.moneyOut }, fmt);
      line("Opening + in − out", { formula: `B${at}+B${at + 1}-B${at + 2}`, result: summary.computed }, fmt).font = { bold: true };
      line("Closing balance", summary.closing, fmt).font = { bold: true };
      if (summary.statedOpening !== null) line("Opening balance printed on the statement", summary.statedOpening, fmt);
      if (summary.statedClosing !== null) line("Closing balance printed on the statement", summary.statedClosing, fmt);
      const res = sum.addRow(["Result", summary.ok ? "Adds up: every transaction is accounted for" : "Doesn't add up: a transaction may be missing or misread. Compare the marked rows with the PDF."]);
      res.getCell(2).font = { bold: true, color: { argb: summary.ok ? "FF12763F" : "FFC0262D" } };
      sum.getColumn(1).width = 40;
      sum.getColumn(2).width = 24;
      checks.push({ table: 0, row: 0, col: 0, kind: "statement", stated: summary.closing, computed: summary.computed, ok: summary.ok, sheet: "Summary", cell: `B${at + 3}` });
      notes.push(`stmt:${summary.opening}:${summary.moneyIn}:${summary.moneyOut}:${summary.closing}:${summary.ok ? 1 : 0}`);
    } else notes.push("stmt:none");
    // Every other table, as data, so nothing on the statement is lost.
    tables.forEach((t, n) => {
      if (st && parts.includes(n)) return;
      const ws = wb.addWorksheet(sheetName(`Table ${n + 1}`));
      t.rows.forEach((r) => {
        const added = ws.addRow([]);
        r.forEach((text, k) => text && put(added.getCell(k + 1), text, false));
      });
    });
    if (!tables.length) layouts.forEach((l, i) => write(wb.addWorksheet(`Page ${i + 1}`), l));
  } else if (o.excelMode === "tables") {
    // Each table as data, joined where it runs on to the next page: one sheet each, its header frozen and filterable.
    const perPage = layouts.flatMap((l, page) => l.tables.map((t, k) => ({ page, rows: textRows(t), first: k === 0, last: k === l.tables.length - 1 })));
    const tables = joinTables(perPage);
    tables.forEach((t, n) => {
      const pages = t.pages.length > 1 ? `p${t.pages[0] + 1}-${t.pages[t.pages.length - 1] + 1}` : `p${t.pages[0] + 1}`;
      const ws = wb.addWorksheet(sheetName(`Table ${n + 1} (${pages})`));
      const head = t.rows[0].every((c) => !c.trim() || asNumber(c) === null);
      t.rows.forEach((r, i) => {
        const added = ws.addRow([]);
        r.forEach((text, k) => text && put(added.getCell(k + 1), text, head && i === 0));
      });
      if (head) {
        ws.views = [{ state: "frozen", ySplit: 1 }];
        ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: Math.max(1, t.rows[0].length) } };
      }
      t.rows[0].forEach((_, k) => (ws.getColumn(k + 1).width = Math.min(60, Math.max(8, ...t.rows.map((r) => (r[k] ?? "").length + 2)))));
      if (o.totalsCheck) for (const c of checkTable(t.rows, n)) mark(ws, c.row + 1, c.col + 1, c);
    });
    // No tables at all: the page as it is, rather than an empty workbook.
    if (!tables.length) layouts.forEach((l, i) => write(wb.addWorksheet(`Page ${i + 1}`), l));
  } else if (o.sheetPer === "document") {
    const ws = wb.addWorksheet(sheetName(stem));
    layouts.forEach((l, i) => {
      write(ws, l);
      if (i < layouts.length - 1) ws.addRow([]);
    });
  } else {
    layouts.forEach((l, i) => write(wb.addWorksheet(`Page ${i + 1}`), l));
  }
  // The checks, listed: where, what kind, the figure given, the right one.
  if (checks.length) {
    const ws = wb.addWorksheet("Checks");
    ws.addRow(["Sheet", "Cell", "Check", "In the PDF", "Adds up to", "Result"]).font = { bold: true };
    for (const c of checks) {
      const kind = c.kind === "total" ? "Total" : c.kind === "balance" ? "Running balance" : "Opening + in − out = closing";
      const row = ws.addRow([c.sheet, c.cell, kind, c.stated, Math.round(c.computed * 100) / 100, c.ok ? "OK" : "Doesn't add up"]);
      row.getCell(6).font = { bold: !c.ok, color: { argb: c.ok ? "FF12763F" : "FFC0262D" } };
    }
    [16, 8, 28, 14, 14, 16].forEach((w, k) => (ws.getColumn(k + 1).width = w));
    ws.views = [{ state: "frozen", ySplit: 1 }];
  }
  if (checks.length) notes.unshift(`totals:${checks.length}:${checks.filter((c) => !c.ok).length}`);
  const note = notes.length ? notes.join(";") : undefined;
  const table = tablePreview(wb, checks);
  if (o.excelFormat === "csv") {
    // One CSV per sheet (Excel opens UTF-8 with its byte-order mark), zipped by the workspace when there are several.
    const out: Output[] = [];
    for (const ws of wb.worksheets) {
      const buf = await wb.csv.writeBuffer({ sheetName: ws.name, formatterOptions: { writeBOM: true } });
      const name = wb.worksheets.length > 1 ? `${stem}-${ws.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "")}.csv` : `${stem}.csv`;
      out.push({ name, blob: new Blob([buf], { type: "text/csv" }), note, ...(out.length ? {} : { table }) });
    }
    return out;
  }
  const buf = await wb.xlsx.writeBuffer();
  return [{
    name: `${stem}.xlsx`,
    blob: new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    note,
    table,
  }];
}

// Several statements into one workbook: every transaction on one sheet by date, a Summary that
// proves each statement and the chain between them (closing balance = next opening balance),
// and, with payee rules typed, a category for each transaction and its totals.
export async function readStatementFile(file: File, progress?: Progress) {
  const { joinTables, readStatement } = await import("./sheets");
  const doc = await openPdf(await file.arrayBuffer());
  const layouts = await documentLayout(doc, (i) => progress?.(i, doc.numPages));
  await closePdf(doc);
  return { stem: baseName(file.name), st: findStatement(layouts, joinTables, readStatement).st };
}

export async function statementsToExcel(read: { stem: string; st: import("./sheets").Statement }[], o: { excelFormat?: string; payeeRules?: string }): Promise<Output[]> {
  const [ExcelJS, S] = await Promise.all([import("exceljs").then((m) => m.default), import("./sheets")]);
  const rules = S.parseRules(o.payeeRules ?? "");
  const items = read.map((r) => ({ source: r.stem, summary: r.st.summary, st: r.st }));
  const { order, links } = S.chainStatements(items);
  const { rows, duplicates } = S.mergeTransactions(order.map((x) => S.transactionsOf(x.st, x.source)));
  const wb = new ExcelJS.Workbook();
  wb.creator = "AllKit";
  const fmt = "#,##0.00", bold = { bold: true };
  const colour = (ok: boolean) => ({ bold: true, color: { argb: ok ? "FF12763F" : "FFC0262D" } });
  const sum = wb.addWorksheet("Summary");
  sum.addRow(["Statement", "From", "To", "Transactions", "Opening", "Money in", "Money out", "Closing", "Adds up", "Opening = previous closing"]).font = bold;
  order.forEach((x, i) => {
    const m = x.summary, link = i ? links[i - 1] : null;
    const row = sum.addRow([x.source, m.from, m.to, m.count, m.opening, m.moneyIn, m.moneyOut, m.closing, m.ok ? "Yes" : "No", link ? (link.ok ? "Yes" : `No: previous closes at ${link.closing.toFixed(2)}`) : ""]);
    [2, 3].forEach((c) => (row.getCell(c).numFmt = "dd mmm yyyy"));
    [5, 6, 7, 8].forEach((c) => (row.getCell(c).numFmt = fmt));
    row.getCell(9).font = colour(m.ok);
    if (link) row.getCell(10).font = colour(link.ok);
  });
  const bad = links.filter((l) => !l.ok).length, off = order.filter((x) => !x.summary.ok).length;
  sum.addRow([]);
  const res = sum.addRow([
    "Result",
    !bad && !off ? "Every statement adds up and each one opens where the one before it closed: nothing is missing."
      : [off ? `${off} statement${off > 1 ? "s don't" : " doesn't"} add up.` : "", bad ? `${bad} balance${bad > 1 ? "s don't" : " doesn't"} carry over: a statement may be missing between them.` : ""].filter(Boolean).join(" "),
  ]);
  res.font = colour(!bad && !off);
  if (duplicates) sum.addRow(["Repeated lines left out", duplicates]);
  [30, 13, 13, 13, 14, 14, 14, 14, 10, 34].forEach((w, k) => (sum.getColumn(k + 1).width = w));
  const ws = wb.addWorksheet("Transactions");
  const head = ["Date", "Description", "Money in", "Money out", "Balance", ...(rules.length ? ["Category"] : []), "Statement"];
  ws.addRow(head).font = bold;
  for (const t of rows) {
    const row = ws.addRow([t.date, t.text, t.moneyIn || null, t.moneyOut || null, t.balance, ...(rules.length ? [S.categoryOf(t.text, rules)] : []), t.source]);
    row.getCell(1).numFmt = "dd mmm yyyy";
    [3, 4, 5].forEach((c) => (row.getCell(c).numFmt = fmt));
  }
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: head.length } };
  [13, 44, 14, 14, 14, ...(rules.length ? [18] : []), 28].forEach((w, k) => (ws.getColumn(k + 1).width = w));
  // Per category, with formulas so a fixed category on the Transactions sheet changes the totals.
  if (rules.length) {
    const cat = wb.addWorksheet("Categories");
    cat.addRow(["Category", "Money in", "Money out"]).font = bold;
    const names = [...new Set([...rules.map((r) => r.category), ""])];
    const last = rows.length + 1;
    names.forEach((name) => {
      const at = cat.rowCount + 1;
      const key = name ? `A${at}` : `""`;
      const row = cat.addRow([name || "(none)", { formula: `SUMIF(Transactions!F2:F${last},${key},Transactions!C2:C${last})`, result: 0 }, { formula: `SUMIF(Transactions!F2:F${last},${key},Transactions!D2:D${last})`, result: 0 }]);
      row.getCell(2).numFmt = fmt;
      row.getCell(3).numFmt = fmt;
      const mine = rows.filter((t) => S.categoryOf(t.text, rules) === name);
      row.getCell(2).value = { formula: (row.getCell(2).value as { formula: string }).formula, result: Math.round(mine.reduce((n, t) => n + t.moneyIn, 0) * 100) / 100 };
      row.getCell(3).value = { formula: (row.getCell(3).value as { formula: string }).formula, result: Math.round(mine.reduce((n, t) => n + t.moneyOut, 0) * 100) / 100 };
    });
    [24, 16, 16].forEach((w, k) => (cat.getColumn(k + 1).width = w));
  }
  const note = `stmts:${order.length}:${bad}:${off}:${duplicates}`;
  const stem = `statements-${order.length}`;
  const table = tablePreview(wb, []);
  if (o.excelFormat === "csv") {
    const buf = await wb.csv.writeBuffer({ sheetName: "Transactions", formatterOptions: { writeBOM: true } });
    return [{ name: `${stem}.csv`, blob: new Blob([buf], { type: "text/csv" }), note, table }];
  }
  const buf = await wb.xlsx.writeBuffer();
  return [{ name: `${stem}.xlsx`, blob: new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), note, table }];
}

// The rows to show before download: a statement's Transactions, else the first
// sheet with more than a line in it; 12 rows of up to 8 columns, as Excel shows them.
const PREVIEW_ROWS = 12, PREVIEW_COLS = 8;
function tablePreview(wb: import("exceljs").Workbook, checks: { sheet: string; cell: string; ok: boolean }[]): import("./common").TablePreview | undefined {
  const ws = wb.getWorksheet("Transactions") ?? wb.worksheets.find((w) => w.actualRowCount > 1) ?? wb.worksheets[0];
  if (!ws || !ws.actualRowCount) return undefined;
  const shown = (v: import("exceljs").CellValue, numFmt?: string): string => {
    if (v === null || v === undefined) return "";
    if (v instanceof Date) return v.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
    if (typeof v === "number") return numFmt?.includes("0.00") ? v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : v.toLocaleString();
    if (typeof v === "object") {
      if ("result" in v) return shown(v.result as import("exceljs").CellValue, numFmt);
      if ("richText" in v) return v.richText.map((x) => x.text).join("");
      if ("text" in v) return String(v.text);
    }
    return String(v);
  };
  const width = Math.min(PREVIEW_COLS, Math.max(1, ws.actualColumnCount));
  const rows: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    if (rows.length >= PREVIEW_ROWS) return;
    rows.push(Array.from({ length: width }, (_, k) => { const c = row.getCell(k + 1); return shown(c.value, c.numFmt); }));
  });
  // Marks on this sheet, by where their row landed in the preview.
  const at = new Map<number, number>();
  let i = 0;
  ws.eachRow({ includeEmpty: false }, (row) => { if (i < PREVIEW_ROWS) at.set(row.number, i++); });
  const marks = checks.filter((c) => c.sheet === ws.name).flatMap((c) => {
    const m = /^([A-Z]+)(\d+)$/.exec(c.cell);
    if (!m) return [];
    const col = [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1, r = at.get(+m[2]);
    return r === undefined || col >= width ? [] : [{ r, c: col, ok: c.ok }];
  });
  return { sheet: ws.name, rows, total: ws.actualRowCount, marks };
}

// ── PDF → Markdown
function mdEscape(s: string) {
  return s.replace(/([\\`*_[\]#|])/g, "\\$1");
}

function tableMd(lines: Line[]) {
  const grid = toGrid(lines);
  const width = Math.max(...grid.map((r) => r.length));
  const rows = grid.map((r) => Array.from({ length: width }, (_, k) => mdEscape(r[k]?.text ?? "")));
  const head = `| ${rows[0].join(" | ")} |`;
  const sep = `| ${rows[0].map(() => "---").join(" | ")} |`;
  return [head, sep, ...rows.slice(1).map((r) => `| ${r.join(" | ")} |`)].join("\n");
}

function detectedTableMd(t: Table) {
  const cell = (c: { text: string } | null) => mdEscape(c?.text ?? "").replace(/\n/g, " ");
  const rows = grid(t).map((r) => `| ${r.map(cell).join(" | ")} |`);
  return [rows[0], `| ${new Array(t.cols).fill("---").join(" | ")} |`, ...rows.slice(1)].join("\n");
}

// Bold, italics and links; spaces stay outside the markers so they parse.
function inlineMd(list: Span[], plainBold = false) {
  return list.map((sp) => {
    if (sp.br) return "  \n";
    const [, lead, core, trail] = sp.text.match(/^(\s*)(.*?)(\s*)$/)!;
    if (!core) return sp.text;
    let t = mdEscape(core);
    if (sp.italic) t = `*${t}*`;
    if (sp.bold && !plainBold) t = `**${t}**`;
    if (sp.link) t = `[${t}](${sp.link.replace(/[()\s]/g, encodeURIComponent)})`;
    return lead + t + trail;
  }).join("");
}

function linesMd(lines: Line[], body: number, chunks: string[]) {
  // Runs of 3+ lines with 3+ aligned cells become tables.
  let i = 0;
  while (i < lines.length) {
    let j = i;
    while (j < lines.length && lineCells(lines[j]).length >= 3) j++;
    if (j - i >= 3) {
      chunks.push(tableMd(lines.slice(i, j)));
      i = j;
      continue;
    }
    let k = i;
    while (k < lines.length && !(lineCells(lines[k]).length >= 3 && k + 2 < lines.length && lineCells(lines[k + 1]).length >= 3 && lineCells(lines[k + 2]).length >= 3)) k++;
    if (k === i) k = i + 1;
    for (const b of blocks(lines.slice(i, k), body)) {
      const list = spans(b.lines);
      if (b.kind === "heading") chunks.push(`${"#".repeat(b.level ?? 2)} ${inlineMd(list, true)}`);
      else if (b.kind === "list") {
        const m = b.text.match(/^([•◦▪●○■\-–*]|\d{1,3}[.)]|[a-z][.)])\s+(.*)$/i);
        const ordered = m && /\d/.test(m[1]);
        const text = inlineMd(m ? dropChars(list, b.text.length - m[2].length) : list);
        chunks.push(`${ordered ? `${m![1].replace(")", ".")}` : "-"} ${text}`);
      } else chunks.push(inlineMd(list));
    }
    i = k;
  }
}

// Headers and footers are left out; columns are read one after the other.
export function pagesToMarkdown(layouts: PageLayout[], pageBreaks: boolean) {
  const body = bodySizeOf(layouts.map((l) => ({ lines: allLines(l) })));
  const parts: string[] = [];
  layouts.forEach((layout, pi) => {
    const chunks: string[] = [];
    for (const item of layout.sections.flatMap((s) => s.columns.flatMap((c) => c.items))) {
      if (item.kind === "table") chunks.push(detectedTableMd(item.table));
      else if (item.kind === "lines") linesMd(item.lines, body, chunks);
    }
    // Consecutive list items sit together; everything else is separated by a blank line.
    let md = chunks.join("\n\n");
    for (let prev = ""; prev !== md; ) {
      prev = md;
      md = md.replace(/(^|\n)((?:- |\d+\. )[^\n]*)\n\n(?=(?:- |\d+\. ))/g, "$1$2\n");
    }
    parts.push(md);
    if (pageBreaks && pi < layouts.length - 1) parts.push(`\n---\n<!-- page ${pi + 2} -->`);
  });
  return parts.join("\n\n").trim() + "\n";
}

export async function pdfToMarkdown(file: File, o: { pageBreaks: boolean }, progress?: Progress): Promise<Output[]> {
  const doc = await openPdf(await file.arrayBuffer());
  const layouts = await documentLayout(doc, (i) => progress?.(i, doc.numPages));
  await closePdf(doc);
  const md = pagesToMarkdown(layouts, o.pageBreaks);
  if (!md.trim()) throw new PdfError("no_text", file.name);
  return [{ name: `${baseName(file.name)}.md`, blob: new Blob([md], { type: "text/markdown" }) }];
}

// ── PDF → Word (in ./word.ts)
export { pdfToWord } from "./word";

// ── PDF → PowerPoint
// With editable text, each slide is built in layers: the page's vector art
// (drawn without its text or pictures) as the background, each picture as
// its own image, and the text as text boxes in its own colours on top.
export async function pdfToPpt(file: File, o: { pptText: boolean; quality?: string }, progress?: Progress): Promise<Output[]> {
  const PptxGenJS = (await import("pptxgenjs")).default;
  const pdf = await openPdf(await bytesOf(file));
  const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
  const inch = (pt: number) => pt / 72;
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "PDF", width: inch(first.width), height: inch(first.height) });
  pptx.layout = "PDF";
  // "high": twice the resolution (288 dpi), within the device's canvas limit.
  const SCALE = o.quality === "high" ? 4 : 2;
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const v = page.getViewport({ scale: 1 });
    // A page of another shape is fitted whole and centred, never stretched:
    // one scale both ways, with the room left over at the sides or the ends.
    const k = Math.min(first.width / v.width, first.height / v.height);
    const same = Math.abs(first.width / v.width - first.height / v.height) < 0.005 * k;
    const sx = k, sy = k;
    const ox = same ? 0 : (first.width - v.width * k) / 2, oy = same ? 0 : (first.height - v.height * k) / 2;
    const slide = pptx.addSlide();
    // The page drawing: the slide's background, or a picture in the fitted area.
    const behind = (data: string) => {
      if (same) slide.background = { data };
      else slide.addImage({ data, x: inch(ox), y: inch(oy), w: inch(v.width * k), h: inch(v.height * k) });
    };
    if (!o.pptText) {
      behind(await imageData(await renderPage(page, SCALE), "jpg"));
    } else {
      const { figures, ops } = await slidePictures(page);
      const art = await slideRender(page, SCALE, ops);
      if (!blank(art)) behind(await imageData(art, "jpg"));
      if (figures.length) {
        const shown = await slideRender(page, SCALE, new Set());
        const sc = shown.width / v.width;
        for (const f of figures) {
          const w = Math.max(1, Math.round((f.x1 - f.x0) * sc));
          const h = Math.max(1, Math.round((f.y1 - f.y0) * sc));
          const crop = document.createElement("canvas");
          crop.width = w;
          crop.height = h;
          crop.getContext("2d")!.drawImage(shown, Math.round(f.x0 * sc), Math.round(f.y0 * sc), w, h, 0, 0, w, h);
          // Flat pictures (logos, charts) stay sharp as PNG; photos, where PNG
          // comes out much larger, go to JPEG.
          const png = await imageData(crop, "png");
          const jpg = await imageData(crop, "jpg");
          slide.addImage({
            data: png.length <= jpg.length * 2 ? png : jpg,
            x: inch(ox + f.x0 * sx), y: inch(oy + f.y0 * sy), w: inch((f.x1 - f.x0) * sx), h: inch((f.y1 - f.y0) * sy),
          });
        }
      }
      const scale = k;
      for (const l of (await pageText(page)).lines) {
        for (const seg of lineSegments(l)) {
          slide.addText(
            seg.pieces.map((p) => ({
              text: p.text,
              options: { color: p.color, bold: p.bold, italic: p.italic, fontFace: p.font, fontSize: Math.max(4, p.size * scale), ...(p.hidden ? { transparency: 100 } : {}) },
            })),
            {
              x: inch(ox + seg.x * sx), y: inch(oy + l.y * sy), w: inch(Math.max(seg.w, l.size) * sx * 1.04), h: inch(l.size * 1.3 * sy),
              fontSize: Math.max(4, l.size * scale), margin: 0, valign: "top", fit: "none", wrap: false,
            },
          );
        }
      }
    }
    page.cleanup();
    progress?.(i, pdf.numPages);
  }
  await closePdf(pdf);
  const out = await oneParagraphProps((await pptx.write({ outputType: "arraybuffer" })) as ArrayBuffer);
  return [{ name: `${baseName(file.name)}.pptx`, blob: out }];
}

// pptxgenjs writes paragraph properties before every run of a paragraph, but
// a paragraph may have them only once, first; PowerPoint can call the file
// damaged. The ones after a run are dropped (they repeat the first).
async function oneParagraphProps(pptx: ArrayBuffer): Promise<Blob> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(pptx);
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
    const xml = await zip.file(name)!.async("string");
    zip.file(name, xml.replace(/(<\/a:r>)<a:pPr\b[^>]*?(?:\/>|>[\s\S]*?<\/a:pPr>)/g, "$1"));
  }
  return zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", compression: "DEFLATE" });
}

// The page's pictures, as layout.ts finds figures (not tiny, overlaps merged,
// not covering most of the page), and the operators that paint them. Indices
// are into the "print" operator list, the one rendering runs.
async function slidePictures(page: PDFPageProxy): Promise<{ figures: Figure[]; ops: Set<number> }> {
  const { OPS } = await pdfjs();
  const view = page.getViewport({ scale: 1 });
  const { fnArray, argsArray } = await page.getOperatorList({ intent: "print" });
  type M = [number, number, number, number, number, number];
  const mul = (m: M, n: M): M => [
    m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
  ];
  // pdf.js 6 passes matrices as one typed-array argument; older builds passed six numbers.
  const asMatrix = (a: unknown): M => {
    const src = (Array.isArray(a) && a.length === 1 ? a[0] : a) as ArrayLike<number>;
    return [src[0], src[1], src[2], src[3], src[4], src[5]].map(Number) as M;
  };
  const paints = new Set<number>([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);
  const images: { rect: Figure; op: number }[] = [];
  let ctm: M = [1, 0, 0, 1, 0, 0];
  const stack: M[] = [];
  // Annotation appearances (image stamps, signatures) are drawn in their own
  // space, mapped onto the annotation's rectangle; they stay in the background.
  let annotation = 0;
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const a = argsArray[i] as unknown[];
    if (fn === OPS.beginAnnotation) annotation++;
    else if (fn === OPS.endAnnotation) annotation = Math.max(0, annotation - 1);
    else if (annotation) continue;
    else if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = mul(asMatrix(a), ctm);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      if (a[0] && typeof a[0] === "object") ctm = mul(asMatrix(a[0]), ctm);
    } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (paints.has(fn)) {
      // Images fill the unit square of the current matrix.
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => view.convertToViewportPoint(x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]));
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      images.push({ rect: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }, op: i });
    }
  }
  // Figures are clamped to the page: one lying wholly off it comes out empty
  // or inside out, and its picture stays out (OOXML sizes must be positive).
  const figures = figuresOf(images.map((m) => ({ ...m.rect })), view.width, view.height).figures.filter((f) => f.x1 - f.x0 >= 16 && f.y1 - f.y0 >= 16);
  const inside = (f: Figure, r: Figure) => r.x0 >= f.x0 - 3 && r.x1 <= f.x1 + 3 && r.y0 >= f.y0 - 3 && r.y1 <= f.y1 + 3;
  // Compared clamped as the figures are, so a picture partly off the page
  // is still left out of the background.
  const onPage = (r: Figure): Figure => ({
    x0: Math.max(0, r.x0), y0: Math.max(0, r.y0), x1: Math.min(view.width, r.x1), y1: Math.min(view.height, r.y1),
  });
  const ops = new Set(images.filter((m) => figures.some((f) => inside(f, onPage(m.rect)))).map((m) => m.op));
  return { figures, ops };
}

// The page drawn without its text and without the operators in `drop`.
async function slideRender(page: PDFPageProxy, scale: number, drop: Set<number>) {
  const { OPS } = await pdfjs();
  // Within the device's canvas limit: a large page at "high" quality is drawn at the most that fits.
  const viewport = page.getViewport({ scale: fitScale(page, scale) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const text = new Set([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]);
  const operationsFilter = (i: number, list: { fnArray: number[] }) => !text.has(list.fnArray[i]) && !drop.has(i);
  // "print", as renderPage: no requestAnimationFrame, so background tabs keep going.
  await page.render({ canvas, canvasContext: ctx, viewport, intent: "print", operationsFilter }).promise;
  return canvas;
}

// Nothing but white: the page has no vector art to keep.
function blank(canvas: HTMLCanvasElement) {
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  for (let k = 0; k < data.length; k += 4) if (data[k] < 250 || data[k + 1] < 250 || data[k + 2] < 250) return false;
  return true;
}

// pptxgenjs takes images as "image/png;base64,…".
async function imageData(canvas: HTMLCanvasElement, type: "png" | "jpg") {
  const mime = type === "png" ? "image/png" : "image/jpeg";
  const bytes = await bytesOf(await canvasToBlob(canvas, mime, 0.88));
  let bin = "";
  for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  return `${mime};base64,${btoa(bin)}`;
}

// A line's text boxes: runs far apart (table columns, a label and its value)
// get boxes of their own, so they stay where they were. Each box's text is in
// pieces with the style and colour of the runs they came from.
// A hidden piece (an OCR layer over a scan) stays invisible on the slide.
type Piece = { text: string; color: string; bold: boolean; italic: boolean; font: string; size: number; hidden: boolean };
function lineSegments(l: Line): { x: number; w: number; pieces: Piece[] }[] {
  const groups: Run[][] = [];
  let lastEnd = -Infinity;
  for (const r of l.runs) {
    if (!groups.length || r.x - lastEnd > Math.max(l.size, r.size) * 2) groups.push([]);
    groups[groups.length - 1].push(r);
    lastEnd = Math.max(lastEnd, r.x + r.w);
  }
  return groups.flatMap((runs) => {
    const { text, from } = lineChars(runs);
    if (!text) return [];
    const pieces: Piece[] = [];
    let owner = runs[0];
    for (let k = 0; k < text.length; k++) {
      // A space put between runs goes with the run before it.
      const r = from[k] ? runs[from[k]![0]] : owner;
      const last = pieces[pieces.length - 1];
      if (last && r === owner) last.text += text[k];
      else if (last && sameLook(last, r)) {
        last.text += text[k];
        owner = r;
      } else {
        owner = r;
        pieces.push({ text: text[k], color: hex(r.color), bold: r.bold, italic: r.italic, font: face(r.font), size: r.size, hidden: !!r.hidden });
      }
    }
    const last = runs[runs.length - 1];
    return [{ x: runs[0].x, w: last.x + last.w - runs[0].x, pieces }];
  });
}

const hex = (c?: string) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c.slice(1).toUpperCase() : "000000");
// pptxgenjs 4 writes the font name into the XML as it is: characters that
// would need escaping are left out.
const face = (f?: string) => (f ?? "").replace(/[&<>"']/g, "").trim() || "Arial";
const sameLook = (p: Piece, r: Run) =>
  p.color === hex(r.color) && p.bold === r.bold && p.italic === r.italic && p.font === face(r.font) && Math.abs(p.size - r.size) < 0.6 && p.hidden === !!r.hidden;

// ── PDF → PDF/A (1a, 1b, 2a, 2b, 2u, 3a, 3b, 3u)
// Pages stay as they are (real text, vector graphics); pdfa.ts fixes what the
// standard forbids. Only pages it can't fix are rendered as images, with their
// text kept as an invisible searchable layer.
export async function pdfToPdfa(file: File, o: { pdfaDpi: string; keepText: boolean; pdfaLevel?: string }, progress?: Progress): Promise<Output[]> {
  let doc = await loadPdf(file, file.name);
  const { fixForPdfA, pdfaVersion, PDFA_LEVELS } = await import("./pdfa");
  const asked = PDFA_LEVELS.find((l) => l === o.pdfaLevel) ?? "2b";
  const { raster, level } = await fixForPdfA(doc, asked);
  if (raster.size) {
    // Rendered as fixed: annotations the original hid or didn't print are drawn, as on the pages kept as vectors.
    const src = await openPdf(await doc.save({ useObjectStreams: false }));
    const scale = Number(o.pdfaDpi) / 72;
    let done = 0;
    for (const i of [...raster].sort((a, b) => a - b)) {
      const view = await src.getPage(i + 1);
      const v = view.getViewport({ scale: 1 });
      const canvas = await renderPage(view, scale);
      const jpg = await doc.embedJpg(await bytesOf(await canvasToBlob(canvas, "image/jpeg", 0.88)));
      canvas.width = canvas.height = 0;
      // The same page object, so bookmarks and links into it still work.
      const page = doc.getPage(i);
      const node = page.node;
      for (const k of ["Annots", "CropBox", "BleedBox", "TrimBox", "ArtBox", "Group"]) node.delete(PDFName.of(k));
      node.set(PDFName.of("Contents"), doc.context.obj([]));
      node.set(PDFName.of("Resources"), doc.context.obj({}));
      node.set(PDFName.of("MediaBox"), doc.context.obj([0, 0, v.width, v.height]));
      node.set(PDFName.of("Rotate"), PDFNumber.of(0));
      page.drawImage(jpg, { x: 0, y: 0, width: v.width, height: v.height });
      if (o.keepText) addInvisibleText(doc, page, runsToWords((await pageText(view)).items, v.height));
      view.cleanup();
      progress?.(++done, raster.size);
    }
    await closePdf(src);
  }
  // The a levels: the document is tagged as it now stands, raster pages included
  // (the picture a Figure, the kept words paragraphs).
  // Read back from the saved bytes, so pages drawn here are raw streams the tagger can mark.
  if (level.endsWith("a")) {
    const { tagDocument } = await import("./tag");
    const saved = await doc.save({ useObjectStreams: false });
    doc = await PDFDocument.load(saved, { updateMetadata: false });
    await tagDocument(doc, saved, { title: "", lang: "auto" }, baseName(file.name));
  }
  makePdfA(doc, doc.getTitle() || baseName(file.name), level);
  const bytes = pdfaVersion(await doc.save({ useObjectStreams: false }), level);
  // The result is checked again in the browser, and the report goes with it.
  const { checkPdfa } = await import("./pdfacheck");
  const out: Output = { name: `${baseName(file.name)}-pdfa.pdf`, blob: pdfBlob(bytes), report: await checkPdfa(bytes, level) };
  if (level !== asked) out.note = `pdfaDowngraded:${level}`;
  return [out];
}

export function runsToWords(items: Run[], pageHeight: number) {
  return items
    .filter((r) => r.text.trim())
    .map((r) => r.turn
      // Turned text keeps its direction: clockwise on screen is counter-clockwise in PDF space.
      ? { text: r.text, x: r.turn.x, y: pageHeight - r.turn.y, width: r.turn.at[r.turn.at.length - 1], height: r.size * 0.95, angle: (-r.turn.angle * Math.PI) / 180 }
      : { text: r.text, x: r.x, y: pageHeight - (r.y + r.size), width: r.w, height: r.size * 0.95, angle: 0 });
}

function xmlEscape(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function makePdfA(doc: PDFDocument, title: string, level: string) {
  const now = new Date();
  const iso = now.toISOString().replace(/\.\d{3}Z$/, "Z");
  // The Info dictionary and the XMP must say the same things.
  const author = doc.getAuthor();
  const subject = doc.getSubject();
  const keywords = doc.getKeywords();
  const info = doc.context.lookup(doc.context.trailerInfo.Info);
  if (info instanceof PDFDict) info.delete(PDFName.of("Trapped"));
  doc.setTitle(title);
  doc.setProducer("AllKit");
  doc.setCreator("AllKit");
  doc.setCreationDate(now);
  doc.setModificationDate(now);
  const xmp = `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:pdf="http://ns.adobe.com/pdf/1.3/"
    xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
   <dc:format>application/pdf</dc:format>
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEscape(title)}</rdf:li></rdf:Alt></dc:title>${author ? `
   <dc:creator><rdf:Seq><rdf:li>${xmlEscape(author)}</rdf:li></rdf:Seq></dc:creator>` : ""}${subject ? `
   <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${xmlEscape(subject)}</rdf:li></rdf:Alt></dc:description>` : ""}${keywords ? `
   <pdf:Keywords>${xmlEscape(keywords)}</pdf:Keywords>` : ""}
   <xmp:CreateDate>${iso}</xmp:CreateDate>
   <xmp:ModifyDate>${iso}</xmp:ModifyDate>
   <xmp:MetadataDate>${iso}</xmp:MetadataDate>
   <xmp:CreatorTool>AllKit</xmp:CreatorTool>
   <pdf:Producer>AllKit</pdf:Producer>
   <pdfaid:part>${level[0]}</pdfaid:part>
   <pdfaid:conformance>${level[1].toUpperCase()}</pdfaid:conformance>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
  const ctx = doc.context;
  const meta = ctx.stream(new TextEncoder().encode(xmp), { Type: "Metadata", Subtype: "XML" });
  doc.catalog.set(PDFName.of("Metadata"), ctx.register(meta));
  const icc = ctx.stream(srgbProfile(), { N: 3 });
  const intent = ctx.obj({
    Type: "OutputIntent",
    S: "GTS_PDFA1",
    OutputConditionIdentifier: PDFString.of("sRGB IEC61966-2.1"),
    Info: PDFString.of("sRGB IEC61966-2.1"),
    DestOutputProfile: ctx.register(icc),
  });
  doc.catalog.set(PDFName.of("OutputIntents"), ctx.obj([intent]));
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  ctx.trailerInfo.ID = ctx.obj([PDFHexString.of(id), PDFHexString.of(id)]);
}


// Loads the code a conversion loads as it runs (src/lib/offline.ts).
export function prepare(kind: "word" | "excel" | "ppt" | "pdf") {
  return Promise.all([
    pdfjs(),
    kind === "word" ? prepareDocx() : kind === "excel" ? import("exceljs") : kind === "ppt" ? import("pptxgenjs") : null,
  ]);
}
