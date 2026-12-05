// Image encoders that don't depend on what the browser's canvas can write:
// WebP, AVIF and JPEG XL (libwebp, libavif, libjxl), PNG with oxipng, and
// TIFF, all compiled to WebAssembly by jSquash (Apache-2.0) and loaded from
// /vendor only when a format is first used. Every browser with WebAssembly
// gets every format; nothing is swapped for another behind the visitor's back.
//
// The single-threaded builds are used on purpose: the threaded ones start
// their own workers from a script URL, which a bundled page can't promise.

import { VENDOR } from "../../vendor";
import { ctx, type Cv } from "./img";
import { learnSqueeze, squeezeProgress, squeezeSeconds } from "./squeeze-time";
import { km } from "../msg";

// The extra choices a format can take. Anything left out uses the format's default.
export type EncOpts = {
  progressive?: boolean; // JPEG
  subsample?: "420" | "444"; // JPEG colour detail (left out: automatic)
  lossless?: boolean; // WebP, AVIF, JPEG XL
  speed?: number; // AVIF 0 (slowest, smallest) .. 10
  effort?: number; // JPEG XL 1 .. 9
  colors?: number; // PNG/GIF: 0 = all, else 2..256
  level?: number; // PNG: oxipng 0 (off) .. 6
  dither?: boolean; // PNG/GIF palette
  tiffZip?: boolean; // TIFF: Deflate-compressed strips
  keepMeta?: boolean; // copy EXIF (camera, date, place) from `source`
  source?: Blob;
  onProgress?: (p: number) => void; // PNG: how far the squeeze has got (an estimate; oxipng says nothing while it works)
};

const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
const hasSimd = () => { try { return WebAssembly.validate(SIMD); } catch { return false; } };

const compile = (name: string) => WebAssembly.compileStreaming(fetch(`${VENDOR}${name}`));

type Emscripten = { encode(data: Uint8Array | Uint8ClampedArray, w: number, h: number, o: object): Uint8Array | null };
type Factory = (o: object) => Promise<Emscripten>;
// An Emscripten build started on a module compiled here, so it never fetches its own.
const start = async (factory: Factory, wasm: string) => {
  const mod = await compile(wasm);
  return factory({
    noInitialRun: true,
    instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) => { const i = new WebAssembly.Instance(mod, imports); done(i); return i.exports; },
  });
};

const cache = new Map<string, Promise<unknown>>();
const once = <T,>(key: string, make: () => Promise<T>): Promise<T> => {
  if (!cache.has(key)) cache.set(key, make().catch((e) => { cache.delete(key); throw e; }));
  return cache.get(key) as Promise<T>;
};

const webp = () => once("webp", async () => {
  const simd = hasSimd();
  const glue = simd ? await import("@jsquash/webp/codec/enc/webp_enc_simd.js") : await import("@jsquash/webp/codec/enc/webp_enc.js");
  return start(glue.default as unknown as Factory, simd ? "webp_enc_simd.wasm" : "webp_enc.wasm");
});
const avif = () => once("avif", async () => start((await import("@jsquash/avif/codec/enc/avif_enc.js")).default as unknown as Factory, "avif_enc.wasm"));
const jxl = () => once("jxl", async () => start((await import("@jsquash/jxl/codec/enc/jxl_enc.js")).default as unknown as Factory, "jxl_enc.wasm"));
const png = () => once("png", async () => {
  const m = await import("@jsquash/png/codec/pkg/squoosh_png.js");
  await m.default(await compile("squoosh_png_bg.wasm"));
  return m.encode;
});
const oxi = () => once("oxipng", async () => {
  const m = await import("@jsquash/oxipng/codec/pkg/squoosh_oxipng.js");
  await m.default(await compile("squoosh_oxipng_bg.wasm"));
  return m.optimise;
});

