import { PDFDocument, PDFName, PDFParser, PDFRawStream, PDFStream, PDFNumber, PDFRef, PDFArray, PDFDict, PDFHexString, PDFString, PDFWriter, decodePDFRawStream, type PDFContext, type PDFObject } from "pdf-lib";
import { Unzlib, zlibSync } from "fflate";
import { baseName, bytesOf, canvasToBlob, closePdf, openPdf, pdfBlob, pdfjs, renderPage, yieldToPage, type Output, type Progress } from "./common";
import { loadPdf } from "./organize";
import { prepareQpdf, runQpdf } from "./qpdf";
import { PdfError, toPdfError } from "./errors";
import { decodeJpeg, decodeJpegCmyk, encodeJpeg, jpegFrame, prepareJpeg } from "./jpeg";
import { asGray, cmykToRgb, luma, expandPalette, invert, palette, predictPng, resample, toRGBA, unpack, unpredictPng, type Pixels } from "./pixels";
import { placements } from "./placements";
import { decodeByPdfjs } from "./pdfjsimage";

// ── Compress
// Images are downsampled to a target resolution on the page (like
// Ghostscript's /ebook and /screen settings), re-encoded with MozJPEG, or kept
// lossless when they have few colours. CMYK becomes sRGB except at "light".
// Identical streams are stored once, and qpdf packs everything into
// compressed object streams.
const LEVELS = {
  extreme: { dpi: 72, quality: 50, maxSide: 1100, keepCmyk: false },
  recommended: { dpi: 150, quality: 70, maxSide: 1700, keepCmyk: false },
  light: { dpi: 220, quality: 82, maxSide: 2600, keepCmyk: true },
} as const;

// What one pass uses: a level above, or a point Compress to a size
// (./targetsize.ts) tries. `gray` turns colour images grey; `resampleBelow`
// is the scale under which an image is downsampled (default 0.8).
// strip: data a reader never needs to show the pages: the document's details
// (title, author, XMP) and files attached to it.
// Per-image choice (the picker): leave the picture as it is, or use the
// "recommended" (medium) or "extreme" (strong) level for it alone.
export type ImageChoice = "keep" | "medium" | "strong";
const CHOICES = { medium: LEVELS.recommended, strong: LEVELS.extreme } as const;
export type Strip = { meta?: boolean; files?: boolean };
export type Settings = { dpi: number; quality: number; maxSide: number; keepCmyk: boolean; gray?: boolean; resampleBelow?: number; strip?: Strip; perImage?: Record<string, ImageChoice> };

// Decoded images kept between passes over the same file, up to `limit` bytes.
export type PixelCache = { map: Map<string, Pixels | null>; bytes: number; limit: number };

export function num(d: PDFDict, key: string) {
  const v = d.lookup(PDFName.of(key));
  return v instanceof PDFNumber ? v.asNumber() : undefined;
}

export function filterNames(d: PDFDict) {
  const f = d.lookup(PDFName.of("Filter"));
  if (f instanceof PDFName) return [f.asString()];
  if (f instanceof PDFArray) return f.asArray().map((x) => String(x));
  return [];
}

// Compress never inflates more than this: an image's decoded samples, and
// any other stream it re-packs. Larger ones stay as they are, so a small file
// can't expand into gigabytes of memory.
const MAX_IMAGE_BYTES = 192 << 20;
const MAX_STREAM_BYTES = 64 << 20;

// A stream's bytes with its Flate filter undone (predictors left in place),
// or null past `limit` bytes. Unfiltered streams come back as they are.
export function inflate(stream: PDFRawStream, limit: number): Uint8Array | null {
  const filters = filterNames(stream.dict);
  const bytes = stream.contents;
  if (!filters.length) return bytes.length <= limit ? bytes : null;
  if (filters.length !== 1 || filters[0] !== "/FlateDecode") return null;
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    const z = new Unzlib((chunk) => {
      total += chunk.length;
      if (total <= limit) parts.push(chunk);
    });
    // Small steps: one step can expand at most about 1000-fold.
    const step = 1 << 14;
    for (let i = 0; i < bytes.length && total <= limit; i += step) z.push(bytes.subarray(i, i + step), i + step >= bytes.length);
  } catch {
    // Damaged or oddly wrapped data (no Adler-32 trailer, a cut-off end):
    // pdf-lib's decoder is more forgiving. Read it a step at a time, so its
    // buffer never grows much past the limit (or past what the data holds).
    const s = decodePDFRawStream(stream);
    const step = 1 << 20;
    let got = 0;
    for (let n = step; n === step; got += n) {
      n = s.getBytes(step).length;
      if (got + n > limit) return null;
    }
    s.reset();
    const v = s.getBytes(got);
    return new Uint8Array(v.buffer, v.byteOffset, v.length);
  }
  if (total > limit) return null;
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// The colour spaces Compress re-encodes: device grey, RGB and CMYK, ICC
// profiles with 1, 3 or 4 components, and palettes over any of those.
// `space` is what to write back while the channel count still matches.
export type Colour = { n: 1 | 3 | 4; space: PDFObject; palette?: { hival: number; lookup: Uint8Array } };

