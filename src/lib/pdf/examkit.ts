"use client";

// ── Exam photo and signature kit
// Application forms (exams, scholarships, KYC) want a photo or signature at
// exact pixel dimensions and inside a range of kilobytes. This crops (or
// pads) to the size, then finds the highest MozJPEG quality under the
// maximum. A simple image that stays under the minimum even at top quality
// is padded with a JPEG comment, which viewers ignore, and the result says
// so. The presets are examples only: each portal publishes its own rules.

import { baseName, type Output, type Progress } from "./common";
import { encodeJpeg } from "./jpeg";
import { fromRGBA, luma, resample, type Pixels } from "./pixels";

export type ExamSpec = { w: number; h: number; minKb: number; maxKb: number };

// Typical of what portals ask for; not any one portal's official rules.
export const EXAM_PRESETS = {
  photo: { w: 200, h: 230, minKb: 20, maxKb: 50 },
  signature: { w: 140, h: 60, minKb: 10, maxKb: 20 },
  // What bank exams (IBPS, SBI, RBI) have long asked for besides the photo
  // and signature above, scanned at 200 dpi.
  thumb: { w: 240, h: 240, minKb: 20, maxKb: 50 },
  declaration: { w: 800, h: 400, minKb: 50, maxKb: 100 },
  // 35 x 45 mm at 300 dpi, the common passport-photo shape.
  passport: { w: 413, h: 531, minKb: 20, maxKb: 100 },
} satisfies Record<string, ExamSpec>;

export type Fit = "crop" | "pad";

// The part of `p` at the aspect ratio of w x h ("crop"; `anchor` says which
// part, "top-center" to keep a head, the middle by default), or all of it on
// white ("pad"), resampled to exactly w x h.
function frame(p: Pixels & { ch: 1 | 3 }, w: number, h: number, fit: Fit, anchor = "middle-center"): Pixels {
  if (fit === "crop") {
    const cw = Math.min(p.w, Math.round((p.h * w) / h));
    const chh = Math.min(p.h, Math.round((p.w * h) / w));
    const [v, hz] = anchor.split("-");
    const x0 = hz === "left" ? 0 : hz === "right" ? p.w - cw : Math.floor((p.w - cw) / 2);
    const y0 = v === "top" ? 0 : v === "bottom" ? p.h - chh : Math.floor((p.h - chh) / 2);
    const data = new Uint8Array(cw * chh * p.ch);
    for (let y = 0; y < chh; y++) data.set(p.data.subarray(((y0 + y) * p.w + x0) * p.ch, ((y0 + y) * p.w + x0 + cw) * p.ch), y * cw * p.ch);
    return resample({ w: cw, h: chh, ch: p.ch, data }, w, h);
  }
  const s = Math.min(w / p.w, h / p.h);
  const inner = resample(p, Math.max(1, Math.round(p.w * s)), Math.max(1, Math.round(p.h * s)));
  const data = new Uint8Array(w * h * p.ch).fill(255);
  const x0 = Math.floor((w - inner.w) / 2);
  const y0 = Math.floor((h - inner.h) / 2);
  for (let y = 0; y < inner.h; y++) data.set(inner.data.subarray(y * inner.w * p.ch, (y + 1) * inner.w * p.ch), ((y0 + y) * w + x0) * p.ch);
  return { w, h, ch: p.ch, data };
}

// Comment segments (FF FE) right after the start marker, adding `extra` bytes.
function pad(jpg: Uint8Array, extra: number): Uint8Array {
  const parts: Uint8Array[] = [];
  for (let left = extra; left > 0; ) {
    // A segment holds at most 65,533 bytes of data, and needs at least 1.
    const n = Math.min(65533, Math.max(1, left - 4));
    const seg = new Uint8Array(4 + n).fill(0x20);
    seg.set([0xff, 0xfe, (n + 2) >> 8, (n + 2) & 0xff]);
    parts.push(seg);
    left -= seg.length;
  }
  const size = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(jpg.length + size);
  out.set(jpg.subarray(0, 2));
  let at = 2;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  out.set(jpg.subarray(2), at);
  return out;
}

// fits: inside the range. padded: brought up to the minimum with a comment.
// tooBig: over the maximum even at the lowest quality.
export type FitNote = "fits" | "padded" | "tooBig";

// The JPEG's JFIF header says `dpi` dots per inch (portals that check 200 or
// 300 dpi read it there). Same length, so sizes found while fitting still hold.
export function withDpi(jpeg: Uint8Array, dpi: number): Uint8Array {
  const d = Math.round(dpi);
  if (!(d >= 1 && d <= 65535)) return jpeg;
  const jfif = jpeg[2] === 0xff && jpeg[3] === 0xe0 && String.fromCharCode(...jpeg.subarray(6, 11)) === "JFIF\0";
  if (!jfif) {
    // No JFIF header: one is added (18 bytes) right after the start marker.
    const app0 = new Uint8Array([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, d >> 8, d & 255, d >> 8, d & 255, 0, 0]);
    return new Uint8Array([...jpeg.subarray(0, 2), ...app0, ...jpeg.subarray(2)]);
  }
  const out = jpeg.slice();
  out[13] = 1; // dots per inch
  out[14] = d >> 8; out[15] = d & 255; out[16] = d >> 8; out[17] = d & 255;
  return out;
}

