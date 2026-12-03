"use client";

// ── Compress to a size
// Portals for exams, visas and KYC cap uploads at 100 or 200 KB. This runs
// Compress (./optimize.ts) at a sliding setting, from 30 dpi at JPEG quality
// 20 up to 300 dpi at quality 85, and keeps the best-looking result that
// fits. When even the lowest colour setting is too big and greyscale is
// allowed, it tries that last. Text and vector drawings are never rasterised,
// so the text layer survives; that also means a file of mostly text can have
// a floor it can't go under, and then the result says so, unless turning
// pages into pictures is allowed: then every page becomes a JPEG at the
// highest resolution that fits, with its text kept as an invisible layer.

import { PDFDocument } from "pdf-lib";
import { baseName, bytesOf, closePdf, openPdf, pdfBlob, renderPage, type Output, type Progress } from "./common";
import { shrink, stripPdf, wantsStrip, type PixelCache, type Settings, type Strip } from "./optimize";
import { memoryBudget } from "../budget";

const MIN_DPI = 30;
const MAX_DPI = 300;
const MIN_Q = 20;
const MAX_Q = 85;
// Passes after the first; each re-encodes every image.
const STEPS = 6;
// Close enough: stop once a result uses this much of the target.
const NEAR = 0.9;

// Position t from 0 (smallest) to 1 (best). Resolution moves on a log scale,
// so each step changes the pixel count by a similar factor.
export function settingsAt(t: number, gray: boolean): Settings {
  const dpi = Math.round(MIN_DPI * (MAX_DPI / MIN_DPI) ** t);
  return {
    dpi,
    quality: Math.round(MIN_Q + (MAX_Q - MIN_Q) * t),
    // Images that are never drawn: about an A4 page's long side.
    maxSide: Math.round(dpi * 11.7),
    keepCmyk: false,
    gray,
    // Small steps count here: a size cap is all about the last few KB.
    resampleBelow: 0.97,
  };
}

// Notes on the result (src/components/workspace/Results.tsx):
//   underTarget:{target}:{size}                    already fits, returned as it is
//   target:{target}:{original}:{size}:{dpi}:{grey}  fits; dpi and grey (0/1) used
//   targetMissed:{target}:{original}:{size}         can't fit; the smallest result
//   targetRaster:{target}:{original}:{size}:{dpi}:{grey}  fits with the pages as pictures
//   targetMissedRaster:{target}:{original}:{size}   can't fit even as pictures
export async function compressToSize(file: File, o: { targetBytes: number; gray: boolean; raster?: boolean; strip?: Strip }, progress?: Progress, signal?: AbortSignal): Promise<Output[]> {
  const original = await bytesOf(file);
  const target = Math.max(1, Math.floor(o.targetBytes));
  const name = `${baseName(file.name)}-${Math.round(target / 1024)}kb.pdf`;
  if (original.length <= target) {
    const kept = wantsStrip(o.strip) ? await stripPdf(original, o.strip) : original;
    return [{ name, blob: pdfBlob(kept), note: `underTarget:${target}:${kept.length}` }];
  }

  // Decoded images are reused between passes, up to a quarter of the device's
  // budget (src/lib/budget.ts): 256 MB at least, 1 GB at most.
  const cache: PixelCache = { map: new Map(), bytes: 0, limit: Math.min(1024 << 20, Math.max(256 << 20, memoryBudget() / 4)) };
  const total = STEPS + 2;
  let pass = 0;
  const run = async (t: number, gray: boolean) => {
    const bytes = await shrink(file, { ...settingsAt(t, gray), strip: o.strip }, (d, n) => progress?.(pass + d / Math.max(1, n), total), cache, signal);
    progress?.(++pass, total);
    return bytes;
  };

  // The bottom first: if it doesn't fit, nothing will.
  let gray = false;
  let low = await run(0, false);
  if (low.length > target && o.gray) {
    const g = await run(0, true);
    if (g.length < low.length) {
      low = g;
      gray = true;
    }
  }
  if (low.length > target) {
    let smallest = low.length < original.length ? low : wantsStrip(o.strip) ? await stripPdf(original, o.strip) : original;
    if (o.raster) {
      const r = await asPictures(file, target, o.gray, progress, signal);
      if (r.fits) return [{ name, blob: pdfBlob(r.bytes), note: `targetRaster:${target}:${original.length}:${r.bytes.length}:${r.dpi}:${r.gray ? 1 : 0}` }];
      if (r.bytes.length < smallest.length) smallest = r.bytes;
      return [{ name, blob: pdfBlob(smallest), note: `targetMissedRaster:${target}:${original.length}:${smallest.length}` }];
    }
    return [{ name, blob: pdfBlob(smallest), note: `targetMissed:${target}:${original.length}:${smallest.length}` }];
  }

  // Then in between: guess where the target falls from the log of the sizes
  // at both ends, and narrow down. The top is never run (at full resolution
  // it is the slowest pass by far); the original's size stands in for it,
  // since no pass makes an image bigger than it was.
  let best = { t: 0, bytes: low };
  let lo = { t: 0, size: low.length };
  let hi = { t: 1, size: original.length };
  for (let i = 0; i < STEPS && best.bytes.length < target * NEAR && hi.t - lo.t > 0.01; i++) {
    const want = Math.log(target * 0.97);
    const guess = lo.t + ((want - Math.log(lo.size)) / (Math.log(hi.size) - Math.log(lo.size))) * (hi.t - lo.t);
    // Never too close to either end, so the bracket keeps shrinking.
    const span = hi.t - lo.t;
    const t = Math.min(hi.t - span * 0.05, Math.max(lo.t + span * 0.05, Number.isFinite(guess) ? guess : lo.t + span / 2));
    const bytes = await run(t, gray);
    if (bytes.length <= target) {
      lo = { t, size: bytes.length };
      if (bytes.length > best.bytes.length) best = { t, bytes };
    } else hi = { t, size: bytes.length };
  }
  progress?.(total, total);
  const { dpi } = settingsAt(best.t, gray);
  return [{ name, blob: pdfBlob(best.bytes), note: `target:${target}:${original.length}:${best.bytes.length}:${dpi}:${gray ? 1 : 0}` }];
}

