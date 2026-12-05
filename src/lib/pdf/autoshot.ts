// Scan to PDF's hands-free parts, on plain numbers so Node tests run them:
//  - SteadyWatch: says when the page has held still, with its four corners
//    found, long enough to capture (and not again until the page has gone).
//  - findSpine: where a flattened two-page spread folds, so a book opened
//    flat gives two pages instead of one wide one.

import type { Pt, Quad, Raster } from "./quad";

// A page counts as steady after this many readings in a row (the camera is
// read about five times a second, so about a second).
export const STEADY_READINGS = 5;
// A corner may drift this share of the frame's diagonal between readings.
const DRIFT = 0.012;
// The page must cover at least this share of the frame.
const MIN_COVER = 0.2;

const area = (q: Pt[]) => {
  let a = 0;
  for (let i = 0; i < q.length; i++) {
    const p = q[i], n = q[(i + 1) % q.length];
    a += p.x * n.y - n.x * p.y;
  }
  return Math.abs(a) / 2;
};
const centre = (q: Pt[]) => ({ x: q.reduce((s, p) => s + p.x, 0) / q.length, y: q.reduce((s, p) => s + p.y, 0) / q.length });

export class SteadyWatch {
  private last: Quad | null = null;
  private run = 0;
  // After a capture the same page must not fire again: it re-arms once the
  // page is lost or has moved by this share of the frame diagonal.
  private taken: Quad | null = null;

  /** Feed one reading (null: no page found). Returns progress 0..1 and whether to capture now. */
  read(q: Quad | null, w: number, h: number): { progress: number; fire: boolean } {
    const diag = Math.hypot(w, h);
    if (!q || area(q) < w * h * MIN_COVER) {
      this.last = null;
      this.run = 0;
      this.taken = null;
      return { progress: 0, fire: false };
    }
    if (this.taken) {
      const a = centre(this.taken), b = centre(q);
      if (Math.hypot(a.x - b.x, a.y - b.y) < diag * 0.12 && Math.abs(area(q) - area(this.taken)) < area(this.taken) * 0.3) {
        // Still the page already taken: wait for it to be turned over.
        this.last = q;
        this.run = 0;
        return { progress: 0, fire: false };
      }
      this.taken = null;
    }
    const still = this.last && q.every((p, i) => Math.hypot(p.x - this.last![i].x, p.y - this.last![i].y) < diag * DRIFT);
    this.run = still ? this.run + 1 : 1;
    this.last = q;
    const progress = Math.min(1, (this.run - 1) / (STEADY_READINGS - 1));
    if (this.run >= STEADY_READINGS) {
      this.taken = q;
      this.run = 0;
      return { progress: 1, fire: true };
    }
    return { progress, fire: false };
  }

  /** A page was taken by hand: don't take the same one again by itself. */
  took(q: Quad | null) {
    this.taken = q;
    this.run = 0;
  }

  reset() {
    this.last = null;
    this.run = 0;
    this.taken = null;
  }
}

// ── Book spreads

const luma = (r: Raster, i: number) => (r.data[i] * 77 + r.data[i + 1] * 150 + r.data[i + 2] * 29) >> 8;

// The fold of a flattened spread, as a column (pixels from the left), or
// null when this doesn't look like a spread (a single page: tall, not wide).
// The gutter is the darkest, most inky narrow band near the middle: the shadow
// of the fold plus the curve of the paper. With no clear band the middle is used.
export function findSpine(r: Raster): number | null {
  const { width: w, height: h } = r;
  if (w < h * 1.15) return null;
  // Average brightness of each column, over the middle 80% of the height (the edges are table).
  const y0 = Math.floor(h * 0.1), y1 = Math.ceil(h * 0.9);
  const col = new Float64Array(w);
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = y0; y < y1; y++) s += luma(r, (y * w + x) * 4);
    col[x] = s / (y1 - y0);
  }
  // Smoothed over a band as wide as the gutter's shadow.
  const half = Math.max(2, Math.round(w * 0.012));
  const smooth = new Float64Array(w);
  for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let k = -half; k <= half; k++) {
      const xx = x + k;
      if (xx >= 0 && xx < w) { s += col[xx]; n++; }
    }
    smooth[x] = s / n;
  }
  const lo = Math.floor(w * 0.38), hi = Math.ceil(w * 0.62);
  let best = lo;
  for (let x = lo; x <= hi; x++) if (smooth[x] < smooth[best]) best = x;
  // Compared with the paper a little way to each side: a real gutter is a dip.
  const side = Math.round(w * 0.1);
  const around = (smooth[Math.max(0, best - side)] + smooth[Math.min(w - 1, best + side)]) / 2;
  if (around - smooth[best] < around * 0.03) return Math.round(w / 2);
  return best;
}

