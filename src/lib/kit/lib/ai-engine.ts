// On-device AI for the image tools: Real-ESRGAN General x4v3 (upscaling),
// BiRefNet lite and MODNet (background removal), on ONNX Runtime Web's CPU
// build. Licences and pinned sources: scripts/vendor.mjs (AI_MODELS).
//
// The models are fetched from this site's own /vendor (never another site)
// the first time a tool needs one, checked against their SHA-256, and kept in
// Cache Storage ("nopload-ai-models", keyed by hash, so a new deploy that
// doesn't change a model doesn't fetch it again; sw.js leaves that cache be).
//
// This file is the engine: plain pixels in, pixels out. ai.ts runs it in a
// worker of its own (ai-worker.ts) on a page, and tests run it in Node.

import type { InferenceSession, Tensor } from "onnxruntime-web";
import { VENDOR } from "../../vendor";
import { km } from "../msg";
import { headOf } from "./headsize";

export type AiModel = "esrgan" | "birefnet" | "modnet";
export type AiProgress = { phase: "download" | "run"; done: number; total: number };
type Manifest = { files: Record<string, { parts: string[]; size: number; sha256: string }> };

const CACHE = "nopload-ai-models";
const FILES: Record<AiModel, string[]> = { esrgan: ["esrgan.onnx", "esrgan.data"], birefnet: ["birefnet.onnx"], modnet: ["modnet.onnx"] };
export const AI_SIZES: Record<AiModel, string> = { esrgan: "5 MB", birefnet: "181 MB", modnet: "26 MB" };

export class MissingModel extends Error {}

// Tests point these at files on disk.
export const aiFiles = {
  models: () => new URL(`${VENDOR}models/`, location.origin).href,
  ort: (name: string) => new URL(`${VENDOR}paddle/${name}`, location.origin).href,
  manifest: async (): Promise<Manifest> => {
    const res = await fetch(`${aiFiles.models()}manifest.json`);
    return res.ok ? res.json() : { files: {} };
  },
  part: (name: string) => fetch(`${aiFiles.models()}${name}`),
  cache: async () => (typeof caches !== "undefined" ? caches.open(CACHE).catch(() => null) : null),
};

let manifestP: Promise<Manifest> | null = null;
const manifest = () => (manifestP ??= aiFiles.manifest().catch((e) => { manifestP = null; throw e; }));

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

// One model file's bytes: from the cache, else fetched part by part (the
// parts keep each file under hosts' size limits) and checked.
async function file(name: string, onBytes: (n: number) => void): Promise<Uint8Array> {
  const m = await manifest();
  const f = m.files[name];
  if (!f) throw new MissingModel(km("This copy of the site was built without the AI model ({name}).", { name }));
  const cache = await aiFiles.cache();
  const key = `${location.origin}/__ai-models/${f.sha256}`;
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) {
    const b = new Uint8Array(await hit.arrayBuffer());
    if (b.length === f.size) { onBytes(f.size); return b; }
  }
  const out = new Uint8Array(f.size);
  let at = 0;
  for (const part of f.parts) {
    // A part already fetched (before a reload, a lost connection or a stopped download) is not fetched again.
    const pk = `${key}/part/${part}`;
    const got = await cache?.match(pk).catch(() => undefined);
    if (got) {
      const b = new Uint8Array(await got.arrayBuffer());
      if (at + b.length <= f.size) { out.set(b, at); at += b.length; onBytes(at); continue; }
    }
    const from = at;
    const res = await aiFiles.part(part);
    if (!res.ok || !res.body) throw new Error(res.status ? km("Couldn't download the AI model ({status}). Check the connection and try again; once downloaded it works offline.", { status: res.status }) : km("Couldn't download the AI model (offline). Check the connection and try again; once downloaded it works offline."));
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      out.set(value, at);
      at += value.length;
      onBytes(at);
    }
    if (cache) await cache.put(pk, new Response(out.slice(from, at))).catch(() => {});
  }
  if (at !== f.size || (typeof crypto !== "undefined" && crypto.subtle && hex(await crypto.subtle.digest("SHA-256", out)) !== f.sha256))
    throw new Error(km("The AI model didn't download completely. Try again."));
  if (cache) {
    await cache.put(key, new Response(out)).catch(() => {});
    // Models this build no longer has go.
    const keep = new Set(Object.values(m.files).map((x) => x.sha256));
    for (const req of await cache.keys().catch(() => [] as readonly Request[])) {
      if (req.url.includes(`/${f.sha256}/part/`)) await cache.delete(req).catch(() => {});
      else if (!req.url.includes("/part/") && !keep.has(req.url.split("/").pop() ?? "")) await cache.delete(req).catch(() => {});
    }
  }
  return out;
}

