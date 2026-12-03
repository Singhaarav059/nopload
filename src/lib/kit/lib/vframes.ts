// Frames out of a video, exactly: mediabunny reads the file and the browser's
// own decoder (WebCodecs) turns each packet into a picture, so "every 5th
// frame" means every 5th frame, and keyframes are the file's real keyframes.
// Where the browser can't decode the video that way, a <video> element is
// seeked instead (times are then as close as the browser seeks).

import { videoEl, seek } from "./audio";

export type Probe = { duration: number; fps: number; width: number; height: number; exact: boolean };
export type Pick =
  | { kind: "seconds"; every: number }
  | { kind: "frames"; every: number }
  | { kind: "count"; n: number }
  | { kind: "keyframes" }
  | { kind: "scenes"; sensitivity: number } // 1 (only big cuts) .. 10 (small changes too)
  | { kind: "list"; times: number[] };
export type Filters = { skipBlurry?: number; skipSame?: number }; // 0 = off; 1..10 how strict
export type Frame = { canvas: OffscreenCanvas | HTMLCanvasElement; time: number; index: number };

type MB = typeof import("mediabunny");
const lib = () => import("mediabunny") as Promise<MB>;

async function open(file: Blob) {
  const m = await lib();
  const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  return { m, input, track };
}

export async function probe(file: Blob): Promise<Probe> {
  try {
    const { input, track } = await open(file);
    if (track && (await track.canDecode())) {
      const [duration, stats, width, height] = await Promise.all([track.computeDuration(), track.computePacketStats(120), track.getDisplayWidth(), track.getDisplayHeight()]);
      input.dispose();
      return { duration, fps: stats.averagePacketRate || 30, width, height, exact: true };
    }
    input.dispose();
  } catch { /* fall back to the element */ }
  const { v, url } = await videoEl(file);
  URL.revokeObjectURL(url);
  return { duration: v.duration, fps: 30, width: v.videoWidth, height: v.videoHeight, exact: false };
}

// The times "every N seconds", "N in all" and a list stand for, inside [from, to].
export function timesFor(pick: Pick, from: number, to: number): number[] | null {
  const span = Math.max(0, to - from);
  if (pick.kind === "seconds") { const n = Math.floor(span / Math.max(0.001, pick.every)) + 1; return Array.from({ length: n }, (_, i) => from + i * pick.every).filter((t) => t <= to); }
  if (pick.kind === "count") return Array.from({ length: Math.max(1, pick.n) }, (_, i) => from + ((i + 0.5) * span) / Math.max(1, pick.n));
  if (pick.kind === "list") return pick.times.filter((t) => t >= from && t <= to).sort((a, b) => a - b);
  return null;
}

// How many frames a choice will give, before any filtering (for the warning before a big run).
export function estimate(pick: Pick, from: number, to: number, fps: number): number {
  const t = timesFor(pick, from, to);
  if (t) return t.length;
  const all = Math.max(1, Math.round((to - from) * fps));
  if (pick.kind === "frames") return Math.ceil(all / Math.max(1, pick.every));
  if (pick.kind === "keyframes") return Math.max(1, Math.round((to - from) / 2)); // typical: one every 1–4 s
  return Math.max(1, Math.round((to - from) / 4)); // scenes: a guess
}