// For the offline warm-up (src/lib/offline.ts): every encoder's glue, through the
// imports above, and its WebAssembly, fetched once so the service worker keeps it.
export async function prepareEncoders() {
  await Promise.all([
    import("@jsquash/webp/codec/enc/webp_enc_simd.js"), import("@jsquash/webp/codec/enc/webp_enc.js"),
    import("@jsquash/avif/codec/enc/avif_enc.js"), import("@jsquash/jxl/codec/enc/jxl_enc.js"),
    import("@jsquash/png/codec/pkg/squoosh_png.js"), import("@jsquash/oxipng/codec/pkg/squoosh_oxipng.js"),
  ]).catch(() => {});
  for (const f of [hasSimd() ? "webp_enc_simd.wasm" : "webp_enc.wasm", "avif_enc.wasm", "jxl_enc.wasm", "squoosh_png_bg.wasm", "squoosh_oxipng_bg.wasm", "oxipng/worker.js"])
    await fetch(`${VENDOR}${f}`).then((r) => r.arrayBuffer()).catch(() => {});
}

// oxipng in a worker (scripts/oxipng-worker.js), so a long squeeze doesn't freeze the page.
// Where a worker can't start, it runs here instead; the result is the same.
type OxiJob = { res: (b: Uint8Array) => void; rej: (e: Error) => void };
type OxiWorker = { w: Worker; jobs: Map<number, OxiJob>; next: number; idle?: ReturnType<typeof setTimeout> };
let oxiWorker: OxiWorker | null = null;
// `est`: the pixels and palette, to estimate the time it takes and draw progress against it.
async function squeeze(bytes: Uint8Array, level: number, est?: { pixels: number; palette: boolean; onProgress?: (p: number) => void }): Promise<Uint8Array> {
  if (!est) return squeezeRun(bytes, level);
  const expected = squeezeSeconds(est.pixels, level, est.palette), t0 = performance.now();
  const tick = est.onProgress && expected > 0.5 ? setInterval(() => est.onProgress!(squeezeProgress((performance.now() - t0) / 1000, expected)), 250) : undefined;
  try {
    const out = await squeezeRun(bytes, level);
    learnSqueeze(est.pixels, level, est.palette, (performance.now() - t0) / 1000);
    return out;
  } finally { clearInterval(tick); }
}
async function squeezeRun(bytes: Uint8Array, level: number): Promise<Uint8Array> {
  if (typeof Worker === "undefined") return (await oxi())(bytes, level, false, true);
  if (!oxiWorker) {
    let w: Worker;
    try { w = new Worker(`${VENDOR}oxipng/worker.js`); } catch { return (await oxi())(bytes, level, false, true); }
    const st: OxiWorker = { w, jobs: new Map(), next: 0 };
    const drop = () => { w.terminate(); if (oxiWorker === st) oxiWorker = null; };
    w.onmessage = ({ data }: MessageEvent<{ id: number; out?: Uint8Array; error?: string; broken?: boolean }>) => {
      const j = st.jobs.get(data.id);
      st.jobs.delete(data.id);
      if (data.broken) drop();
      if (data.out) j?.res(data.out); else j?.rej(new Error(km("PNG squeeze (oxipng) failed: {why}", { why: String(data.error) })));
      if (!st.jobs.size && oxiWorker === st) { clearTimeout(st.idle); st.idle = setTimeout(drop, 30_000); }
    };
    // The worker script or its WASM couldn't load: finish waiting jobs here.
    w.onerror = (e) => { e.preventDefault(); drop(); const jobs = [...st.jobs.values()]; st.jobs.clear(); jobs.forEach((j) => j.rej(new Error("worker"))); };
    oxiWorker = st;
  }
  const st = oxiWorker;
  clearTimeout(st.idle);
  const id = st.next++;
  try {
    return await new Promise<Uint8Array>((res, rej) => { st.jobs.set(id, { res, rej }); st.w.postMessage({ id, bytes, level }); });
  } catch (e) {
    if ((e as Error).message === "worker") return (await oxi())(bytes, level, false, true);
    throw e;
  }
}

const rgba = (c: Cv) => ctx(c).getImageData(0, 0, c.width, c.height);
const blob = (b: Uint8Array | ArrayBuffer, type: string) => new Blob([b as BlobPart], { type });