type Ort = typeof import("onnxruntime-web");
let ortP: Promise<Ort> | null = null;
function ort() {
  return (ortP ??= (async () => {
    const o = (await import("onnxruntime-web/wasm")) as unknown as Ort;
    o.env.wasm.wasmPaths = { mjs: aiFiles.ort("ort-wasm-simd-threaded.mjs"), wasm: aiFiles.ort("ort-wasm-simd-threaded.wasm") };
    // Threads need cross-origin isolation, which a static host may not give.
    o.env.wasm.numThreads = typeof crossOriginIsolated !== "undefined" && crossOriginIsolated ? Math.min(4, (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 2) : 1;
    o.env.wasm.proxy = false;
    return o;
  })());
}

const sessions = new Map<AiModel, Promise<InferenceSession>>();
// Whether a model is already downloaded (for the "downloads N MB once" line).
export async function isCached(model: AiModel) {
  const m = await manifest().catch(() => null);
  const cache = await aiFiles.cache();
  if (!m || !cache) return false;
  for (const name of FILES[model]) {
    const f = m.files[name];
    if (!f || !(await cache.match(`${location.origin}/__ai-models/${f.sha256}`).catch(() => undefined))) return false;
  }
  return true;
}

export function session(model: AiModel, progress?: (p: AiProgress) => void): Promise<InferenceSession> {
  let s = sessions.get(model);
  if (!s) {
    s = (async () => {
      const m = await manifest();
      const total = FILES[model].reduce((n, f) => n + (m.files[f]?.size ?? 0), 0);
      const done: Record<string, number> = {};
      const bytes = await Promise.all(FILES[model].map((name) => file(name, (n) => { done[name] = n; progress?.({ phase: "download", done: Object.values(done).reduce((a, b) => a + b, 0), total }); })));
      const o = await ort();
      const opts: InferenceSession.SessionOptions = { executionProviders: ["wasm"], graphOptimizationLevel: "all" };
      // Qualcomm's export keeps its weights in a file beside the graph, under this name.
      if (model === "esrgan") opts.externalData = [{ path: "real_esrgan_general_x4v3.data", data: bytes[1] }];
      return o.InferenceSession.create(bytes[0], opts);
    })();
    s.catch(() => sessions.delete(model));
    sessions.set(model, s);
  }
  return s;
}

const stopIf = (signal?: AbortSignal) => { if (signal?.aborted) throw signal.reason ?? new Error("Stopped"); };

// × 4 with Real-ESRGAN. The model takes 128 × 128 tiles; each tile is run
// with 8 px of the picture around it and only its middle kept, so seams
// don't show. Smaller pictures are padded with their own edge pixels.
// See-through pictures keep their transparency, enlarged smoothly.
export const TILE = 128, PAD = 8;
export const tilesFor = (w: number, h: number) => Math.ceil(w / (TILE - 2 * PAD)) * Math.ceil(h / (TILE - 2 * PAD));

export async function upscale4(px: Uint8ClampedArray, w: number, h: number, progress?: (p: AiProgress) => void, signal?: AbortSignal): Promise<Uint8ClampedArray> {
  const s = await session("esrgan", progress);
  const o = await ort();
  const W = Math.max(w, TILE), H = Math.max(h, TILE), S = TILE - 2 * PAD, N = TILE * TILE, Q = 4 * TILE;
  const at = (x: number, y: number) => (Math.min(y, h - 1) * w + Math.min(x, w - 1)) * 4;
  const out = new Uint8ClampedArray(w * 4 * h * 4 * 4);
  const input = new Float32Array(3 * N);
  const total = tilesFor(w, h);
  let n = 0;
  for (let cy = 0; cy < h; cy += S)
    for (let cx = 0; cx < w; cx += S) {
      stopIf(signal);
      const tx = Math.min(Math.max(cx - PAD, 0), W - TILE), ty = Math.min(Math.max(cy - PAD, 0), H - TILE);
      for (let y = 0; y < TILE; y++)
        for (let x = 0; x < TILE; x++) {
          const i = at(tx + x, ty + y), j = y * TILE + x;
          input[j] = px[i] / 255; input[N + j] = px[i + 1] / 255; input[2 * N + j] = px[i + 2] / 255;
        }
      const r = await s.run({ [s.inputNames[0]]: new o.Tensor("float32", input, [1, 3, TILE, TILE]) });
      const t = r[s.outputNames[0]] as Tensor;
      const d = t.data as Float32Array, M = Q * Q;
      const x1 = Math.min(cx + S, w) * 4, y1 = Math.min(cy + S, h) * 4, OW = w * 4;
      for (let y = cy * 4; y < y1; y++)
        for (let x = cx * 4; x < x1; x++) {
          const k = (y - ty * 4) * Q + (x - tx * 4), i = (y * OW + x) * 4;
          out[i] = d[k] * 255 + 0.5; out[i + 1] = d[M + k] * 255 + 0.5; out[i + 2] = d[2 * M + k] * 255 + 0.5; out[i + 3] = 255;
        }
      progress?.({ phase: "run", done: ++n, total });
    }
  // Transparency: the alpha channel, enlarged bilinearly.
  let clear = false;
  for (let i = 3; i < px.length; i += 4) if (px[i] < 255) { clear = true; break; }
  if (clear) {
    const OW = w * 4, OH = h * 4;
    for (let y = 0; y < OH; y++) {
      const sy = Math.min(h - 1, Math.max(0, (y + 0.5) / 4 - 0.5)), y0 = Math.floor(sy), y1 = Math.min(h - 1, y0 + 1), fy = sy - y0;
      for (let x = 0; x < OW; x++) {
        const sx = Math.min(w - 1, Math.max(0, (x + 0.5) / 4 - 0.5)), x0 = Math.floor(sx), x1 = Math.min(w - 1, x0 + 1), fx = sx - x0;
        const a = px[(y0 * w + x0) * 4 + 3] * (1 - fx) + px[(y0 * w + x1) * 4 + 3] * fx, b = px[(y1 * w + x0) * 4 + 3] * (1 - fx) + px[(y1 * w + x1) * 4 + 3] * fx;
        out[(y * OW + x) * 4 + 3] = a * (1 - fy) + b * fy + 0.5;
      }
    }
  }
  return out;
}

// How big a picture each matting model wants: BiRefNet a square of `side`
// (a multiple of 64), MODNet its shorter side at 512 and both multiples of 32.
export function matteSize(model: "birefnet" | "modnet", w: number, h: number, side = 1024): [number, number] {
  if (model === "birefnet") { const s = Math.max(64, Math.round(side / 64) * 64); return [s, s]; }
  const k = 512 / Math.min(w, h), r = (v: number) => Math.max(32, Math.round((v * k) / 32) * 32);
  return [r(w), r(h)];
}

// The subject's mask (0–255, one byte a pixel) for a picture already at matteSize.
export async function matte(model: "birefnet" | "modnet", px: Uint8ClampedArray, w: number, h: number, progress?: (p: AiProgress) => void, signal?: AbortSignal): Promise<Uint8Array> {
  const s = await session(model, progress);
  stopIf(signal);
  const o = await ort();
  progress?.({ phase: "run", done: 0, total: 1 });
  const N = w * h, input = new Float32Array(3 * N);
  const [mean, std] = model === "birefnet" ? [[0.485, 0.456, 0.406], [0.229, 0.224, 0.225]] : [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5]];
  for (let j = 0; j < N; j++) for (let c = 0; c < 3; c++) input[c * N + j] = (px[j * 4 + c] / 255 - mean[c]) / std[c];
  const r = await s.run({ [s.inputNames[0]]: new o.Tensor("float32", input, [1, 3, h, w]) });
  const d = (r[s.outputNames[0]] as Tensor).data as Float32Array;
  const out = new Uint8Array(N);
  // BiRefNet gives logits; MODNet gives the matte itself.
  for (let j = 0; j < N; j++) out[j] = Math.round(255 * (model === "birefnet" ? 1 / (1 + Math.exp(-d[j])) : Math.min(1, Math.max(0, d[j]))));
  progress?.({ phase: "run", done: 1, total: 1 });
  return out;
}

