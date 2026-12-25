// Canvas helpers for the image tools: decode anything the PDF tools can
// (HEIC, TIFF, SVG, EXIF-rotated JPEG), draw, and encode with the best
// encoder we have (MozJPEG for JPEG).

import { loadImage } from "../../pdf/images";

import type { EncOpts } from "./encoders";
import { km } from "../msg";
import { ssimAny } from "./similar";

export type Fmt = "png" | "jpeg" | "webp" | "avif" | "jxl" | "tiff" | "gif" | "bmp" | "ico" | "pdf" | "svg" | "qoi" | "ppm" | "pgm" | "pbm" | "pam" | "tga" | "pcx" | "icns" | "cur" | "xbm" | "same";
export type Cv = OffscreenCanvas;
export type G = OffscreenCanvasRenderingContext2D;

// Browsers can't draw pictures past 32,767 px a side or about 268 megapixels (phones
// far less); asking for more fails with a blank canvas, so it's said plainly instead.
export const MAX_SIDE = 32767, MAX_AREA = 268_000_000;
export const canvas = (w: number, h: number): Cv => {
  const W = Math.max(1, Math.round(w)), H = Math.max(1, Math.round(h));
  if (!Number.isFinite(W * H) || W > MAX_SIDE || H > MAX_SIDE || W * H > MAX_AREA) throw new Error(km("That would be {w} × {h} px ({mp} megapixels): bigger than a browser can draw. Pick a smaller size.", { w: Number.isFinite(W) ? W.toLocaleString("en") : "∞", h: Number.isFinite(H) ? H.toLocaleString("en") : "∞", mp: Number.isFinite(W * H) ? Math.round((W * H) / 1e6).toLocaleString("en") : "∞" }));
  return new OffscreenCanvas(W, H);
};
export const ctx = (c: Cv) => c.getContext("2d", { willReadFrequently: true }) as G;

// The encoders, GIF writer and MozJPEG this file loads on demand, for the offline
// warm-up: the same imports as below, so the same chunks.
export const prepareImageCode = () => Promise.all([
  import("./encoders").then((m) => m.prepareEncoders()),
  import("./gif"),
  import("../../pdf/jpeg").then((m) => m.prepareJpeg()),
]).catch(() => {});

export async function decode(file: Blob): Promise<ImageBitmap> {
  const name = file instanceof File && file.name ? `“${file.name}”` : km("That file");
  if (!file.size) throw new Error(km("{name} is empty (0 bytes). Pick the picture again.", { name }));
  // The formats read here byte by byte (QOI, Netpbm, TGA, PCX, XBM, ICNS, CUR); the rest by the PDF tools' reader or the browser.
  const raw = await readRaw(file).catch(() => null);
  if (raw) return raw;
  try { return await loadImage(file); }
  catch {
    try { return await createImageBitmap(file, { imageOrientation: "from-image" }); }
    catch { throw new Error(km("{name} couldn't be opened as a picture. It may be damaged, or a type this browser can't read (JPG, PNG, WebP, GIF, AVIF, BMP, SVG, HEIC and TIFF work).", { name })); }
  }
}

// A picture in one of ./rawimg's formats, or null when the file is something else.
async function readRaw(file: Blob): Promise<ImageBitmap | null> {
  const name = file instanceof File ? file.name : "", head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const m = await import("./rawimg"), kind = m.rawKind(head, name);
  if (!kind) return null;
  const b = new Uint8Array(await file.arrayBuffer());
  if (kind === "icns") return createImageBitmap(m.largestInIcns(b));
  if (kind === "cur" || kind === "ico") { const png = m.largestInIco(b); return png ? createImageBitmap(png) : null; }
  const px = kind === "qoi" ? m.decodeQoi(b) : kind === "pnm" ? m.decodePnm(b) : kind === "tga" ? m.decodeTga(b) : kind === "pcx" ? m.decodePcx(b) : m.decodeXbm(b);
  return createImageBitmap(new ImageData(new Uint8ClampedArray(px.data), px.w, px.h));
}

