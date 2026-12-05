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
  }
  if (at !== f.size || (typeof crypto !== "undefined" && crypto.subtle && hex(await crypto.subtle.digest("SHA-256", out)) !== f.sha256))
    throw new Error(km("The AI model didn't download completely. Try again."));
  if (cache) {
    await cache.put(key, new Response(out)).catch(() => {});
    // Models this build no longer has go.
    const keep = new Set(Object.values(m.files).map((x) => x.sha256));
    for (const req of await cache.keys().catch(() => [] as readonly Request[])) if (!keep.has(req.url.split("/").pop() ?? "")) await cache.delete(req).catch(() => {});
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