export function colourOf(ctx: PDFContext, cs: PDFObject | undefined, nested = false): Colour | null {
  if (cs instanceof PDFRef) cs = ctx.lookup(cs);
  if (cs instanceof PDFName) {
    const n = ({ "/DeviceGray": 1, "/DeviceRGB": 3, "/DeviceCMYK": 4 } as const)[cs.asString()];
    return n ? { n, space: cs } : null;
  }
  if (!(cs instanceof PDFArray)) return null;
  const kind = String(cs.get(0));
  if (kind === "/ICCBased") {
    const icc = ctx.lookup(cs.get(1));
    const n = icc instanceof PDFRawStream ? num(icc.dict, "N") : undefined;
    return n === 1 || n === 3 || n === 4 ? { n, space: cs } : null;
  }
  if (kind === "/Indexed" && !nested) {
    const base = colourOf(ctx, cs.get(1), true);
    const hival = cs.lookup(2);
    let table: PDFObject | undefined = cs.get(3);
    if (table instanceof PDFRef) table = ctx.lookup(table);
    const lookup = table instanceof PDFString || table instanceof PDFHexString ? table.asBytes()
      : table instanceof PDFRawStream ? inflate(table, 4096) : null;
    if (!base || !(hival instanceof PDFNumber) || !lookup) return null;
    return { n: base.n, space: base.space, palette: { hival: hival.asNumber(), lookup } };
  }
  return null;
}

// Decoded 8-bit samples of an image, in its base colour space (palettes
// expanded, 16-bit cut to 8, an inverted /Decode applied), or null for
// anything Compress leaves alone. Extract images reads pictures with it too.
export async function readImage(stream: PDFRawStream, w: number, h: number, colour: Colour): Promise<Pixels | null> {
  const d = stream.dict;
  const filters = filterNames(d);
  const bpc = num(d, "BitsPerComponent");
  const comps = colour.palette ? 1 : colour.n;

  // /Decode: the default range, or every range flipped (stored inverted).
  const decode = d.lookup(PDFName.of("Decode"));
  let inverted = false;
  if (decode instanceof PDFArray) {
    const v = decode.asArray().map((x) => (x instanceof PDFNumber ? x.asNumber() : NaN));
    const top = colour.palette ? (1 << (bpc ?? 8)) - 1 : 1;
    if (v.length !== comps * 2) return null;
    const pairs = Array.from({ length: comps }, (_, i) => [v[i * 2], v[i * 2 + 1]]);
    if (pairs.every(([a, b]) => a === top && b === 0) && !colour.palette) inverted = true;
    else if (!pairs.every(([a, b]) => a === 0 && b === top)) return null;
  }

  let px: Pixels | null = null;
  if (filters.length === 1 && filters[0] === "/DCTDecode") {
    if (colour.palette || w * h * comps > MAX_IMAGE_BYTES) return null;
    // Checked before decoding: the frame, not the dictionary, sets the memory used.
    const frame = jpegFrame(stream.contents);
    if (!frame || frame.n !== comps || frame.w !== w || frame.h !== h) return null;
    const n = frame.n;
    px = n === 4 ? await decodeJpegCmyk(stream.contents) : await decodeJpeg(stream.contents);
    if (!px || px.w !== w || px.h !== h) return null;
    if (n === 1 || n === 3) px = { ...px, ch: n };
  } else {
    // 8- and 16-bit samples; palettes also at 1, 2 and 4 bits.
    if (!bpc || !(colour.palette ? [1, 2, 4, 8] : [8, 16]).includes(bpc)) return null;
    const rowBytes = Math.ceil((w * comps * bpc) / 8);
    if (rowBytes * h > MAX_IMAGE_BYTES) return null;
    const parms = d.lookup(PDFName.of("DecodeParms"));
    const predictor = parms instanceof PDFDict ? num(parms, "Predictor") ?? 1 : 1;
    // PNG predictors add a filter byte to each row; some writers pad the end.
    const raw = inflate(stream, (rowBytes + 1) * h + 4096);
    if (!raw) return null;
    const data = predictor >= 10 ? unpredictPng(raw, rowBytes, Math.max(1, Math.ceil((comps * bpc) / 8)), h) : predictor === 1 ? raw : null;
    const samples = data && unpack(data, w, h, comps, bpc, Boolean(colour.palette));
    if (!samples) return null;
    px = colour.palette ? expandPalette(samples, w, h, colour.palette.lookup, colour.n) : { w, h, ch: colour.n, data: samples };
  }
  return inverted ? invert(px) : px;
}

