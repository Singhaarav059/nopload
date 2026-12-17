// Four-corner rectification. Corners are TL, TR, BR, BL in source-image
// coordinates normalized to 0–1. The inverse map (rectangle -> source) avoids
// holes in the result and uses premultiplied interpolation across transparency.
export type Corner = readonly [number, number];
export type Quad = readonly [Corner, Corner, Corner, Corner];
export const FULL_QUAD: Quad = [[0, 0], [1, 0], [1, 1], [0, 1]];
export type PerspectivePlan = {
  width: number;
  height: number;
  // [a,b,c,d,e,f,g,h] maps (u,v) to ((au+bv+c)/(gu+hv+1), (du+ev+f)/(gu+hv+1)).
  map: readonly [number, number, number, number, number, number, number, number];
};

export function perspectivePlan(q: Quad, w: number, h: number, maxPixels = 8_000_000, maxSide = 8192): PerspectivePlan | null {
  if (w < 2 || h < 2 || !q.every((p) => p.every((s) => Number.isFinite(s) && s >= 0 && s <= 1))) return null;
  // Reject concave, crossed, reversed and nearly collinear selections.
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) < 1e-6) return null;
  }
  const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(det) < 1e-6) return null;
  const g = (dx3 * dy2 - dx2 * dy3) / det, k = (dx1 * dy3 - dx3 * dy1) / det;
  if (Math.min(1 + g, 1 + k, 1 + g + k) < 1e-5) return null;
  const edge = (a: Corner, b: Corner) => Math.hypot((a[0] - b[0]) * w, (a[1] - b[1]) * h);
  const ow = Math.max(edge(q[0], q[1]), edge(q[3], q[2]));
  const oh = Math.max(edge(q[0], q[3]), edge(q[1], q[2]));
  const scale = Math.min(1, maxSide / Math.max(ow, oh), Math.sqrt(maxPixels / (ow * oh)));
  return { width: Math.max(2, Math.floor(ow * scale + 1e-8)), height: Math.max(2, Math.floor(oh * scale + 1e-8)),
    map: [x1 - x0 + g*x1, x3 - x0 + k*x3, x0, y1 - y0 + g*y1, y3 - y0 + k*y3, y0, g, k] };
}

export function warpPerspective(src: Uint8ClampedArray, w: number, h: number, plan: PerspectivePlan) {
  const { width, height, map: [a,b,c,d,e,f,g,k] } = plan;
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0, j = 0; y < height; y++) {
    const v = (y + .5) / height, hu = b * v + c, hv = e * v + f, div = k * v + 1;
    for (let x = 0; x < width; x++, j += 4) {
      const u = (x + .5) / width, z = 1 / (g * u + div);
      const px = Math.max(0, Math.min(w - 1, (a * u + hu) * z * w - .5));
      const py = Math.max(0, Math.min(h - 1, (d * u + hv) * z * h - .5));
      const ix = Math.floor(px), iy = Math.floor(py), mx = px - ix, my = py - iy;
      const tl = 4 * (iy * w + ix), tr = tl + (ix + 1 < w ? 4 : 0);
      const bl = tl + (iy + 1 < h ? 4 * w : 0), br = bl + (tr - tl);
      const wa = (1 - mx) * (1 - my) * src[tl + 3], wb = mx * (1 - my) * src[tr + 3];
      const wc = (1 - mx) * my * src[bl + 3], wd = mx * my * src[br + 3];
      const alpha = wa + wb + wc + wd;
      if (alpha <= 0) continue;
      out[j + 3] = alpha;
      for (let ch = 0; ch < 3; ch++) out[j + ch] = (wa * src[tl + ch] + wb * src[tr + ch] + wc * src[bl + ch] + wd * src[br + ch]) / alpha;
    }
  }
  return out;
}
