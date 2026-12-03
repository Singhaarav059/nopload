// Resizing with a chosen filter. Canvas only offers "smooth" (and how smooth is up to
// the browser), so Lanczos and bicubic are done here as two passes (across, then
// down) over premultiplied pixels, so see-through edges don't go dark.
import { canvas, ctx, draw, resample as smooth, type Cv } from "./img";

export type Method = "smooth" | "lanczos" | "bicubic" | "bilinear" | "nearest";
export const METHODS: [Method, string][] = [
  ["smooth", "Smooth (browser, good for most photos)"],
  ["lanczos", "Lanczos (sharpest when shrinking)"],
  ["bicubic", "Bicubic (soft, no halos)"],
  ["bilinear", "Bilinear (fastest)"],
  ["nearest", "Nearest pixel (pixel art, no blur)"],
];

type Src = CanvasImageSource & { width: number; height: number };

const sinc = (x: number) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
const KERNELS: Record<"lanczos" | "bicubic", { support: number; f: (x: number) => number }> = {
  lanczos: { support: 3, f: (x) => (Math.abs(x) < 3 ? sinc(x) * sinc(x / 3) : 0) },
  // Catmull-Rom (a = -0.5): sharp but without Lanczos' ringing.
  bicubic: { support: 2, f: (x) => { x = Math.abs(x); return x < 1 ? 1.5 * x ** 3 - 2.5 * x ** 2 + 1 : x < 2 ? -0.5 * x ** 3 + 2.5 * x ** 2 - 4 * x + 2 : 0; } },
};

// For each output position: the first input index and the normalised weights.
function weights(inN: number, outN: number, k: { support: number; f: (x: number) => number }) {
  const scale = outN / inN, stretch = Math.max(1, 1 / scale), sup = k.support * stretch;
  const start = new Int32Array(outN), count = new Int32Array(outN), list: Float32Array[] = [];
  for (let o = 0; o < outN; o++) {
    const c = (o + 0.5) / scale - 0.5, a = Math.max(0, Math.ceil(c - sup)), b = Math.min(inN - 1, Math.floor(c + sup));
    const w = new Float32Array(b - a + 1);
    let sum = 0;
    for (let i = a; i <= b; i++) { const v = k.f((i - c) / stretch); w[i - a] = v; sum += v; }
    if (sum) for (let i = 0; i < w.length; i++) w[i] /= sum;
    start[o] = a; count[o] = w.length; list.push(w);
  }
  return { start, count, list };
}

function filtered(src: Src, W: number, H: number, kind: "lanczos" | "bicubic"): Cv {
  const c0 = draw(src), sw = c0.width, sh = c0.height, d = ctx(c0).getImageData(0, 0, sw, sh).data;
  // Premultiply into floats.
  const p = new Float32Array(sw * sh * 4);
  for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255; p[i] = d[i] * a; p[i + 1] = d[i + 1] * a; p[i + 2] = d[i + 2] * a; p[i + 3] = d[i + 3]; }
  const k = KERNELS[kind], wx = weights(sw, W, k), wy = weights(sh, H, k);
  // Across: sh rows of W.
  const t = new Float32Array(W * sh * 4);
  for (let y = 0; y < sh; y++) for (let x = 0; x < W; x++) {
    const s = wx.start[x], w = wx.list[x], n = wx.count[x];
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < n; j++) { const q = (y * sw + s + j) * 4, v = w[j]; r += p[q] * v; g += p[q + 1] * v; b += p[q + 2] * v; a += p[q + 3] * v; }
    const o = (y * W + x) * 4; t[o] = r; t[o + 1] = g; t[o + 2] = b; t[o + 3] = a;
  }
  // Down: H rows of W.
  const out = new ImageData(W, H), od = out.data;
  for (let y = 0; y < H; y++) {
    const s = wy.start[y], w = wy.list[y], n = wy.count[y];
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let j = 0; j < n; j++) { const q = ((s + j) * W + x) * 4, v = w[j]; r += t[q] * v; g += t[q + 1] * v; b += t[q + 2] * v; a += t[q + 3] * v; }
      const o = (y * W + x) * 4, al = Math.min(255, Math.max(0, a)), m = al > 0 ? 255 / al : 0;
      od[o] = r * m; od[o + 1] = g * m; od[o + 2] = b * m; od[o + 3] = al;
    }
  }
  const c = canvas(W, H);
  ctx(c).putImageData(out, 0, 0);
  return c;
}

export function resizeWith(src: Src, w: number, h: number, method: Method = "smooth"): Cv {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  if (method === "lanczos" || method === "bicubic") return filtered(src, w, h, method);
  if (method === "nearest" || method === "bilinear") {
    const c = canvas(w, h), g = ctx(c);
    g.imageSmoothingEnabled = method === "bilinear";
    if (method === "bilinear") g.imageSmoothingQuality = "low";
    g.drawImage(src, 0, 0, w, h);
    return c;
  }
  return smooth(src, w, h);
}