export async function encodeWebp(c: Cv, quality: number, o: EncOpts = {}): Promise<Blob> {
  const m = await webp(), d = rgba(c);
  const out = m.encode(d.data, d.width, d.height, {
    quality: Math.round(quality * 100), target_size: 0, target_PSNR: 0, method: 4, sns_strength: 50, filter_strength: 60, filter_sharpness: 0, filter_type: 1,
    partitions: 0, segments: 4, pass: 1, show_compressed: 0, preprocessing: 0, autofilter: 0, partition_limit: 0, alpha_compression: 1, alpha_filtering: 1,
    alpha_quality: 100, lossless: o.lossless ? 1 : 0, exact: 0, image_hint: 0, emulate_jpeg_size: 0, thread_level: 0, low_memory: 0, near_lossless: 100,
    use_delta_palette: 0, use_sharp_yuv: 0,
  });
  if (!out) throw new Error(km("The WebP encoder failed on this picture."));
  return blob(out, "image/webp");
}

export async function encodeAvif(c: Cv, quality: number, o: EncOpts = {}): Promise<Blob> {
  const m = await avif(), d = rgba(c);
  const out = m.encode(new Uint8Array(d.data.buffer), d.width, d.height, {
    quality: o.lossless ? 100 : Math.round(quality * 100), qualityAlpha: -1, denoiseLevel: 0, tileColsLog2: 0, tileRowsLog2: 0,
    speed: Math.max(0, Math.min(10, Math.round(o.speed ?? 6))), subsample: o.lossless ? 3 : 1, chromaDeltaQ: false, sharpness: 0, tune: 0,
    enableSharpYUV: false, bitDepth: 8, lossless: !!o.lossless,
  });
  if (!out) throw new Error(km("The AVIF encoder failed on this picture."));
  return blob(out, "image/avif");
}

export async function encodeJxl(c: Cv, quality: number, o: EncOpts = {}): Promise<Blob> {
  const m = await jxl(), d = rgba(c);
  const out = m.encode(d.data, d.width, d.height, {
    effort: Math.max(1, Math.min(9, Math.round(o.effort ?? 7))), quality: o.lossless ? 100 : Math.round(quality * 100), progressive: !!o.progressive,
    epf: -1, lossyPalette: false, decodingSpeedTier: 0, photonNoiseIso: 0, lossyModular: false, lossless: !!o.lossless,
  });
  if (!out) throw new Error(km("The JPEG XL encoder failed on this picture."));
  return blob(out, "image/jxl");
}

// PNG: full colour, or a palette of `colors`, then made smaller by oxipng
// without changing a pixel (level 0 skips that step).
export async function encodePng(c: Cv, o: EncOpts = {}): Promise<Blob> {
  const d = rgba(c);
  if (o.colors && o.colors < 256 * 256) {
    const { quantize } = await import("./gif");
    quantize(d.data, Math.max(2, Math.min(256, o.colors)), !!o.dither, d.width);
  }
  const bytes = await (await png())(new Uint8Array(d.data.buffer), d.width, d.height, 8);
  const level = o.level ?? 2;
  const out = level > 0 ? await squeeze(bytes, Math.min(6, level), { pixels: d.width * d.height, palette: !!o.colors && o.colors < 256 * 256, onProgress: o.onProgress }) : bytes;
  return blob(out, "image/png");
}