export function draw(src: CanvasImageSource & { width: number; height: number }, w = src.width, h = src.height): Cv {
  const c = canvas(w, h), g = ctx(c);
  g.imageSmoothingQuality = "high";
  g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

// Downscale in halving steps: much sharper than one big jump.
export function resample(src: CanvasImageSource & { width: number; height: number }, w: number, h: number): Cv {
  let cur: CanvasImageSource & { width: number; height: number } = src;
  let cw = src.width, ch = src.height;
  while (cw / 2 >= w && ch / 2 >= h) { cw = Math.round(cw / 2); ch = Math.round(ch / 2); cur = draw(cur, cw, ch); }
  return draw(cur, w, h);
}

export const extOf = (f: Fmt, name = "") => (f === "same" ? (name.match(/\.(\w+)$/)?.[1]?.toLowerCase().replace("jpeg", "jpg") ?? "png") : f === "jpeg" ? "jpg" : f);
export const rename = (name: string, ext: string, suffix = "") => `${name.replace(/\.[^.]+$/, "")}${suffix}.${ext}`;
export const mimeOf = (name: string): Fmt => { const e = name.toLowerCase().match(/\.(\w+)$/)?.[1] ?? ""; return e === "jpg" || e === "jpeg" ? "jpeg" : e === "webp" ? "webp" : e === "avif" ? "avif" : e === "jxl" ? "jxl" : e === "tif" || e === "tiff" ? "tiff" : e === "gif" ? "gif" : e === "bmp" ? "bmp" : RAW_EXT.includes(e as Fmt) ? (e as Fmt) : "png"; };
// Formats whose files "Same as original" writes back as they came.
const RAW_EXT: Fmt[] = ["qoi", "ppm", "pgm", "pbm", "pam", "tga", "pcx", "xbm"];

function bmp(c: Cv): Blob {
  // 24-bit BMP has no alpha: put transparency on white (as for JPEG), not black.
  const { width: w, height: h } = c, flat = canvas(w, h), g = ctx(flat);
  g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.drawImage(c, 0, 0);
  const d = g.getImageData(0, 0, w, h).data;
  const row = Math.ceil((w * 3) / 4) * 4, size = 54 + row * h, b = new DataView(new ArrayBuffer(size));
  b.setUint16(0, 0x424d); b.setUint32(2, size, true); b.setUint32(10, 54, true); b.setUint32(14, 40, true);
  b.setInt32(18, w, true); b.setInt32(22, h, true); b.setUint16(26, 1, true); b.setUint16(28, 24, true); b.setUint32(34, row * h, true);
  b.setInt32(38, 2835, true); b.setInt32(42, 2835, true);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = ((h - 1 - y) * w + x) * 4, t = 54 + y * row + x * 3; b.setUint8(t, d[s + 2]); b.setUint8(t + 1, d[s + 1]); b.setUint8(t + 2, d[s]); }
  return new Blob([b.buffer], { type: "image/bmp" });
}

// An .ico holding PNGs of each size (Vista+ and every browser read these).
export async function ico(src: CanvasImageSource & { width: number; height: number }, sizes: number[]): Promise<Blob> {
  const pngs = await Promise.all(sizes.map(async (s) => new Uint8Array(await (await resample(src, s, s).convertToBlob({ type: "image/png" })).arrayBuffer())));
  const head = new DataView(new ArrayBuffer(6 + 16 * sizes.length));
  head.setUint16(2, 1, true); head.setUint16(4, sizes.length, true);
  let off = 6 + 16 * sizes.length;
  sizes.forEach((s, i) => { const o = 6 + i * 16; head.setUint8(o, s >= 256 ? 0 : s); head.setUint8(o + 1, s >= 256 ? 0 : s); head.setUint16(o + 4, 1, true); head.setUint16(o + 6, 32, true); head.setUint32(o + 8, pngs[i].length, true); head.setUint32(o + 12, off, true); off += pngs[i].length; });
  return new Blob([head.buffer, ...pngs.map((p) => p as BlobPart)], { type: "image/x-icon" });
}