// ---------- brushes, heads and edge clean-up (pure pixels, no model) ----------

export type Brush = { mode: "keep" | "erase"; r: number; pts: [number, number][] };
export type Rect = { x: number; y: number; w: number; h: number };

// 1 inside the brush, falling to 0 over its outer 40%.
const cover = (d: number, r: number) => (d >= r ? 0 : d <= r * 0.6 ? 1 : (r - d) / (r * 0.4));
// Distance from (px, py) to the segment a-b.
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Paints a brush stroke (its segments from point `from - 1` on) into two coverage layers:
// `keep` (bring the subject back) and `erase` (take it away); the newer stroke wins where
// they meet. `scale` maps the stroke's picture pixels onto the layers. Returns the area touched.
export function stampBrush(keep: Uint8Array, erase: Uint8Array, w: number, h: number, b: Brush, scale = 1, from = 0): Rect | null {
  const r = Math.max(0.5, b.r * scale);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  const n = b.pts.length;
  for (let i = Math.max(0, from - 1); i < n; i++) {
    const j1 = Math.min(n - 1, i + 1);
    const ax = b.pts[i][0] * scale, ay = b.pts[i][1] * scale, bx = b.pts[j1][0] * scale, by = b.pts[j1][1] * scale;
    const xa = Math.max(0, Math.floor(Math.min(ax, bx) - r)), xb = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + r));
    const ya = Math.max(0, Math.floor(Math.min(ay, by) - r)), yb = Math.min(h - 1, Math.ceil(Math.max(ay, by) + r));
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      const c = cover(segDist(x + 0.5, y + 0.5, ax, ay, bx, by), r);
      if (!c) continue;
      const j = y * w + x, v = Math.round(255 * c);
      if (b.mode === "keep") { keep[j] = Math.max(keep[j], v); erase[j] = Math.round((erase[j] * (255 - v)) / 255); }
      else { erase[j] = Math.max(erase[j], v); keep[j] = Math.round((keep[j] * (255 - v)) / 255); }
    }
    x0 = Math.min(x0, xa); y0 = Math.min(y0, ya); x1 = Math.max(x1, xb); y1 = Math.max(y1, yb);
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// The subject's mask after the brush: erased areas fade out, kept ones fade in.
// With `area` (and the layers' width `w`) only that part is worked out.
export function mixAlpha(base: Uint8Array, keep: Uint8Array, erase: Uint8Array, out: Uint8Array = new Uint8Array(base.length), area?: Rect, w = 0): Uint8Array {
  const one = (j: number) => { const a = (base[j] * (255 - erase[j])) / 255; out[j] = Math.round(a + ((255 - a) * keep[j]) / 255); };
  if (area && w) for (let y = area.y; y < area.y + area.h; y++) for (let x = area.x; x < area.x + area.w; x++) one(y * w + x);
  else for (let j = 0; j < base.length; j++) one(j);
  return out;
}

