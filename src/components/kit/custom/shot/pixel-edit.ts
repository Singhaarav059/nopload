import { fromPixels, keep } from "./assets";
import type { Doc, Pt, Rect } from "./doc";
import { grow } from "./geom";
import { has as hasPx, type Mask } from "./masks";
import { paint } from "./render";
import type { Lifted } from "./Stage";
import type { Vision } from "./vision";

export const clampR = (r: Rect, d: Doc): Rect => { const x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y)); return { x, y, w: Math.min(d.w, Math.ceil(r.x + r.w)) - x, h: Math.min(d.h, Math.ceil(r.y + r.h)) - y }; };

// The picture itself (with its own changes: rebuilt backgrounds, recolours, moved parts and
// retyped lines), without what's drawn on it, over a part of it: what lifting and retyping read.
export function pictureAt(d: Doc, r: Rect): Uint8ClampedArray {
  const c = new OffscreenCanvas(r.w, r.h), g = c.getContext("2d", { willReadFrequently: true })!;
  g.translate(-r.x, -r.y);
  const own = { ...d, objects: d.objects.filter((o) => o.kind === "patch" || (o.kind === "image" && o.from === "lift") || (o.kind === "text" && o.orig !== undefined)) };
  paint(g, c, own, r);
  return g.getImageData(0, 0, r.w, r.h).data;
}
// The smallest box round the pixels with any alpha.
export function trim(px: Uint8ClampedArray, w: number, h: number): Rect | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
export function sub(px: Uint8ClampedArray, w: number, r: Rect): Uint8ClampedArray {
  const out = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) out.set(px.subarray(((r.y + y) * w + r.x) * 4, ((r.y + y) * w + r.x + r.w) * 4), y * r.w * 4);
  return out;
}
const inPoly = (pts: Pt[], x: number, y: number) => {
  let on = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) on = !on;
  }
  return on;
};

export async function extractRegion(
  vision: Vision, d: Doc, region: Rect, pts: Pt[] | null, m?: Mask,
): Promise<Lifted | null> {
  const R = clampR(region, d);
  if (R.w <= 0 || R.h <= 0) return null;
  const C = clampR(grow(R, 8), d);
  const px = pictureAt(d, C);
  const shape = new Uint8Array(C.w * C.h);
  for (let y = R.y; y < R.y + R.h; y++) {
    for (let x = R.x; x < R.x + R.w; x++) {
      const cx = x + 0.5, cy = y + 0.5;
      if ((!pts || inPoly(pts, cx, cy)) && (!m || hasPx(m, cx, cy))) {
        shape[(y - C.y) * C.w + x - C.x] = 1;
      }
    }
  }
  const { cut, fill } = await vision.run<{ cut: Uint8ClampedArray; fill: Uint8ClampedArray }>({
    op: "lift", px, w: C.w, h: C.h, shape,
  });
  const a = trim(cut, C.w, C.h);
  const b = trim(fill, C.w, C.h);
  if (!a || !b) return null;
  return {
    x: C.x + a.x, y: C.y + a.y, w: a.w, h: a.h,
    cut: keep(fromPixels(sub(cut, C.w, a), a.w, a.h)),
    fx: C.x + b.x, fy: C.y + b.y, fw: b.w, fh: b.h,
    fill: keep(fromPixels(sub(fill, C.w, b), b.w, b.h)),
  };
}