const cropRaster = (r: Raster, x0: number, x1: number): Raster => {
  const w = x1 - x0;
  const data = new Uint8ClampedArray(w * r.height * 4);
  for (let y = 0; y < r.height; y++) data.set(r.data.subarray((y * r.width + x0) * 4, (y * r.width + x1) * 4), y * w * 4);
  return { data, width: w, height: r.height };
};

/** A flattened spread as its left and right pages; a single page comes back as it is. */
export function splitSpread(r: Raster): Raster[] {
  const s = findSpine(r);
  if (s === null || s < r.width * 0.2 || s > r.width * 0.8) return [r];
  return [cropRaster(r, 0, s), cropRaster(r, s, r.width)];
}

// ── Flatten the curve
//
// Near the fold the paper bends away from the camera, so the printed lines
// sag towards the gutter. Per column strip, the text's row profile (how much
// ink on each row) is matched against the profile of the flat part of the
// page, which gives how far that strip's lines sit above or below where they
// belong. Columns are then moved up or down by that amount.

const inkOf = (r: Raster): { v: Float32Array; any: boolean } => {
  const { width: w, height: h } = r;
  const g = new Float32Array(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0; i < w * h; i++) { const l = luma(r, i * 4); g[i] = l; hist[l]++; }
  // The paper is the bright end; ink is what is clearly darker than it.
  let acc = 0, bg = 255;
  for (let l = 0; l < 256; l++) { acc += hist[l]; if (acc >= w * h * 0.8) { bg = l; break; } }
  let n = 0;
  for (let i = 0; i < w * h; i++) { const d = Math.max(0, bg - g[i] - 25); g[i] = d; if (d > 0) n++; }
  return { v: g, any: n > w * h * 0.002 };
};

/**
 * How far to move each column of one page up or down (pixels; value s means the
 * column's pixel at y + s goes to y), or null when the page has no text to judge
 * by or no visible curve. `gutter` is the side the fold is on.
 */