// The tool's edge options: crisp or extra soft edges, and growing or shrinking the cut-out by `n` px.
export function edgeMask(a0: Uint8Array, w: number, h: number, edge: string, n: number): Uint8Array {
  let a = new Uint8Array(a0);
  const pass = (src: Uint8Array, r: number, rows: boolean, f: (row: number[]) => number) => {
    const out = new Uint8Array(src.length), win: number[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      win.length = 0;
      for (let k = -r; k <= r; k++) win.push(rows ? src[y * w + Math.min(w - 1, Math.max(0, x + k))] : src[Math.min(h - 1, Math.max(0, y + k)) * w + x]);
      out[y * w + x] = f(win);
    }
    return out;
  };
  if (edge === "crisp") for (let j = 0; j < a.length; j++) { const t = Math.min(1, Math.max(0, (a[j] - 96) / 64)); a[j] = Math.round(255 * t * t * (3 - 2 * t)); }
  if (n) { const f = (v: number[]) => (n > 0 ? Math.max(...v) : Math.min(...v)), r = Math.abs(n); a = pass(pass(a, r, true, f), r, false, f); }
  if (edge === "soft") { const mean = (v: number[]) => Math.round(v.reduce((x, y) => x + y, 0) / v.length); a = pass(pass(a, 2, true, mean), 2, false, mean); }
  return a;
}