// TIFF: one strip, RGB or RGBA, uncompressed or Deflate (both open everywhere TIFF does).
export async function encodeTiff(c: Cv, o: EncOpts = {}): Promise<Blob> {
  const d = rgba(c).data, w = c.width, h = c.height;
  let alpha = false;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) { alpha = true; break; }
  const ch = alpha ? 4 : 3, raw = new Uint8Array(w * h * ch);
  for (let i = 0, j = 0; i < d.length; i += 4, j += ch) { raw[j] = d[i]; raw[j + 1] = d[i + 1]; raw[j + 2] = d[i + 2]; if (alpha) raw[j + 3] = d[i + 3]; }
  const data = o.tiffZip ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer()) : raw;
  // Tags, in ascending order: [tag, type (3 short, 4 long, 5 rational), count, value].
  const bpsAt = 8, resAt = bpsAt + 8, tags: [number, number, number, number][] = [
    [256, 4, 1, w], [257, 4, 1, h], [258, 3, ch, 0], [259, 3, 1, o.tiffZip ? 8 : 1], [262, 3, 1, 2], [273, 4, 1, 0], [277, 3, 1, ch],
    [278, 4, 1, h], [279, 4, 1, data.length], [282, 5, 1, 0], [283, 5, 1, 0], [284, 3, 1, 1], [296, 3, 1, 2], ...(alpha ? [[338, 3, 1, 2] as [number, number, number, number]] : []),
  ];
  const ifdAt = resAt + 16, ifdLen = 2 + tags.length * 12 + 4, dataAt = ifdAt + ifdLen;
  const out = new Uint8Array(dataAt + data.length), v = new DataView(out.buffer);
  out.set([0x49, 0x49, 42, 0]); v.setUint32(4, ifdAt, true);
  for (let k = 0; k < ch; k++) v.setUint16(bpsAt + k * 2, 8, true);
  v.setUint32(resAt, 72, true); v.setUint32(resAt + 4, 1, true); v.setUint32(resAt + 8, 72, true); v.setUint32(resAt + 12, 1, true);
  v.setUint16(ifdAt, tags.length, true);
  tags.forEach(([tag, type, count, value], i) => {
    const p = ifdAt + 2 + i * 12;
    v.setUint16(p, tag, true); v.setUint16(p + 2, type, true); v.setUint32(p + 4, count, true);
    if (tag === 258) { if (ch > 2) v.setUint32(p + 8, bpsAt, true); else v.setUint16(p + 8, 8, true); }
    else if (tag === 273) v.setUint32(p + 8, dataAt, true);
    else if (tag === 282) v.setUint32(p + 8, resAt, true);
    else if (tag === 283) v.setUint32(p + 8, resAt + 8, true);
    else if (type === 3) v.setUint16(p + 8, value, true);
    else v.setUint32(p + 8, value, true);
  });
  out.set(data, dataAt);
  return blob(out, "image/tiff");
}

// ---- Keeping EXIF (camera, date, place) from the original

// The EXIF block (a TIFF structure) of a JPEG, PNG or WebP, or null.
export async function exifOf(src: Blob): Promise<Uint8Array | null> {
  const b = new Uint8Array(await src.slice(0, 4 << 20).arrayBuffer()), v = new DataView(b.buffer);
  const tag = (o: number, n = 4) => String.fromCharCode(...b.subarray(o, o + n));
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let o = 2; o + 4 <= b.length;) {
      const m = v.getUint16(o);
      if (m === 0xffda || (m & 0xff00) !== 0xff00) break;
      const len = v.getUint16(o + 2);
      if (m === 0xffe1 && tag(o + 4, 6) === "Exif\0\0") return b.slice(o + 10, o + 2 + len);
      o += 2 + len;
    }
  } else if (tag(1, 3) === "PNG") {
    for (let o = 8; o + 8 <= b.length;) {
      const len = v.getUint32(o);
      if (tag(o + 4) === "eXIf") return b.slice(o + 8, o + 8 + len);
      if (tag(o + 4) === "IDAT") break;
      o += 12 + len;
    }
  } else if (tag(0) === "RIFF" && tag(8) === "WEBP") {
    for (let o = 12; o + 8 <= b.length;) {
      const len = v.getUint32(o + 4, true);
      if (tag(o) === "EXIF") { const e = b.slice(o + 8, o + 8 + len); return tag(0) === "Exif" ? e.slice(6) : e; }
      o += 8 + len + (len & 1);
    }
  }
  return null;
}

// The picture was turned upright when it was read: say so, or viewers turn it again.
function upright(exif: Uint8Array) {
  const v = new DataView(exif.buffer, exif.byteOffset, exif.byteLength), le = exif[0] === 0x49;
  if (exif.length < 8) return exif;
  const ifd = v.getUint32(4, le), n = ifd + 2 <= exif.length ? v.getUint16(ifd, le) : 0;
  for (let i = 0; i < n; i++) {
    const p = ifd + 2 + i * 12;
    if (p + 12 > exif.length) break;
    if (v.getUint16(p, le) === 0x0112) v.setUint16(p + 8, 1, le);
  }
  return exif;
}

