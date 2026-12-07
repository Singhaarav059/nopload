// The image editor's filled places (a removed object, the old place of moved or retyped
// text): each one is inpainted (inpaint.ts) in a worker, once per picture and shape, and
// kept. Until it's ready the place shows a quick fill from its edges (layers.ts), and the
// editor draws again when it lands (onFill). Saving waits for every fill (settle).
import { canvas, ctx, type Cv } from "./img";
import { inpaint, type InpaintMethod } from "./inpaint";

type Pts = [number, number][];
// A place in the picture's pixels: a box, cut to a freehand outline (`pts`, fractions of the
// box) or to a mask (`mask`, alpha, drawn over the box).
export type HoleShape = { x: number; y: number; w: number; h: number; pts?: Pts; mask?: Cv; method?: InpaintMethod };
export type Filled = { x: number; y: number; c: Cv };

const ids = new WeakMap<object, number>();
let nextId = 0;
const idOf = (o: object) => { let v = ids.get(o); if (!v) ids.set(o, (v = ++nextId)); return v; };
export const holeKey = (b: HoleShape) =>
  `${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.w)},${Math.round(b.h)}|${b.pts ? b.pts.map((p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join(";") : ""}|${b.mask ? idOf(b.mask) : ""}|${b.method ?? ""}`;

const cache = new WeakMap<Cv, Map<string, Filled | Promise<Filled>>>();
const listeners = new Set<() => void>();
export function onFill(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }

// The shape drawn in white on a canvas of the region (rx, ry, rw, rh), at `k` times.
export function shapeCanvas(b: HoleShape, rx: number, ry: number, rw: number, rh: number, k = 1): Cv {
  const c = canvas(Math.max(1, Math.round(rw * k)), Math.max(1, Math.round(rh * k))), g = ctx(c);
  g.scale(k, k); g.translate(-rx, -ry);
  g.fillStyle = "#fff";
  if (b.mask) g.drawImage(b.mask, b.x, b.y, b.w, b.h);
  else if (b.pts && b.pts.length > 2) {
    g.beginPath();
    b.pts.forEach(([px, py], i) => (i ? g.lineTo(b.x + px * b.w, b.y + py * b.h) : g.moveTo(b.x + px * b.w, b.y + py * b.h)));
    g.closePath(); g.fill();
  } else g.fillRect(b.x, b.y, b.w, b.h);
  return c;
}

// One byte a pixel, 1 inside the shape (grown by `grow` pixels, so soft edges go too).
function maskOf(c: Cv, grow: number): Uint8Array {
  const { width: w, height: h } = c, a = ctx(c).getImageData(0, 0, w, h).data;
  let m = new Uint8Array(w * h);
  for (let i = 0; i < m.length; i++) m[i] = a[i * 4 + 3] > 24 ? 1 : 0;
  for (let n = 0; n < grow; n++) {
    const o = new Uint8Array(m);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (m[i]) continue;
      if ((x && m[i - 1]) || (x < w - 1 && m[i + 1]) || (y && m[i - w]) || (y < h - 1 && m[i + w])) o[i] = 1;
    }
    m = o;
  }
  return m;
}

// ---------- the worker ----------

type Pending = { resolve: (v: Uint8ClampedArray) => void; reject: (e: unknown) => void };
let worker: Worker | null = null;
const jobs = new Map<number, Pending>();
let jobId = 0;
export function inWorker(px: Uint8ClampedArray, w: number, h: number, mask: Uint8Array, method: InpaintMethod): Promise<Uint8ClampedArray> {
  if (typeof window === "undefined" || typeof Worker === "undefined") return Promise.resolve(inpaint(px, w, h, mask, method));
  if (!worker) {
    const wk = new Worker(new URL("../../worker.ts", import.meta.url), { type: "module" });
    wk.onmessage = ({ data }: MessageEvent<{ id: number; out?: Uint8ClampedArray; error?: string }>) => {
      const j = jobs.get(data.id);
      jobs.delete(data.id);
      if (data.out) j?.resolve(data.out); else j?.reject(new Error(data.error ?? "Filling failed."));
    };
    wk.onerror = () => { for (const j of jobs.values()) j.reject(new Error("The fill worker stopped.")); jobs.clear(); worker = null; wk.terminate(); };
    worker = wk;
  }
  const id = ++jobId;
  return new Promise((resolve, reject) => {
    jobs.set(id, { resolve, reject });
    worker!.postMessage({ job: "fill", id, px, w, h, mask, method }, [px.buffer, mask.buffer]);
  });
}