// The smallest box round the marked pixels, widened by `margin`; null when nothing is marked.
export function maskWindow(mask: Uint8Array, w: number, h: number, margin: number): Rect | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const a = Math.max(0, x0 - margin), b = Math.max(0, y0 - margin), c = Math.min(w, x1 + 1 + margin), d = Math.min(h, y1 + 1 + margin);
  return { x: a, y: b, w: c - a, h: d - b };
}

// Marked pixels spread outwards by `n` px (so an object's soft edge goes with it).
export function dilate(mask: Uint8Array, w: number, h: number, n: number): Uint8Array {
  if (n <= 0) return new Uint8Array(mask);
  const pass = (src: Uint8Array, rows: boolean) => {
    const out = new Uint8Array(src.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = 0;
      for (let k = -n; k <= n && !v; k++) { const xx = rows ? x + k : x, yy = rows ? y : y + k; if (xx >= 0 && xx < w && yy >= 0 && yy < h && src[yy * w + xx]) v = 255; }
      out[y * w + x] = v;
    }
    return out;
  };
  return pass(pass(mask, true), false);
}

// A head for each person in a subject mask (the on-device people model), as boxes in the
// mask's pixels: crown to chin (headsize.ts), as wide as the person is there, with room round it.
export function headBoxes(mask: Uint8Array, w: number, h: number): Rect[] {
  const seen = new Uint8Array(w * h), out: Rect[] = [], stack: number[] = [];
  const min = Math.max(40, w * h * 0.004);
  for (let s = 0; s < mask.length; s++) {
    if (seen[s] || mask[s] <= 127) continue;
    const px: number[] = [];
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const j = stack.pop()!, x = j % w, y = (j - x) / w;
      px.push(j);
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const n of [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, y > 0 ? j - w : -1, y < h - 1 ? j + w : -1]) if (n >= 0 && !seen[n] && mask[n] > 127) { seen[n] = 1; stack.push(n); }
    }
    if (px.length < min) continue;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, own = new Uint8Array(bw * bh);
    for (const j of px) { const x = j % w; own[((j - x) / w - y0) * bw + (x - x0)] = 255; }
    // The head ends where the outline first narrows to a neck; with no neck to see (a head-and-
    // shoulders crop, a high collar) headsize.ts's proportions decide.
    const rows = new Float32Array(bh);
    for (let y = 0; y < bh; y++) { let c = 0; for (let x = 0; x < bw; x++) if (own[y * bw + x]) c++; rows[y] = c; }
    let ta = 0, tb = -1, widest = 0;
    for (let y = 0; y < Math.min(bh, Math.ceil(bh * 0.5)); y++) {
      widest = Math.max(widest, rows[y]);
      if (widest >= 4 && y > 2 && rows[y] <= widest * 0.7) { tb = y; break; }
    }
    if (tb < 0) {
      const head = headOf(own, bw, bh);
      if (!head) continue;
      ta = Math.floor(head.top * bh); tb = Math.min(bh - 1, Math.ceil(head.chin * bh));
    } else tb = Math.min(bh - 1, tb + Math.round(tb * 0.12));
    let hx0 = bw, hx1 = -1;
    for (let y = ta; y <= tb; y++) for (let x = 0; x < bw; x++) if (own[y * bw + x]) { if (x < hx0) hx0 = x; if (x > hx1) hx1 = x; }
    if (hx1 < 0) continue;
    const hh = tb - ta + 1, padX = Math.round((hx1 - hx0 + 1) * 0.12), padY = Math.round(hh * 0.12);
    const bx = Math.max(0, x0 + hx0 - padX), by = Math.max(0, y0 + ta - padY), bx1 = Math.min(w, x0 + hx1 + 1 + padX), by1 = Math.min(h, y0 + tb + 1 + padY);
    // A head is about as wide as it is tall; a long thin strip is a line of text or a horizon, not a person.
    const ratio = (bx1 - bx) / Math.max(1, by1 - by);
    if (ratio > 1.8 || ratio < 0.4) continue;
    out.push({ x: bx, y: by, w: bx1 - bx, h: by1 - by });
  }
  return out;
}