const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const join = (...p: Uint8Array[]) => { const r = new Uint8Array(p.reduce((a, x) => a + x.length, 0)); let o = 0; for (const x of p) { r.set(x, o); o += x.length; } return r; };

// `out` with the EXIF of `source` in it. Formats that can't carry it here come back as they were.
export async function withExif(out: Blob, source: Blob): Promise<{ blob: Blob; kept: boolean }> {
  const exif0 = await exifOf(source);
  if (!exif0) return { blob: out, kept: false };
  const exif = upright(exif0), b = new Uint8Array(await out.arrayBuffer()), v = new DataView(b.buffer);
  if (out.type === "image/jpeg" && exif.length + 8 < 65535) {
    const app1 = new Uint8Array(4 + 6 + exif.length);
    app1.set([0xff, 0xe1, (exif.length + 8) >> 8, (exif.length + 8) & 255]); app1.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4); app1.set(exif, 10);
    // After JFIF's APP0 when there is one.
    const at = v.getUint16(2) === 0xffe0 ? 4 + v.getUint16(4) : 2;
    return { blob: new Blob([join(b.subarray(0, at), app1, b.subarray(at))], { type: out.type }), kept: true };
  }
  if (out.type === "image/png") {
    const body = join(new TextEncoder().encode("eXIf"), exif), chunk = new Uint8Array(12 + exif.length), cv = new DataView(chunk.buffer);
    cv.setUint32(0, exif.length); chunk.set(body, 4); cv.setUint32(8 + exif.length, crc(body));
    const at = 8 + 12 + v.getUint32(8); // after IHDR
    return { blob: new Blob([join(b.subarray(0, at), chunk, b.subarray(at))], { type: out.type }), kept: true };
  }
  if (out.type === "image/webp" && String.fromCharCode(...b.subarray(12, 16)) === "VP8X") {
    // Already extended (a lossy picture with transparency): set the EXIF flag and add the chunk.
    const ex = new Uint8Array(8 + exif.length + (exif.length & 1)), ev = new DataView(ex.buffer);
    ex.set(new TextEncoder().encode("EXIF")); ev.setUint32(4, exif.length, true); ex.set(exif, 8);
    const r = join(b, ex);
    r[20] |= 0x08;
    new DataView(r.buffer).setUint32(4, r.length - 8, true);
    return { blob: new Blob([r], { type: out.type }), kept: true };
  }
  if (out.type === "image/webp") {
    // A simple WebP becomes an extended one: VP8X (with the EXIF flag), the picture, then EXIF.
    const first = String.fromCharCode(...b.subarray(12, 16));
    let w = 0, h = 0, alpha = false;
    if (first === "VP8 ") { w = v.getUint16(26, true) & 0x3fff; h = v.getUint16(28, true) & 0x3fff; }
    else if (first === "VP8L") { const bits = v.getUint32(21, true); w = (bits & 0x3fff) + 1; h = ((bits >> 14) & 0x3fff) + 1; alpha = !!((bits >> 28) & 1); }
    else return { blob: out, kept: false };
    const vp8x = new Uint8Array(18), xv = new DataView(vp8x.buffer);
    vp8x.set(new TextEncoder().encode("VP8X")); xv.setUint32(4, 10, true); vp8x[8] = 0x08 | (alpha ? 0x10 : 0);
    xv.setUint16(12, (w - 1) & 0xffff, true); vp8x[14] = ((w - 1) >> 16) & 255; xv.setUint16(15, (h - 1) & 0xffff, true); vp8x[17] = ((h - 1) >> 16) & 255;
    const ex = new Uint8Array(8 + exif.length + (exif.length & 1)), ev = new DataView(ex.buffer);
    ex.set(new TextEncoder().encode("EXIF")); ev.setUint32(4, exif.length, true); ex.set(exif, 8);
    const body = join(vp8x, b.subarray(12), ex), r = join(b.subarray(0, 12), body);
    new DataView(r.buffer).setUint32(4, r.length - 8, true);
    return { blob: new Blob([r], { type: out.type }), kept: true };
  }
  return { blob: out, kept: false };
}