// Drops objects nothing reaches from the trailer (left over from edits, or
// planted as a decompression bomb) before anything is hashed or inflated.
function dropUnreachable(doc: PDFDocument) {
  const ctx = doc.context;
  const seen = new Set<string>();
  const todo: (PDFObject | undefined)[] = [ctx.trailerInfo.Root, ctx.trailerInfo.Info, ctx.trailerInfo.Encrypt];
  while (todo.length) {
    const o = todo.pop();
    if (o instanceof PDFRef) {
      if (seen.has(o.toString())) continue;
      seen.add(o.toString());
      todo.push(ctx.lookup(o));
    } else {
      // One push per entry: spreading a 150k-entry array overflows the stack.
      const kids = o instanceof PDFDict ? o.values() : o instanceof PDFArray ? o.asArray() : o instanceof PDFStream ? o.dict.values() : [];
      for (const k of kids) todo.push(k);
    }
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.toString())) ctx.delete(ref);
}

// Points identical streams (fonts, images, colour profiles embedded more than once,
// as merged files often do) at one copy.
async function dedupe(doc: PDFDocument) {
  const ctx = doc.context;
  const byHash = new Map<string, PDFRef>();
  const replace = new Map<string, PDFRef>();
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || obj.contents.length < 64) continue;
    const dict = [...obj.dict.entries()].filter(([k]) => k !== PDFName.of("Length")).map(([k, v]) => `${k} ${v}`).sort().join(" ");
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", obj.contents.slice().buffer));
    const key = `${dict}|${[...digest].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    const first = byHash.get(key);
    if (first) replace.set(ref.toString(), first);
    else byHash.set(key, ref);
  }
  if (!replace.size) return 0;
  const swap = (o: PDFObject): PDFObject => (o instanceof PDFRef ? replace.get(o.toString()) ?? o : o);
  const visit = (o: PDFObject | undefined) => {
    if (o instanceof PDFDict) for (const [k, v] of o.entries()) { o.set(k, swap(v)); visit(v); }
    else if (o instanceof PDFArray) o.asArray().forEach((v, i) => { o.set(i, swap(v)); visit(v); });
    else if (o instanceof PDFRawStream) visit(o.dict);
  };
  for (const [, obj] of ctx.enumerateIndirectObjects()) visit(obj);
  for (const ref of replace.keys()) ctx.delete(PDFRef.of(Number(ref.split(" ")[0]), Number(ref.split(" ")[1])));
  return replace.size;
}

// The settings for a level, or for "custom": images at `dpi` (36 to 1,200)
// and JPEG `quality` (10 to 100), as large as they need for that, colours kept
// as they are from quality 80 up, as "light" keeps them.
export function levelSettings(o: { level: string; dpi?: number; quality?: number }): Settings {
  if (o.level !== "custom") return { ...(LEVELS[o.level as keyof typeof LEVELS] ?? LEVELS.recommended) };
  const dpi = Math.min(1200, Math.max(36, Number(o.dpi) || 150));
  const quality = Math.min(100, Math.max(10, Number(o.quality) || 70));
  return { dpi, quality, maxSide: Math.round(dpi * 11.5), keepCmyk: quality >= 80 };
}

export async function compress(file: File, o: { level: string; dpi?: number; quality?: number; gray?: boolean; strip?: Strip; perImage?: Record<string, ImageChoice> }, progress?: Progress, signal?: AbortSignal): Promise<Output[]> {
  const original = await bytesOf(file);
  const out = await shrink(file, { ...levelSettings(o), gray: !!o.gray, strip: o.strip, perImage: o.perImage }, progress, undefined, signal);
  const stem = baseName(file.name);
  if (out.length >= original.length) {
    // Nothing to gain from the pixels; the parts asked to go still go.
    const kept = wantsStrip(o.strip) ? await stripPdf(original, o.strip) : original;
    if (kept.length < original.length) return [{ name: `${stem}-compressed.pdf`, blob: pdfBlob(kept), note: `saved:${original.length}:${kept.length}` }];
    return [{ name: `${stem}-compressed.pdf`, blob: pdfBlob(kept), note: "notSmaller" }];
  }
  return [{ name: `${stem}-compressed.pdf`, blob: pdfBlob(out), note: `saved:${original.length}:${out.length}` }];
}

// The pictures Compress can re-encode: not alpha masks (JPEG artefacts there
// show as fringes), stencil masks, or colour-key masked images (a key matches
// exact colours, which re-encoding would break).
function compressibleImages(ctx: PDFContext) {
  const masks = new Set<string>();
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      const m = obj.dict.get(PDFName.of("SMask"));
      if (m instanceof PDFRef) masks.add(m.toString());
    }
  }
  return ctx.enumerateIndirectObjects().filter(
    ([ref, obj]) =>
      obj instanceof PDFRawStream &&
      obj.dict.get(PDFName.of("Subtype")) === PDFName.of("Image") &&
      !masks.has(ref.toString()) &&
      !obj.dict.get(PDFName.of("ImageMask")) &&
      !(obj.dict.lookup(PDFName.of("Mask")) instanceof PDFArray),
  ) as [PDFRef, PDFRawStream][];
}

// The picker's list: every picture with its size, a thumbnail and what each
// choice would make of it, using the same encoder a real run does.
export type ImageInfo = {
  key: string; w: number; h: number; bytes: number;
  // Drawn size on the page in points (0 when never drawn) and pixels per inch there.
  drawnW: number; drawnH: number; ppi: number;
  // Predicted bytes per choice ("keep" is the current size).
  est: { keep: number; medium: number; strong: number };
  thumb: { width: number; height: number; data: Uint8ClampedArray };
};
export const MIN_IMAGE_PIXELS = 64 * 64;

export async function inspectImages(file: File, progress?: Progress, signal?: AbortSignal): Promise<{ images: ImageInfo[]; fileBytes: number }> {
  const doc = await loadPdf(file, file.name);
  const ctx = doc.context;
  dropUnreachable(doc);
  await dedupe(doc);
  const placed = placements(doc);
  const list = compressibleImages(ctx);
  const out: ImageInfo[] = [];
  let done = 0;
  for (const [ref, stream] of list) {
    await yieldToPage();
    signal?.throwIfAborted();
    progress?.(++done, list.length);
    const d = stream.dict;
    const w = num(d, "Width");
    const h = num(d, "Height");
    if (!w || !h || w * h < MIN_IMAGE_PIXELS) continue;
    const jpx = filterNames(d).includes("/JPXDecode");
    if (jpx && num(d, "SMaskInData")) continue;
    const colour = colourOf(ctx, d.get(PDFName.of("ColorSpace"))) ?? (jpx ? { n: 3, space: PDFName.of("DeviceRGB") } : null);
    if (!colour) continue;
    let px: Pixels | null;
    try {
      px = jpx ? (await decodeByPdfjs(ctx, stream, w, h, true))?.px ?? null : await readImage(stream, w, h, colour);
    } catch {
      px = null;
    }
    if (!px) continue;
    const pixels = px;
    const place = placed.get(ref.toString());
    const bytes = stream.contents.length;
    const size = async (s: Settings) => Math.min(bytes, (await recode(ctx, stream, colour, jpx, pixels, place, s))?.best.bytes.length ?? bytes);
    const medium = await size({ ...LEVELS.recommended });
    const strong = await size({ ...LEVELS.extreme });
    // A thumbnail at most 72 px on a side.
    let tp = px.ch === 4 ? cmykToRgb(px) : px;
    const k = Math.min(1, 72 / Math.max(tp.w, tp.h));
    if (k < 1) tp = resample(tp, Math.max(1, Math.round(tp.w * k)), Math.max(1, Math.round(tp.h * k)));
    const rgba = toRGBA(tp as Pixels & { ch: 1 | 3 });
    out.push({
      key: ref.toString(), w, h, bytes,
      drawnW: place?.w ?? 0, drawnH: place?.h ?? 0,
      ppi: place && place.w > 0 && place.h > 0 ? Math.round(Math.min((w * 72) / place.w, (h * 72) / place.h)) : 0,
      est: { keep: bytes, medium, strong },
      thumb: { width: rgba.width, height: rgba.height, data: rgba.data },
    });
  }
  return { images: out.sort((a, b) => b.bytes - a.bytes), fileBytes: (await bytesOf(file)).length };
}

// One image re-encoded under `s`: its new pixels and the smallest encoding,
// or null when nothing beats the bytes it already has. `place` is the size
// it is drawn at on the page, in points.
export type Recoded = { out: Pixels; best: { bytes: Uint8Array; set: (nd: PDFDict) => void } };
export async function recode(ctx: PDFContext, stream: PDFRawStream, colour: Colour, jpx: boolean, px: Pixels, place: { w: number; h: number } | undefined, settings: Settings): Promise<Recoded | null> {
  const { dpi, quality, maxSide, keepCmyk, gray: toGray = false, resampleBelow = 0.8 } = settings;
  const d = stream.dict;
  const w = num(d, "Width") ?? 1;
  const h = num(d, "Height") ?? 1;
    if (px.ch === 4 && !keepCmyk) px = cmykToRgb(px);

    // Target size from the resolution it's drawn at; images never drawn on a page fall back to a pixel cap.
    const s = place && place.w > 0 && place.h > 0
      ? Math.min(1, Math.max((place.w / 72) * dpi / w, (place.h / 72) * dpi / h))
      : Math.min(1, maxSide / Math.max(w, h));
    // Shrinking by less than a fifth costs sharpness for little gain.
    if (s < resampleBelow) px = resample(px, Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s)));
    if (toGray && px.ch === 3) px = luma(px);
    const gray = asGray(px);
    if (gray) px = gray;
    const out: Pixels = px;

    const wasJpeg = filterNames(d).includes("/DCTDecode");
    // Keep the ICC profile (or device space) when the channel count still matches it.
    const space = colour.n === out.ch && !jpx ? colour.space : PDFName.of(out.ch === 1 ? "DeviceGray" : out.ch === 3 ? "DeviceRGB" : "DeviceCMYK");
    const candidates: { bytes: Uint8Array; set: (nd: PDFDict) => void }[] = [];

    // MozJPEG writes grey and RGB only; CMYK kept at "light" stays lossless.
    const jpg = out.ch === 4 ? null : await encodeJpeg({ ...out, ch: out.ch }, quality);
    if (jpg) candidates.push({ bytes: jpg, set: (nd) => {
      nd.set(PDFName.of("Filter"), PDFName.of("DCTDecode"));
      nd.set(PDFName.of("ColorSpace"), space);
      nd.set(PDFName.of("BitsPerComponent"), PDFNumber.of(8));
    } });

    if (!wasJpeg) {
      // Lossless options for images that were lossless: a palette, or predicted Flate.
      const pal = palette(out);
      const lossless = pal
        ? { bytes: zlibSync(predictPng(pal.data, pal.data.length / out.h, 1, out.h), { level: 9 }), bits: pal.bits }
        : { bytes: zlibSync(predictPng(out.data, out.w * out.ch, out.ch, out.h), { level: 9 }), bits: 8 };
      const set = (nd: PDFDict) => {
        nd.set(PDFName.of("Filter"), PDFName.of("FlateDecode"));
        nd.set(PDFName.of("BitsPerComponent"), PDFNumber.of(lossless.bits));
        nd.set(PDFName.of("DecodeParms"), ctx.obj({ Predictor: 15, Colors: pal ? 1 : out.ch, BitsPerComponent: lossless.bits, Columns: out.w }));
        nd.set(PDFName.of("ColorSpace"), pal
          ? ctx.obj([PDFName.of("Indexed"), space, pal.colors.length / out.ch - 1, PDFHexString.of([...pal.colors].map((b) => b.toString(16).padStart(2, "0")).join(""))])
          : space);
      };
      // Photos go to JPEG; graphics and text stay sharp unless JPEG is far smaller.
      if (!jpg || pal || jpg.length > lossless.bytes.length * 0.5) candidates.unshift({ bytes: lossless.bytes, set });
    }

    const best = candidates[0];
  if (!best || best.bytes.length >= stream.contents.length) return null;
  return { out, best };
}

// One compress pass with the given settings: the new file's bytes, which
// may be larger than the original.
export async function shrink(file: File, settings: Settings, progress?: Progress, cache?: PixelCache, signal?: AbortSignal): Promise<Uint8Array> {
  const doc = await loadPdf(file, file.name);
  const ctx = doc.context;

  dropUnreachable(doc);
  await dedupe(doc);
  const placed = placements(doc);

  const images = compressibleImages(ctx);

  let done = 0;
  for (const [ref, stream] of images) {
    // Each image takes a moment on the main thread: let the page answer (Cancel) in between.
    await yieldToPage();
    signal?.throwIfAborted();
    progress?.(++done, images.length);
    const d = stream.dict;
    const w = num(d, "Width");
    const h = num(d, "Height");
    if (!w || !h || w * h < MIN_IMAGE_PIXELS) continue;
    // JPEG 2000 is decoded by pdf.js and may come back as JPEG, which is often
    // half the size; its colours are then plain RGB or grey.
    const jpx = filterNames(d).includes("/JPXDecode");
    // Alpha inside the JPEG 2000 data would be lost: leave those.
    if (jpx && num(d, "SMaskInData")) continue;
    const colour = colourOf(ctx, d.get(PDFName.of("ColorSpace"))) ?? (jpx ? { n: 3, space: PDFName.of("DeviceRGB") } : null);
    if (!colour) continue; // Lab, Separation, DeviceN, CalRGB: leave untouched

    const key = ref.toString();
    let px: Pixels | null;
    if (cache?.map.has(key)) px = cache.map.get(key)!;
    else {
      try {
        px = jpx ? (await decodeByPdfjs(ctx, stream, w, h, true))?.px ?? null : await readImage(stream, w, h, colour);
      } catch {
        px = null;
      }
      if (cache && (px?.data.length ?? 0) + cache.bytes <= cache.limit) {
        cache.map.set(key, px);
        cache.bytes += px?.data.length ?? 0;
      }
    }
    if (!px) continue;
    const choice = settings.perImage?.[key];
    if (choice === "keep") continue;
    const r = await recode(ctx, stream, colour, jpx, px, placed.get(key), choice ? { ...settings, ...CHOICES[choice] } : settings);
    if (!r) continue;
    const { out, best } = r;
    const nd = d.clone(ctx);
    nd.delete(PDFName.of("DecodeParms"));
    nd.delete(PDFName.of("Decode"));
    nd.delete(PDFName.of("Length"));
    nd.delete(PDFName.of("SMaskInData"));
    nd.set(PDFName.of("Width"), PDFNumber.of(out.w));
    nd.set(PDFName.of("Height"), PDFNumber.of(out.h));
    best.set(nd);
    ctx.assign(ref, PDFRawStream.of(nd, best.bytes));
  }

  signal?.throwIfAborted();
  // Recompress plain Flate streams (fonts, page content) at the highest level.
  // qpdf's --recompress-flate would do this too but drops PNG predictors on the way.
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || obj.contents.length < 256) continue;
    const f = filterNames(obj.dict);
    if (f.length !== 1 || f[0] !== "/FlateDecode" || obj.dict.get(PDFName.of("DecodeParms"))) continue;
    await yieldToPage();
    signal?.throwIfAborted();
    try {
      const plain = inflate(obj, MAX_STREAM_BYTES);
      const packed = plain && zlibSync(plain, { level: 9 });
      if (packed && packed.length < obj.contents.length) ctx.assign(ref, PDFRawStream.of(obj.dict, packed));
    } catch {
      /* leave streams that can't be decoded */
    }
  }

  // Asked for: the document's details and attached files.
  if (settings.strip) applyStrip(doc, settings.strip);
  // Drop data viewers never show.
  doc.catalog.delete(PDFName.of("PieceInfo"));
  for (const page of doc.getPages()) {
    page.node.delete(PDFName.of("PieceInfo"));
    page.node.delete(PDFName.of("Thumb"));
  }
  signal?.throwIfAborted();
  let out = await doc.save({ useObjectStreams: true });
  signal?.throwIfAborted();
  // qpdf drops unreferenced objects and packs the rest into compressed object streams.
  try {
    const packed = (await runQpdf(out, (i, o) => ["--object-streams=generate", "--compression-level=9", i, o])).output;
    if (packed.length < out.length) out = packed;
  } catch {
    /* keep pdf-lib output */
  }
  return out;
}

// The same strip on a file otherwise left as it was (already small enough):
// its bytes without those parts, packed again by qpdf.
export async function stripPdf(bytes: Uint8Array, strip: Strip): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  applyStrip(doc, strip);
  let out = await doc.save({ useObjectStreams: true });
  try {
    const packed = (await runQpdf(out, (i, o) => ["--object-streams=generate", "--compression-level=9", i, o])).output;
    if (packed.length < out.length) out = packed;
  } catch {
    /* keep pdf-lib output */
  }
  return out;
}
export const wantsStrip = (s?: Strip): s is Strip => !!(s?.meta || s?.files);
function applyStrip(doc: PDFDocument, strip: Strip) {
  const ctx = doc.context;
  if (strip.meta) {
    doc.catalog.delete(PDFName.of("Metadata"));
    ctx.trailerInfo.Info = undefined;
    for (const [, obj] of ctx.enumerateIndirectObjects()) if (obj instanceof PDFDict || obj instanceof PDFRawStream) (obj instanceof PDFRawStream ? obj.dict : obj).delete(PDFName.of("Metadata"));
  }
  if (strip.files) {
    const names = doc.catalog.lookup(PDFName.of("Names"));
    if (names instanceof PDFDict) names.delete(PDFName.of("EmbeddedFiles"));
    doc.catalog.delete(PDFName.of("AF"));
  }
}

// ── Repair
export async function repair(file: File): Promise<Output[]> {
  const input = await bytesOf(file);
  const stem = baseName(file.name);
  try {
    const { output } = await runQpdf(input, (i, o) => ["--object-streams=generate", i, o]);
    // qpdf preserves the original encryption. Verify in the same viewer users
    // open the PDF with: pdf-lib cannot count encrypted compressed page objects.
    const repaired = await openPdf(output);
    const count = repaired.numPages;
    await closePdf(repaired);
    if (count > 0) return [{ name: `${stem}-repaired.pdf`, blob: pdfBlob(output) }];
  } catch (error) {
    const failure = toPdfError(error, file.name);
    if (failure.code === "encrypted" || failure.code === "wrong_password") throw failure;
    // pdf-lib finds objects by scanning the file rather than trusting the
    // cross-reference table, so a damaged table often still rebuilds with text intact.
  }
  try {
    const doc = await PDFDocument.load(input, { updateMetadata: false, throwOnInvalidObject: false });
    if (doc.getPageCount() > 0) {
      const rebuilt = await doc.save({ useObjectStreams: true });
      await openPdf(rebuilt).then(closePdf);
      return [{ name: `${stem}-repaired.pdf`, blob: pdfBlob(rebuilt) }];
    }
  } catch (error) {
    const failure = toPdfError(error, file.name);
    if (failure.code === "encrypted" || failure.code === "wrong_password") throw failure;
  }
  // A file cut short, or whose page tree loops: its objects are still there.
  // Keep everything up to the last complete object, and hang every page
  // object found, in file order, on a new page tree. Text stays text.
  try {
    const salvaged = await salvage(input);
    if (salvaged) return [{ name: `${stem}-repaired.pdf`, blob: pdfBlob(salvaged) }];
  } catch {
    /* fall through */
  }
  {
    // Last resort: pdf.js is very forgiving. Render what it can read into a fresh PDF.
    const src = await openPdf(input).catch((error: unknown) => {
      const failure = toPdfError(error, file.name, input.subarray(0, 1024));
      if (failure.code === "damaged" || failure.code === "no_pages") throw new PdfError("unrecoverable", file.name, failure);
      throw failure;
    });
    const out = await PDFDocument.create();
    // The pages that couldn't be drawn are reported, not dropped without a word.
    const skipped: NonNullable<Output["skipped"]> = [];
    try {
      // Never silently drop a protected document's permissions in the image fallback.
      if ((await src.getPermissions()) !== null) throw new PdfError("encrypted", file.name);
      for (let i = 1; i <= src.numPages; i++) {
        try {
          const page = await src.getPage(i);
          const v = page.getViewport({ scale: 1 });
          const canvas = await renderPage(page, 2);
          const jpg = await out.embedJpg(await bytesOf(await canvasToBlob(canvas, "image/jpeg", 0.9)));
          out.addPage([v.width, v.height]).drawImage(jpg, { x: 0, y: 0, width: v.width, height: v.height });
        } catch {
          skipped.push({ file: file.name, page: i, code: "unrecoverable" });
        }
      }
    } finally { await closePdf(src); }
    if (!out.getPageCount()) throw new PdfError("unrecoverable", file.name);
    return [{ name: `${stem}-repaired.pdf`, blob: pdfBlob(await out.save()), note: "rebuilt", skipped }];
  }
}

// The objects of a damaged file, on a new page tree (P3-04), or null.
async function salvage(input: Uint8Array): Promise<Uint8Array | null> {
  const latin = new TextDecoder("latin1").decode(input);
  // Up to the end of the last complete object, then a trailer naming the catalog.
  const end = latin.lastIndexOf("endobj");
  if (end < 0) return null;
  const body = latin.slice(0, end + 6);
  const root = [...body.matchAll(/(\d+)\s+(\d+)\s+obj\s*<<(?:(?!endobj)[\s\S])*?\/Type\s*\/Catalog\b/g)].at(-1);
  const highest = Math.max(0, ...[...body.matchAll(/(\d+)\s+\d+\s+obj\b/g)].map((m) => Number(m[1])));
  // The original bytes, not the text: "latin1" decodes as windows-1252, so 0x80-0x9F
  // wouldn't survive the round trip and compressed streams would come back corrupt.
  const trailer = new TextEncoder().encode(`\ntrailer\n<< /Size ${highest + 1}${root ? ` /Root ${root[1]} ${root[2]} R` : ""} >>\n%%EOF\n`);
  const cut = new Uint8Array(end + 6 + trailer.length);
  cut.set(input.subarray(0, end + 6));
  cut.set(trailer, end + 6);
  // Parsed into objects only: a PDFDocument would walk the old page tree, and a looped one never ends.
  const ctx = await PDFParser.forBytesWithOptions(cut, Infinity, false).parseDocument();
  // New objects get numbers past the cut-off ones too, which pages may still refer to.
  for (const m of latin.slice(end).matchAll(/(\d+)\s+\d+\s+obj\b/g)) ctx.largestObjectNumber = Math.max(ctx.largestObjectNumber, Number(m[1]));
  const N = (n: string) => PDFName.of(n);
  const pages = ctx.enumerateIndirectObjects()
    .filter(([, o]) => o instanceof PDFDict && o.get(N("Type")) === N("Page"))
    .sort(([a], [b]) => a.objectNumber - b.objectNumber) as [PDFRef, PDFDict][];
  if (!pages.length) return null;
  // What a page inherits from its old parents (ISO 32000-1 §7.7.3.4) is copied onto it first.
  for (const [, page] of pages) {
    const seen = new Set<PDFDict>();
    for (let parent = page.lookup(N("Parent")); parent instanceof PDFDict && !seen.has(parent); parent = parent.lookup(N("Parent"))) {
      seen.add(parent);
      for (const key of ["Resources", "MediaBox", "CropBox", "Rotate"]) if (!page.has(N(key)) && parent.has(N(key))) page.set(N(key), parent.get(N(key))!);
    }
  }
  const treeRef = ctx.register(ctx.obj({ Type: "Pages", Kids: pages.map(([ref]) => ref), Count: pages.length }));
  for (const [, page] of pages) page.set(N("Parent"), treeRef);
  let catalog = ctx.lookup(ctx.trailerInfo.Root);
  if (!(catalog instanceof PDFDict)) {
    catalog = ctx.obj({ Type: "Catalog" }) as PDFDict;
    ctx.trailerInfo.Root = ctx.register(catalog);
  }
  (catalog as PDFDict).set(N("Pages"), treeRef);
  const out = await PDFDocument.load(await PDFWriter.forContext(ctx, 50).serializeToBuffer(), { updateMetadata: false });
  if (!out.getPageCount()) return null;
  const bytes = await out.save({ useObjectStreams: true });
  await openPdf(bytes.slice()).then(closePdf);
  return bytes;
}

// ── OCR (in ./ocr.ts)
export { ocr } from "./ocr";

// Loads the code compress and repair load as they run (src/lib/offline.ts).
export const prepare = () => Promise.all([pdfjs(), prepareJpeg(), prepareQpdf()]);