// Resolution and JPEG quality for pages as pictures, best first.
const LADDER: [number, number][] = [[150, 72], [120, 66], [100, 60], [85, 55], [72, 50], [60, 45], [50, 40], [40, 35], [30, 30]];

// Every page as a JPEG at the best rung of LADDER that fits `target`, its
// text kept as an invisible layer so it can still be searched and copied.
// Greyscale is tried at the bottom when allowed.
async function asPictures(file: File, target: number, allowGray: boolean, progress?: Progress, signal?: AbortSignal) {
  const { encodeJpeg } = await import("./jpeg");
  const { addInvisibleText } = await import("./textlayer");
  const { pageText } = await import("./text");
  const { runsToWords } = await import("./convert");
  const src = await openPdf(await bytesOf(file));
  try {
    const n = src.numPages;
    const words = new Map<number, ReturnType<typeof runsToWords>>();
    const build = async (dpi: number, quality: number, gray: boolean) => {
      const doc = await PDFDocument.create();
      for (let i = 1; i <= n; i++) {
        signal?.throwIfAborted();
        const page = await src.getPage(i);
        const v = page.getViewport({ scale: 1 });
        const canvas = await renderPage(page, dpi / 72, "#ffffff", { signal });
        const { data, width, height } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
        canvas.width = canvas.height = 0;
        const ch = gray ? 1 : 3, px = new Uint8Array(width * height * ch);
        for (let p = 0, q = 0; p < data.length; p += 4, q += ch) {
          if (gray) px[q] = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
          else { px[q] = data[p]; px[q + 1] = data[p + 1]; px[q + 2] = data[p + 2]; }
        }
        const jpg = await doc.embedJpg(await encodeJpeg({ w: width, h: height, ch, data: px }, quality));
        const out = doc.addPage([v.width, v.height]);
        out.drawImage(jpg, { x: 0, y: 0, width: v.width, height: v.height });
        if (!words.has(i)) words.set(i, runsToWords((await pageText(page)).items, v.height));
        addInvisibleText(doc, out, words.get(i)!);
        page.cleanup();
      }
      return doc.save({ useObjectStreams: true });
    };
    // The bottom rung first: if that doesn't fit, nothing will.
    let i = LADDER.length - 1, gray = false;
    let bytes = await build(...LADDER[i], false);
    progress?.(1, 4);
    if (bytes.length > target && allowGray) {
      const g = await build(...LADDER[i], true);
      if (g.length < bytes.length) { bytes = g; gray = true; }
    }
    if (bytes.length > target) return { fits: false, bytes, dpi: LADDER[i][0], gray };
    // Then halve the rungs above until the best fitting one is found.
    let lo = 0, hi = LADDER.length - 1, best = { bytes, at: i };
    for (let step = 2; lo < hi; step++) {
      const mid = Math.floor((lo + hi) / 2);
      const b = await build(...LADDER[mid], gray);
      progress?.(Math.min(3.9, step), 4);
      if (b.length <= target) { best = { bytes: b, at: mid }; hi = mid; } else lo = mid + 1;
    }
    i = best.at;
    return { fits: true, bytes: best.bytes, dpi: LADDER[i][0], gray };
  } finally {
    await closePdf(src);
  }
}