// The formats ./rawimg writes, and their media types.
const RAW_MIME: Partial<Record<Fmt, string>> = {
  pdf: "application/pdf", svg: "image/svg+xml", qoi: "image/qoi", ppm: "image/x-portable-pixmap", pgm: "image/x-portable-graymap", pbm: "image/x-portable-bitmap",
  pam: "image/x-portable-arbitrarymap", tga: "image/x-tga", pcx: "image/x-pcx", icns: "image/icns", cur: "image/x-icon", xbm: "image/x-xbitmap",
};
async function encodeRaw(c: Cv, fmt: Fmt, quality: number, x: EncOpts): Promise<Blob> {
  const m = await import("./rawimg"), type = RAW_MIME[fmt]!;
  const px = () => ({ w: c.width, h: c.height, data: ctx(c).getImageData(0, 0, c.width, c.height).data });
  const png = async (src: Cv = c) => new Uint8Array(await (await src.convertToBlob({ type: "image/png" })).arrayBuffer());
  const out = (b: Uint8Array) => new Blob([b as BlobPart], { type });
  if (fmt === "qoi") return out(m.encodeQoi(px()));
  if (fmt === "ppm" || fmt === "pgm" || fmt === "pbm" || fmt === "pam") return out(m.encodePnm(px(), fmt));
  if (fmt === "tga") return out(m.encodeTga(px()));
  if (fmt === "pcx") return out(m.encodePcx(px()));
  if (fmt === "xbm") return out(m.encodeXbm(px(), x.source instanceof File ? x.source.name : "image"));
  if (fmt === "svg") return out(m.svgOf(c.width, c.height, await png()));
  if (fmt === "pdf") return out(await m.pdfOfPictures([await pdfPicture(c, quality)]));
  // ICNS: every standard size up to the picture's own (at least 16 px), each a PNG.
  if (fmt === "icns") {
    const side = Math.max(c.width, c.height), types = m.ICNS_TYPES.filter(([, s], i) => s <= side || i === 0);
    return out(m.packIcns(await Promise.all(types.map(async ([t, s]) => [t, await png(square(c, s))] as [string, Uint8Array]))));
  }
  // CUR: an ICO marked as a cursor, its point at the top left.
  const b = new Uint8Array(await (await encodeOnly(c, "ico", quality, true, x)).arrayBuffer()), v = new DataView(b.buffer);
  v.setUint16(2, 2, true);
  for (let i = 0; i < v.getUint16(4, true); i++) { v.setUint16(6 + i * 16 + 4, 0, true); v.setUint16(6 + i * 16 + 6, 0, true); }
  return out(b);
}
// A square canvas `s` px a side with the picture centred in it (icons are square).
function square(c: Cv, s: number): Cv {
  const o = canvas(s, s), g = ctx(o), k = Math.min(s / c.width, s / c.height), w = Math.max(1, Math.round(c.width * k)), h = Math.max(1, Math.round(c.height * k));
  g.imageSmoothingQuality = "high";
  g.drawImage(k < 1 ? resample(c, w, h) : c, (s - w) / 2, (s - h) / 2, w, h);
  return o;
}
// A picture ready for a PDF page: JPEG at `quality` when it's fully opaque (photos stay small), PNG otherwise.
export async function pdfPicture(c: Cv, quality = 0.9): Promise<import("./rawimg").PdfPic> {
  const d = ctx(c).getImageData(0, 0, c.width, c.height).data;
  let opaque = true;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) { opaque = false; break; }
  const blob = opaque ? await encodeOnly(c, "jpeg", quality, true, {}) : await c.convertToBlob({ type: "image/png" });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), kind: opaque ? "jpg" : "png", w: c.width, h: c.height };
}

// Any picture format, in every browser: what the canvas can't write (AVIF,
// JPEG XL, TIFF, lossless WebP, palette PNG) goes through ./encoders. `x`:
// the format's own choices, and the original whose EXIF to keep.
export async function encode(c: Cv, fmt: Fmt, quality = 0.9, mozjpeg = true, x: EncOpts = {}): Promise<Blob> {
  const b = await encodeOnly(c, fmt, quality, mozjpeg, x);
  if (!x.keepMeta || !x.source || fmt in RAW_MIME) return b;
  const { withExif } = await import("./encoders");
  return (await withExif(b, x.source)).blob;
}