// Most pixels a fill works on; a bigger place is filled smaller and enlarged.
const MAX_PX = 1_600_000;

async function run(base: Cv, b: HoleShape): Promise<Filled> {
  const W = base.width, H = base.height;
  const m = Math.round(Math.min(200, Math.max(20, Math.max(b.w, b.h) * 0.8)));
  const rx = Math.max(0, Math.floor(b.x) - m), ry = Math.max(0, Math.floor(b.y) - m);
  const rw = Math.min(W, Math.ceil(b.x + b.w) + m) - rx, rh = Math.min(H, Math.ceil(b.y + b.h) + m) - ry;
  if (rw < 1 || rh < 1) return { x: 0, y: 0, c: canvas(1, 1) };
  const k = Math.min(1, Math.sqrt(MAX_PX / (rw * rh)));
  const sw = Math.max(1, Math.round(rw * k)), sh = Math.max(1, Math.round(rh * k));
  const region = canvas(sw, sh), rg = ctx(region);
  rg.imageSmoothingQuality = "high";
  rg.drawImage(base, rx, ry, rw, rh, 0, 0, sw, sh);
  const px = rg.getImageData(0, 0, sw, sh).data;
  const shape = shapeCanvas(b, rx, ry, rw, rh, k);
  const mask = maskOf(shape, k < 1 ? 1 : 2);
  const out = await inWorker(new Uint8ClampedArray(px), sw, sh, mask, b.method ?? "auto");
  // Only the filled place is kept (see-through elsewhere), so layers under it still show.
  const done = canvas(sw, sh), dg = ctx(done), img = dg.createImageData(sw, sh);
  img.data.set(out);
  dg.putImageData(img, 0, 0);
  const shape2 = maskOf(shapeCanvas(b, rx, ry, rw, rh, k), k < 1 ? 1 : 2);
  const ad = dg.getImageData(0, 0, sw, sh);
  for (let i = 0; i < shape2.length; i++) if (!shape2[i]) ad.data[i * 4 + 3] = 0;
  dg.putImageData(ad, 0, 0);
  if (k === 1) return { x: rx, y: ry, c: done };
  const big = canvas(rw, rh), bg = ctx(big);
  bg.imageSmoothingQuality = "high"; bg.drawImage(done, 0, 0, rw, rh);
  return { x: rx, y: ry, c: big };
}

// The fill for `b` in `base` if it's ready; otherwise it's started and null comes back.
export function filled(base: Cv, b: HoleShape): Filled | null {
  let m = cache.get(base);
  if (!m) cache.set(base, (m = new Map()));
  const key = holeKey(b), v = m.get(key);
  if (v && !(v instanceof Promise)) return v;
  if (!v) {
    const map = m;
    const p = run(base, b).then((d) => { map.set(key, d); for (const f of listeners) f(); return d; });
    p.catch(() => map.delete(key));
    map.set(key, p);
  }
  return null;
}

// Every fill in `holes` done (for saving at full quality).
export async function settle(base: Cv, holes: HoleShape[]): Promise<void> {
  await Promise.all(holes.map((h) => {
    filled(base, h);
    const v = cache.get(base)?.get(holeKey(h));
    return v instanceof Promise ? v.catch(() => null) : null;
  }));
}

// Whether any fill is still being worked out (for a "filling…" note).
export const fillsPending = () => jobs.size;
