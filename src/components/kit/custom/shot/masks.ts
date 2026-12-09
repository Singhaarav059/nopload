// What a selection covers, as a bitmap: one byte a pixel, non-zero where chosen, over a box of the
// picture. Every way of choosing writes one: a box, a freehand outline, a polygon, a brush, a
// colour (the wand); Shift adds to what's chosen, Alt takes away. Lifting, deleting, copying,
// typing over and protecting all read it the same way.
import type { Pt, Rect } from "./doc";

export type Mask = { x: number; y: number; w: number; h: number; d: Uint8Array };
export type MaskOp = "set" | "add" | "sub";

// A shape drawn on a canvas the size of the picture, read back: pixels more than half covered.
function drawn(W: number, H: number, paint: (g: OffscreenCanvasRenderingContext2D) => void): Mask | null {
  const c = new OffscreenCanvas(Math.max(1, W), Math.max(1, H)), g = c.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#000"; g.strokeStyle = "#000";
  paint(g);
  const a = g.getImageData(0, 0, W, H).data, full = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (a[i * 4 + 3] > 127) full[i] = 1;
  return trim({ x: 0, y: 0, w: W, h: H, d: full });
}

export const rectMask = (r: Rect, W: number, H: number) => drawn(W, H, (g) => g.fillRect(Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)));

export const polyMask = (pts: Pt[], W: number, H: number) => drawn(W, H, (g) => {
  g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill();
});

// A brush stroke: round, `radius` wide either side of the path.
export const strokeMask = (pts: Pt[], radius: number, W: number, H: number) => drawn(W, H, (g) => {
  g.lineWidth = radius * 2; g.lineCap = "round"; g.lineJoin = "round";
  g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  if (pts.length === 1) { g.arc(pts[0][0], pts[0][1], radius, 0, Math.PI * 2); g.fill(); } else g.stroke();
});

// The colour under a point and what's like it (each channel within `tol`): the region touching it,
// or everywhere in the picture.
export function floodMask(px: Uint8ClampedArray, W: number, H: number, x: number, y: number, tol: number, contiguous: boolean): Mask | null {
  x = Math.max(0, Math.min(W - 1, Math.round(x))); y = Math.max(0, Math.min(H - 1, Math.round(y)));
  const s = (y * W + x) * 4, r0 = px[s], g0 = px[s + 1], b0 = px[s + 2];
  const like = (i: number) => Math.abs(px[i * 4] - r0) <= tol && Math.abs(px[i * 4 + 1] - g0) <= tol && Math.abs(px[i * 4 + 2] - b0) <= tol;
  const d = new Uint8Array(W * H);
  if (!contiguous) { for (let i = 0; i < W * H; i++) if (like(i)) d[i] = 1; return trim({ x: 0, y: 0, w: W, h: H, d }); }
  const stack = [y * W + x]; d[y * W + x] = 1;
  while (stack.length) {
    const i = stack.pop()!, cx = i % W, cy = (i - cx) / W;
    for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (!d[j] && like(j)) { d[j] = 1; stack.push(j); }
    }
  }
  return trim({ x: 0, y: 0, w: W, h: H, d });
}

// The smallest box holding every chosen pixel (none: no mask).
export function trim(m: Mask): Mask | null {
  let x0 = m.w, y0 = m.h, x1 = -1, y1 = -1;
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.d[y * m.w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, d = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) d.set(m.d.subarray((y + y0) * m.w + x0, (y + y0) * m.w + x0 + w), y * w);
  return { x: m.x + x0, y: m.y + y0, w, h, d };
}

export const has = (m: Mask, x: number, y: number) => {
  const i = Math.floor(x) - m.x, j = Math.floor(y) - m.y;
  return i >= 0 && j >= 0 && i < m.w && j < m.h && !!m.d[j * m.w + i];
};

// What's chosen after this step: the new shape alone, added, or taken away.
export function combine(a: Mask | null, b: Mask | null, op: MaskOp): Mask | null {
  if (op === "set" || !a) return op === "sub" ? null : b;
  if (!b) return a;
  const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), x1 = Math.max(a.x + a.w, b.x + b.w), y1 = Math.max(a.y + a.h, b.y + b.h);
  const w = x1 - x0, h = y1 - y0, d = new Uint8Array(w * h);
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) if (a.d[y * a.w + x]) d[(y + a.y - y0) * w + x + a.x - x0] = 1;
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (b.d[y * b.w + x]) d[(y + b.y - y0) * w + x + b.x - x0] = op === "add" ? 1 : 0;
  return trim({ x: x0, y: y0, w, h, d });
}

export const boxOf = (m: Mask): Rect => ({ x: m.x, y: m.y, w: m.w, h: m.h });

// The mask drawn for the screen: the chosen pixels tinted, the rest clear. Made once per mask.
const tints = new WeakMap<Mask, string>();
const making = new WeakSet<Mask>();
export function tintURL(m: Mask, rgb: [number, number, number], alpha: number, ready: () => void): string | null {
  const hit = tints.get(m);
  if (hit) return hit;
  if (making.has(m)) return null;
  making.add(m);
  const c = new OffscreenCanvas(m.w, m.h), g = c.getContext("2d")!, img = g.createImageData(m.w, m.h);
  for (let i = 0; i < m.w * m.h; i++) if (m.d[i]) { img.data[i * 4] = rgb[0]; img.data[i * 4 + 1] = rgb[1]; img.data[i * 4 + 2] = rgb[2]; img.data[i * 4 + 3] = alpha; }
  g.putImageData(img, 0, 0);
  void c.convertToBlob({ type: "image/png" }).then((b) => { tints.set(m, URL.createObjectURL(b)); ready(); });
  return null;
}