// A tiny grey thumbnail (64 × 36) used to compare frames.
function signature(c: OffscreenCanvas | HTMLCanvasElement) {
  const s = new OffscreenCanvas(64, 36), g = s.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(c, 0, 0, 64, 36);
  const d = g.getImageData(0, 0, 64, 36).data, out = new Float32Array(64 * 36);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) out[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return out;
}
const differ = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
// Sharpness: how much the picture changes from pixel to pixel (variance of the Laplacian) at 320 px wide.
function sharpness(c: OffscreenCanvas | HTMLCanvasElement) {
  const w = 320, h = Math.max(8, Math.round((320 * c.height) / c.width)), s = new OffscreenCanvas(w, h), g = s.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(c, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, y = new Float32Array(w * h);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) y[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  let sum = 0, sq = 0, n = 0;
  for (let r = 1; r < h - 1; r++) for (let x = 1; x < w - 1; x++) { const i = r * w + x, l = 4 * y[i] - y[i - 1] - y[i + 1] - y[i - w] - y[i + w]; sum += l; sq += l * l; n++; }
  return n ? sq / n - (sum / n) ** 2 : 0;
}
export const BLUR_LEVELS = [0, 8, 15, 25, 40, 60, 85, 115, 150, 200, 260]; // sharpness below which a frame counts as blurry
export const SAME_LEVELS = [0, 0.6, 1, 1.5, 2, 3, 4, 5.5, 7, 9, 12]; // mean grey difference below which two frames are "the same"
const SCENE_LEVELS = [0, 40, 32, 26, 21, 17, 14, 11, 9, 7, 5]; // difference above which a new scene starts

export type Run = { frames: AsyncGenerator<Frame>; skipped: { blurry: number; same: number } };

// The frames a choice stands for, filtered, at w × h. Stops early when `signal` aborts.
export function extract(file: Blob, p: Probe, pick: Pick, from: number, to: number, w: number, h: number, f: Filters, signal: AbortSignal, onTime?: (t: number) => void): Run {
  const skipped = { blurry: 0, same: 0 };
  async function* raw(): AsyncGenerator<{ canvas: OffscreenCanvas | HTMLCanvasElement; time: number }> {
    const times = timesFor(pick, from, to);
    if (p.exact) {
      const { m, input, track } = await open(file);
      try {
        const sink = new m.CanvasSink(track!, { width: w, height: h, fit: "fill", poolSize: 2 });
        if (times) { for await (const c of sink.canvasesAtTimestamps(times)) { if (signal.aborted) return; if (c) yield { canvas: c.canvas, time: c.timestamp }; } return; }
        if (pick.kind === "keyframes") {
          const ps = new m.EncodedPacketSink(track!), keys: number[] = [];
          for await (const pk of ps.packets(undefined, undefined, { metadataOnly: true })) { if (signal.aborted) return; if (pk.type === "key" && pk.timestamp >= from - 1e-3 && pk.timestamp <= to) keys.push(pk.timestamp); if (pk.timestamp > to) break; }
          for await (const c of sink.canvasesAtTimestamps(keys)) { if (signal.aborted) return; if (c) yield { canvas: c.canvas, time: c.timestamp }; }
          return;
        }
        for await (const c of sink.canvases(from, to)) { if (signal.aborted) return; yield { canvas: c.canvas, time: c.timestamp }; }
      } finally { input.dispose(); }
      return;
    }
    // The element: every frame and scenes are sampled at the probe's frame rate.
    const { v, url } = await videoEl(file);
    try {
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const g = c.getContext("2d", { willReadFrequently: true })!;
      const list = times ?? Array.from({ length: Math.max(1, Math.floor((to - from) * p.fps)) }, (_, i) => from + i / p.fps);
      for (const t of list) { if (signal.aborted) return; await seek(v, t); g.drawImage(v, 0, 0, w, h); yield { canvas: c, time: t }; }
    } finally { URL.revokeObjectURL(url); }
  }
  async function* filtered(): AsyncGenerator<Frame> {
    let prev: Float32Array | null = null, kept: Float32Array | null = null, n = 0, i = -1;
    const every = pick.kind === "frames" ? Math.max(1, pick.every) : 1;
    for await (const fr of raw()) {
      i++;
      onTime?.(fr.time);
      if (i % every) continue;
      const needSig = pick.kind === "scenes" || !!f.skipSame;
      const sig = needSig ? signature(fr.canvas) : null;
      if (pick.kind === "scenes") {
        const cut = !prev || differ(sig!, prev) > SCENE_LEVELS[Math.max(1, Math.min(10, pick.sensitivity))];
        prev = sig;
        if (!cut) continue;
      }
      if (f.skipBlurry && sharpness(fr.canvas) < BLUR_LEVELS[f.skipBlurry]) { skipped.blurry++; continue; }
      if (f.skipSame && kept && differ(sig!, kept) < SAME_LEVELS[f.skipSame]) { skipped.same++; continue; }
      if (sig) kept = sig;
      yield { canvas: fr.canvas, time: fr.time, index: n++ };
    }
  }
  return { frames: filtered(), skipped };
}