// A strip under the photo (a name and date, as some forms ask): the photo
// fills the frame above it.
function stack(top: Pixels & { ch: 1 | 3 }, below: Pixels & { ch: 1 | 3 }): Pixels & { ch: 1 | 3 } {
  const ch = top.ch;
  const data = new Uint8Array(top.w * (top.h + below.h) * ch);
  data.set(top.data);
  const at = top.w * top.h * ch;
  for (let i = 0; i < below.w * below.h; i++) {
    const v = below.ch === ch ? null : below.ch === 1 ? below.data[i] : Math.round(0.299 * below.data[i * 3] + 0.587 * below.data[i * 3 + 1] + 0.114 * below.data[i * 3 + 2]);
    for (let c = 0; c < ch; c++) data[at + i * ch + c] = v ?? below.data[i * ch + c];
  }
  return { w: top.w, h: top.h + below.h, ch, data };
}

export async function fitImage(src: Pixels, o: ExamSpec & { fit: Fit; gray: boolean; anchor?: string; dpi?: number; below?: Pixels }): Promise<{ bytes: Uint8Array; quality: number; note: FitNote }> {
  const w = Math.max(1, Math.round(o.w));
  const h = Math.max(1, Math.round(o.h));
  const maxBytes = Math.floor(o.maxKb * 1024);
  const minBytes = Math.ceil(Math.min(o.minKb, o.maxKb) * 1024);
  let px = src.ch === 4 ? null : (src as Pixels & { ch: 1 | 3 });
  if (!px) throw new Error("CMYK pixels");
  if (o.gray && px.ch === 3) px = luma(px) as Pixels & { ch: 1 };
  const below = o.below && o.below.ch !== 4 && o.below.w === w && o.below.h < h ? (o.below as Pixels & { ch: 1 | 3 }) : null;
  const top = frame(px, w, h - (below?.h ?? 0), o.fit, o.anchor) as Pixels & { ch: 1 | 3 };
  const out = below ? stack(top, below) : top;

  // The highest quality from 10 to 95 that fits under the maximum.
  const at = new Map<number, Uint8Array>();
  const enc = async (q: number) => at.get(q) ?? at.set(q, o.dpi ? withDpi(await encodeJpeg(out, q), o.dpi) : await encodeJpeg(out, q)).get(q)!;
  let lo = 10;
  let hi = 95;
  if ((await enc(lo)).length > maxBytes) return { bytes: at.get(lo)!, quality: lo, note: "tooBig" };
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if ((await enc(mid)).length <= maxBytes) lo = mid;
    else hi = mid - 1;
  }
  const bytes = at.get(lo)!;
  if (bytes.length >= minBytes) return { bytes, quality: lo, note: "fits" };
  // Aim a little over the minimum, never past the maximum.
  const want = Math.min(maxBytes - 4, minBytes + 512);
  return { bytes: pad(bytes, want - bytes.length), quality: lo, note: "padded" };
}

// The spec an options panel describes: a preset, or custom numbers.
export function examSpec(o: { preset: string; w: number; h: number; minKb: number; maxKb: number }): ExamSpec {
  const preset = EXAM_PRESETS[o.preset as keyof typeof EXAM_PRESETS];
  return preset ?? { w: o.w, h: o.h, minKb: o.minKb, maxKb: o.maxKb };
}

// Browser side: every image file, upright and flattened on white, then fitted.
// Very large photos are first drawn at most four times the target size, which
// keeps memory low; the final resampling is fitImage's own.
// Notes: exam:{fits|padded|tooBig}:{w}:{h}:{bytes}:{minKb}:{maxKb}
// The strip's height for its lines: about a tenth of the frame a line, at
// least 12 px a line, never more than a third of the frame.
export function bandHeight(h: number, lines: number): number {
  return lines ? Math.min(Math.floor(h / 3), Math.max(12 * lines, Math.round(h * 0.1 * lines))) : 0;
}

// Black text on white, each line centred and shrunk to fit the width.
function band(w: number, h: number, lines: string[]): Pixels {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lh = h / lines.length;
  lines.forEach((line, i) => {
    let size = Math.max(6, Math.floor(lh * 0.72));
    const font = (n: number) => `600 ${n}px system-ui, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Devanagari", sans-serif`;
    ctx.font = font(size);
    while (size > 6 && ctx.measureText(line).width > w - 4) ctx.font = font(--size);
    ctx.fillText(line, w / 2, lh * (i + 0.5), w - 4);
  });
  const px = fromRGBA(ctx.getImageData(0, 0, w, h), 3);
  c.width = c.height = 0;
  return px;
}

export async function examKit(files: File[], o: { spec: ExamSpec; fit: Fit; gray: boolean; anchor?: string; dpi?: number; caption?: string[] }, progress?: Progress): Promise<Output[]> {
  const { loadImage } = await import("./images");
  const out: Output[] = [];
  const lines = (o.caption ?? []).map((l) => l.trim()).filter(Boolean);
  const below = lines.length ? band(o.spec.w, bandHeight(o.spec.h, lines.length), lines) : undefined;
  for (let i = 0; i < files.length; i++) {
    const bmp = await loadImage(files[i]);
    const s = Math.min(1, (4 * Math.max(o.spec.w, o.spec.h)) / Math.min(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * s));
    canvas.height = Math.max(1, Math.round(bmp.height * s));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const px = fromRGBA(ctx.getImageData(0, 0, canvas.width, canvas.height), 3);
    canvas.width = canvas.height = 0;
    const r = await fitImage(px, { ...o.spec, fit: o.fit, gray: o.gray, anchor: o.anchor, dpi: o.dpi, below });
    out.push({
      name: `${baseName(files[i].name)}-${o.spec.w}x${o.spec.h}.jpg`,
      blob: new Blob([r.bytes as BlobPart], { type: "image/jpeg" }),
      note: `exam:${r.note}:${o.spec.w}:${o.spec.h}:${r.bytes.length}:${o.spec.minKb}:${o.spec.maxKb}`,
    });
    progress?.(i + 1, files.length);
  }
  return out;
}