async function encodeOnly(c: Cv, fmt: Fmt, quality: number, mozjpeg: boolean, x: EncOpts): Promise<Blob> {
  if (fmt === "bmp") return bmp(c);
  if (fmt in RAW_MIME) return encodeRaw(c, fmt, quality, x);
  // Every standard icon size up to the picture's own (256 is the largest an ICO holds).
  if (fmt === "ico") { const side = Math.max(c.width, c.height), sizes = [16, 24, 32, 48, 64, 128, 256].filter((s) => s <= side); return ico(c, sizes.length ? sizes : [16]); }
  if (fmt === "gif") { const { encodeGif } = await import("./gif"); return encodeGif([{ data: ctx(c).getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height, delay: 0 }], { dither: x.dither ?? true, colors: x.colors || 256 }); }
  if (fmt === "jpeg") {
    // JPEG has no transparency: put it on white first.
    const flat = canvas(c.width, c.height), g = ctx(flat);
    g.fillStyle = "#fff"; g.fillRect(0, 0, flat.width, flat.height); g.drawImage(c, 0, 0);
    if (mozjpeg || x.progressive === false || x.subsample) {
      try {
        const { encodeJpeg } = await import("../../pdf/jpeg");
        const d = g.getImageData(0, 0, flat.width, flat.height).data, rgb = new Uint8Array(flat.width * flat.height * 3);
        for (let i = 0, j = 0; i < d.length; i += 4, j += 3) { rgb[j] = d[i]; rgb[j + 1] = d[i + 1]; rgb[j + 2] = d[i + 2]; }
        return new Blob([(await encodeJpeg({ w: flat.width, h: flat.height, ch: 3, data: rgb }, Math.round(quality * 100), { progressive: x.progressive ?? true, sub: x.subsample === "444" ? 1 : x.subsample === "420" ? 2 : undefined })) as BlobPart], { type: "image/jpeg" });
      } catch { if (x.progressive === false || x.subsample) throw new Error(km("The JPG encoder couldn't start, so these JPG settings can't be applied. Reload the page and try again.")); }
    }
    return flat.convertToBlob({ type: "image/jpeg", quality });
  }
  const E = () => import("./encoders");
  if (fmt === "avif") return (await E()).encodeAvif(c, quality, x);
  if (fmt === "jxl") return (await E()).encodeJxl(c, quality, x);
  if (fmt === "tiff") return (await E()).encodeTiff(c, x);
  if (fmt === "png" || fmt === "same") {
    if (x.colors || (x.level ?? 0) > 0) return (await E()).encodePng(c, x);
    return c.convertToBlob({ type: "image/png" });
  }
  // WebP: the browser's own encoder where it has one; libwebp for lossless and where it hasn't (Safari).
  if (!x.lossless) {
    const native = await c.convertToBlob({ type: "image/webp", quality }).catch(() => null);
    if (native?.type === "image/webp") return native;
  }
  return (await E()).encodeWebp(c, quality, x);
}

// The best quality that fits in `maxBytes` (any lossy format), shrinking the picture only when even the lowest quality is too big.
// The lowest setting is tried first at each size: when even that is too big, the picture shrinks at once by about
// as much as the bytes have to (bytes go roughly with the pixel count) instead of searching qualities that can't fit.
export async function encodeUnder(c: Cv, fmt: Fmt, maxBytes: number, x: EncOpts = {}, keepDimensions = false): Promise<{ blob: Blob; quality: number; scale: number; colors?: number }> {
  const y = { ...x, lossless: false };
  let cur = c, scale = 1;
  const shrink = (size: number) => { scale *= Math.max(0.05, Math.min(0.8, Math.sqrt(maxBytes / size) * 0.95)); cur = resample(c, Math.max(1, c.width * scale), Math.max(1, c.height * scale)); };
  // PNG has no quality: fewer colours first (256 down to 16, dithered), then fewer pixels.
  if (fmt === "png") {
    for (let round = 0; round < 10; round++) {
      const floor = await encode(cur, "png", 1, true, { ...y, colors: 16, level: y.level ?? 3 });
      if (floor.size > maxBytes) { if (keepDimensions || (cur.width <= 1 && cur.height <= 1)) return { blob: floor, quality: 1, scale, colors: 16 }; shrink(floor.size); continue; }
      for (const colors of [0, 256, 128, 64, 32]) {
        const b = await encode(cur, "png", 1, true, { ...y, colors: colors || undefined, level: y.level ?? 3 });
        if (b.size <= maxBytes) return { blob: b, quality: 1, scale, colors };
      }
      return { blob: floor, quality: 1, scale, colors: 16 };
    }
    return { blob: await encode(cur, "png", 1, true, { ...y, colors: 16 }), quality: 1, scale, colors: 16 };
  }
  for (let round = 0; round < 10; round++) {
    const low = await encode(cur, fmt, 0.05, true, y);
    if (low.size > maxBytes) { if (keepDimensions || (cur.width <= 1 && cur.height <= 1)) return { blob: low, quality: 0.05, scale }; shrink(low.size); continue; }
    let lo = 0.05, hi = 0.95, best: Blob = low, bq = 0.05;
    for (let i = 0; i < 6; i++) { const q = (lo + hi) / 2, b = await encode(cur, fmt, q, true, y); if (b.size <= maxBytes) { best = b; bq = q; lo = q; } else hi = q; }
    return { blob: best, quality: bq, scale };
  }
  return { blob: await encode(cur, fmt, 0.05, true, y), quality: 0.05, scale };
}

// Flattened on white, as JPEG would hold it, so a transparent picture and its JPG are compared fairly.
const flatPixels = (c: Cv) => {
  const f = canvas(c.width, c.height), g = ctx(f);
  g.fillStyle = "#fff"; g.fillRect(0, 0, f.width, f.height); g.drawImage(c, 0, 0);
  return g.getImageData(0, 0, f.width, f.height);
};

