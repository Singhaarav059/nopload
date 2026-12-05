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