export function curveShifts(r: Raster, gutter: "left" | "right"): Float32Array | null {
  const { width: w, height: h } = r;
  if (w < 60 || h < 60) return null;
  const { v, any } = inkOf(r);
  if (!any) return null;
  const strip = Math.max(6, Math.round(w * 0.02));
  const smoothH = Math.max(1, Math.round(h * 0.003));
  const profile = (x0: number, x1: number) => {
    const p = new Float32Array(h);
    for (let y = 0; y < h; y++) { let s = 0; for (let x = x0; x < x1; x++) s += v[y * w + x]; p[y] = s; }
    const q = new Float32Array(h);
    let mean = 0;
    for (let y = 0; y < h; y++) {
      let s = 0, n = 0;
      for (let k = -smoothH; k <= smoothH; k++) { const yy = y + k; if (yy >= 0 && yy < h) { s += p[yy]; n++; } }
      q[y] = s / n; mean += q[y];
    }
    mean /= h;
    for (let y = 0; y < h; y++) q[y] -= mean;
    return q;
  };
  // A distance from the gutter, as a share of the page, to a column.
  const colAt = (frac: number) => Math.round(gutter === "right" ? w - frac * w : frac * w);
  const span = (f0: number, f1: number): [number, number] => {
    const a = colAt(f0), b = colAt(f1);
    return [Math.min(a, b), Math.max(a, b)];
  };
  // The flat part: 35% to 75% of the page away from the fold.
  const [r0, r1] = span(0.35, 0.75);
  const ref = profile(r0, r1);
  let refPow = 0;
  for (let y = 0; y < h; y++) refPow += ref[y] * ref[y];
  if (refPow < 1) return null;
  const maxD = Math.round(h * 0.08), stepMax = Math.max(1, Math.round(h * 0.004));
  // Walk from the flat part towards the fold, one strip at a time.
  const region = 0.35;
  const count = Math.ceil((region * w) / strip);
  let prev = 0;
  const found: [number, number][] = [];
  for (let k = 0; k < count; k++) {
    const [x0, x1] = span(Math.max(0, region - (k + 1) * (strip / w)), region - k * (strip / w));
    if (x1 - x0 < 2) continue;
    const p = profile(x0, x1);
    let best = prev, bestScore = -Infinity;
    for (let d = Math.max(-maxD, prev - stepMax); d <= Math.min(maxD, prev + stepMax); d++) {
      let s = 0;
      for (let y = Math.max(0, -d); y < Math.min(h, h - d); y++) s += p[y + d] * ref[y];
      if (s > bestScore) { bestScore = s; best = d; }
    }
    // A strip without lines (a margin, a picture) keeps the shift before it.
    let pp = 0;
    for (let y = 0; y < h; y++) pp += p[y] * p[y];
    if (pp > 0 && bestScore / Math.sqrt(pp * refPow) > 0.25) prev = best;
    found.push([(x0 + x1) / 2, prev]);
  }
  if (!found.length || Math.max(...found.map((f) => Math.abs(f[1]))) < Math.max(2, h * 0.006)) return null;
  // Between strip centres the shift is interpolated; the flat part is 0.
  found.sort((a, b) => a[0] - b[0]);
  const edge = colAt(region);
  const raw = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    if (gutter === "right" ? x <= edge : x >= edge) continue;
    let j = 0;
    while (j < found.length - 1 && found[j + 1][0] < x) j++;
    const [c0, v0] = found[j], [c1, v1] = found[Math.min(j + 1, found.length - 1)];
    raw[x] = x <= c0 ? v0 : x >= c1 ? v1 : v0 + ((v1 - v0) * (x - c0)) / (c1 - c0);
  }
  // A box blur evens out the steps.
  const blur = Math.max(1, Math.round(strip / 2));
  const shifts = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let k = -blur; k <= blur; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += raw[xx]; n++; } }
    shifts[x] = s / n;
  }
  return shifts;
}

/** One page with its curved lines straightened; the page itself when there is nothing to straighten. */
export function flattenCurve(r: Raster, gutter: "left" | "right"): Raster {
  const shifts = curveShifts(r, gutter);
  if (!shifts) return r;
  const { width: w, height: h } = r;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let x = 0; x < w; x++) {
    const s = shifts[x];
    for (let y = 0; y < h; y++) {
      const sy = y + s;
      const y0 = Math.floor(sy), f = sy - y0;
      const a = Math.min(h - 1, Math.max(0, y0)), b = Math.min(h - 1, Math.max(0, y0 + 1));
      const o = (y * w + x) * 4, ia = (a * w + x) * 4, ib = (b * w + x) * 4;
      for (let c = 0; c < 4; c++) out[o + c] = r.data[ia + c] * (1 - f) + r.data[ib + c] * f;
    }
  }
  return { data: out, width: w, height: h };
}

/** A spread as its two pages with the curve near the fold straightened (a single page is left alone). */
export function splitFlat(r: Raster): Raster[] {
  const pages = splitSpread(r);
  return pages.length === 2 ? [flattenCurve(pages[0], "right"), flattenCurve(pages[1], "left")] : pages;
}

/** Pages side by side as one picture (for the preview). */
export function joinPages(pages: Raster[]): Raster {
  if (pages.length === 1) return pages[0];
  const h = pages[0].height, w = pages.reduce((a, p) => a + p.width, 0);
  const data = new Uint8ClampedArray(w * h * 4);
  let x0 = 0;
  for (const p of pages) {
    for (let y = 0; y < h; y++) data.set(p.data.subarray(y * p.width * 4, (y + 1) * p.width * 4), (y * w + x0) * 4);
    x0 += p.width;
  }
  return { data, width: w, height: h };
}
