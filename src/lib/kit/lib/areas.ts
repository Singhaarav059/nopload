// Parts of the picture chosen in the image editor: a box, a freehand outline, a colour
// (the magic wand), the subject (on-device AI), or several of them added together.
import { canvas, ctx, type Cv } from "./img";
import { outline, type Box, type Pts } from "./layers";

// `pts`: the outline as fractions of the box; `mask`: alpha over the box. Neither: the box.
export type Area = { box: Box; pts?: Pts; mask?: Cv };

// The area as alpha over its box (whole pixels).
export function maskOfArea(a: Area): Cv {
  const w = Math.max(1, Math.round(a.box.w)), h = Math.max(1, Math.round(a.box.h)), c = canvas(w, h), g = ctx(c);
  g.fillStyle = "#fff";
  if (a.mask) g.drawImage(a.mask, 0, 0, w, h);
  else if (a.pts && a.pts.length > 2) { outline(g, { x: 0, y: 0, w, h }, a.pts); g.fill(); }
  else g.fillRect(0, 0, w, h);
  return c;
}

// Two areas joined ("add"), or the second taken out of the first ("cut").
export function combine(a: Area, b: Area, op: "add" | "cut"): Area | null {
  const x0 = Math.floor(op === "add" ? Math.min(a.box.x, b.box.x) : a.box.x), y0 = Math.floor(op === "add" ? Math.min(a.box.y, b.box.y) : a.box.y);
  const x1 = Math.ceil(op === "add" ? Math.max(a.box.x + a.box.w, b.box.x + b.box.w) : a.box.x + a.box.w), y1 = Math.ceil(op === "add" ? Math.max(a.box.y + a.box.h, b.box.y + b.box.h) : a.box.y + a.box.h);
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), c = canvas(w, h), g = ctx(c);
  g.drawImage(maskOfArea(a), a.box.x - x0, a.box.y - y0, a.box.w, a.box.h);
  g.globalCompositeOperation = op === "add" ? "source-over" : "destination-out";
  g.drawImage(maskOfArea(b), b.box.x - x0, b.box.y - y0, b.box.w, b.box.h);
  return trim({ box: { x: x0, y: y0, w, h }, mask: c });
}

// The area shrunk to what's really chosen in its mask (null when nothing is).
export function trim(a: Area): Area | null {
  if (!a.mask) return a;
  const { width: w, height: h } = a.mask, d = ctx(a.mask).getImageData(0, 0, w, h).data;
  let l = w, r = -1, t = h, b = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 16) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; }
  if (r < 0) return null;
  const sx = a.box.w / w, sy = a.box.h / h;
  const nw = r - l + 1, nh = b - t + 1, c = canvas(nw, nh);
  ctx(c).drawImage(a.mask, -l, -t);
  return { box: { x: a.box.x + l * sx, y: a.box.y + t * sy, w: nw * sx, h: nh * sy }, mask: c };
}

// Whether the picture point (x, y) is inside the area.
export function inArea(a: Area, x: number, y: number): boolean {
  const { x: bx, y: by, w, h } = a.box;
  if (x < bx || y < by || x > bx + w || y > by + h) return false;
  if (a.mask) {
    const mx = Math.floor(((x - bx) / w) * a.mask.width), my = Math.floor(((y - by) / h) * a.mask.height);
    return ctx(a.mask).getImageData(Math.min(a.mask.width - 1, mx), Math.min(a.mask.height - 1, my), 1, 1).data[3] > 16;
  }
  if (!a.pts) return true;
  const u = (x - bx) / w, v = (y - by) / h, pts = a.pts;
  let on = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) on = !on;
  }
  return on;
}

// The magic wand: pixels like the one at (x, y), within `tol` (0–100), joined to it
// (`contiguous`) or anywhere. Soft by a pixel at the edge.
export function wand(src: Cv, x: number, y: number, tol: number, contiguous: boolean): Area | null {
  const W = src.width, H = src.height, sx = Math.floor(x), sy = Math.floor(y);
  if (sx < 0 || sy < 0 || sx >= W || sy >= H) return null;
  const d = ctx(src).getImageData(0, 0, W, H).data, s = (sy * W + sx) * 4;
  const r0 = d[s], g0 = d[s + 1], b0 = d[s + 2], a0 = d[s + 3], T = 4 + tol * 3.2, T2 = T * T;
  const near = (i: number) => { const dr = d[i] - r0, dg = d[i + 1] - g0, db = d[i + 2] - b0, da = d[i + 3] - a0; return dr * dr + dg * dg + db * db + da * da <= T2; };
  const on = new Uint8Array(W * H);
  if (contiguous) {
    const stack = [sy * W + sx];
    on[sy * W + sx] = 1;
    while (stack.length) {
      const p = stack.pop()!, px = p % W, py = (p - px) / W;
      const tryP = (q: number) => { if (!on[q] && near(q * 4)) { on[q] = 1; stack.push(q); } };
      if (px > 0) tryP(p - 1);
      if (px < W - 1) tryP(p + 1);
      if (py > 0) tryP(p - W);
      if (py < H - 1) tryP(p + W);
    }
  } else for (let i = 0; i < W * H; i++) if (near(i * 4)) on[i] = 1;
  let l = W, r = -1, t = H, b = -1;
  for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) if (on[yy * W + xx]) { if (xx < l) l = xx; if (xx > r) r = xx; if (yy < t) t = yy; if (yy > b) b = yy; }
  if (r < 0) return null;
  const w = r - l + 1, h = b - t + 1, c = canvas(w, h), g = ctx(c), img = g.createImageData(w, h);
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    const i = (yy + t) * W + xx + l;
    if (on[i]) { img.data[(yy * w + xx) * 4 + 3] = 255; continue; }
    // Half on the pixels touching it, so the edge isn't jagged.
    const n = (xx + l > 0 && on[i - 1]) || (xx + l < W - 1 && on[i + 1]) || (yy + t > 0 && on[i - W]) || (yy + t < H - 1 && on[i + W]);
    if (n) img.data[(yy * w + xx) * 4 + 3] = 128;
  }
  for (let i = 0; i < w * h; i++) img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255;
  g.putImageData(img, 0, 0);
  return { box: { x: l, y: t, w, h }, mask: c };
}

// A full-picture mask (the AI's subject) as an area round what it holds.
export function areaOfMask(mask: Cv, W: number, H: number): Area | null {
  return trim({ box: { x: 0, y: 0, w: W, h: H }, mask });
}

// The area grown (n > 0) or shrunk (n < 0) by n pixels, or its edge softened (feather).
export function refine(a: Area, grow: number, feather: number): Area {
  const m = maskOfArea(a), pad = Math.max(0, grow) + feather * 2 + 2;
  const w = m.width + 2 * pad, h = m.height + 2 * pad, c = canvas(w, h), g = ctx(c);
  if (grow > 0 || feather > 0) g.filter = `blur(${Math.max(0.01, Math.abs(grow) / 2 + feather)}px)`;
  g.drawImage(m, pad, pad);
  g.filter = "none";
  if (grow !== 0) {
    // A blur then a threshold moves the edge: out for a low threshold, in for a high one.
    const img = g.getImageData(0, 0, w, h), dd = img.data, thr = grow > 0 ? 40 : 215;
    for (let i = 3; i < dd.length; i += 4) dd[i] = dd[i] > thr ? 255 : feather > 0 ? dd[i] : 0;
    g.putImageData(img, 0, 0);
  }
  return trim({ box: { x: a.box.x - pad, y: a.box.y - pad, w, h }, mask: c }) ?? a;
}