// How much `blob` looks like the picture `ref` (0 to 1): the browser reads the blob back and the two are compared.
export async function looksLike(ref: ImageData, blob: Blob): Promise<number> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(blob); } catch { throw new Error(km("This browser can't read {type} back, so it can't measure how it looks.", { type: blob.type.replace("image/", "").toUpperCase() || "that format" })); }
  const back = flatPixels(draw(bmp, ref.width, ref.height));
  bmp.close();
  return ssimAny(ref.data, back.data, ref.width, ref.height);
}

export type Floor = { blob: Blob; quality: number; ssim: number; met: boolean };
// The smallest file that still looks like the picture: the lowest quality whose SSIM stays at or above `target`,
// found by halving (each step measured against the original). When even the top setting misses the target,
// that is what comes back, with met: false.
export async function encodeLooksSame(c: Cv, fmt: Fmt, target: number, x: EncOpts = {}): Promise<Floor> {
  const ref = flatPixels(c), y = { ...x, lossless: false, keepMeta: false };
  let lo = 0.05, hi = 0.99, best: Floor | null = null;
  for (let i = 0; i < 7; i++) {
    const q = (lo + hi) / 2, blob = await encode(c, fmt, q, true, y), s = await looksLike(ref, blob);
    if (s >= target) { best = { blob, quality: q, ssim: s, met: true }; hi = q; } else lo = q;
  }
  if (best) return best;
  const blob = await encode(c, fmt, 0.99, true, y);
  return { blob, quality: 0.99, ssim: await looksLike(ref, blob), met: false };
}

export type Entry = { fmt: Fmt; blob?: Blob; quality?: number; ssim?: number; met?: boolean; skip?: string };
// A format shoot-out: each format at the lowest quality that reaches `target`; the smallest file that does wins.
// A format that can't be written, or read back to measure, sits out with the reason. When none reaches the
// target, the most similar file wins.
export async function shootOut(c: Cv, formats: Fmt[], target: number, x: EncOpts = {}, progress?: (p: number) => void): Promise<{ win: Entry | null; entries: Entry[] }> {
  const entries: Entry[] = [];
  for (const [i, fmt] of formats.entries()) {
    try { const r = await encodeLooksSame(c, fmt, target, fmt === "avif" ? { ...x, speed: Math.max(x.speed ?? 8, 8) } : x); entries.push({ fmt, ...r }); }
    catch (e) { entries.push({ fmt, skip: e instanceof Error ? e.message : String(e) }); }
    progress?.((i + 1) / formats.length);
  }
  const met = entries.filter((e) => e.blob && e.met), all = entries.filter((e) => e.blob);
  const win = met.length ? met.reduce((a, b) => (b.blob!.size < a.blob!.size ? b : a)) : all.reduce<Entry | null>((a, b) => (!a || (b.ssim ?? 0) > (a.ssim ?? 0) ? b : a), null);
  return { win, entries };
}

export const pixels = (c: Cv) => ctx(c).getImageData(0, 0, c.width, c.height);
export const put = (c: Cv, d: ImageData) => { ctx(c).putImageData(d, 0, 0); return c; };

// 3×3 convolution (sharpen, edge, emboss).
export function convolve(c: Cv, k: number[], amount = 1): Cv {
  const src = pixels(c), out = new ImageData(c.width, c.height), s = src.data, o = out.data, w = c.width, h = c.height;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    for (let ch = 0; ch < 3; ch++) {
      let v = 0;
      for (let ky = -1; ky <= 1; ky++) for (let kx = -1; kx <= 1; kx++) { const xx = Math.min(w - 1, Math.max(0, x + kx)), yy = Math.min(h - 1, Math.max(0, y + ky)); v += s[(yy * w + xx) * 4 + ch] * k[(ky + 1) * 3 + kx + 1]; }
      o[i + ch] = s[i + ch] + (v - s[i + ch]) * amount;
    }
    o[i + 3] = s[i + 3];
  }
  return put(canvas(w, h), out);
}

// `fresh` false adds the shape to the current path (for a ring filled even-odd).
export function roundRect(g: G, x: number, y: number, w: number, h: number, r: number, fresh = true) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (fresh) g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// Word-wrap text to a width; returns lines.
export function wrap(g: G, text: string, max: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const w of para.split(/\s+/)) { const t = line ? `${line} ${w}` : w; if (g.measureText(t).width > max && line) { out.push(line); line = w; } else line = t; }
    out.push(line);
  }
  return out;
}

export const hexRgb = (h: string) => { const m = h.replace("#", "").match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i); return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 0, 0]; };
