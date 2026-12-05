// Frames and sizes for the image editor: a screenshot put in a browser window or a phone,
// on a backdrop with a shadow, or the picture fitted to a social post's size.
import { canvas, ctx, type Cv } from "./img";
import { canvasSize, cropDoc, scaleDoc, shiftDoc, type Doc } from "./editdoc";

export type FrameKind = "browser" | "browser-dark" | "phone" | "window" | "shadow";
// [key, name, w, h]
export const SIZES: [string, string, number, number][] = [
  ["ig-post", "Instagram post (1080 × 1080)", 1080, 1080], ["ig-portrait", "Instagram portrait (1080 × 1350)", 1080, 1350],
  ["story", "Story or Reel (1080 × 1920)", 1080, 1920], ["fb-post", "Facebook post (1200 × 630)", 1200, 630],
  ["x-post", "X post (1600 × 900)", 1600, 900], ["linkedin", "LinkedIn post (1200 × 627)", 1200, 627],
  ["yt-thumb", "YouTube thumbnail (1280 × 720)", 1280, 720], ["pinterest", "Pinterest pin (1000 × 1500)", 1000, 1500],
  ["og", "Link preview (1200 × 630)", 1200, 630], ["a4", "A4 page at 150 dpi (1240 × 1754)", 1240, 1754],
];
// Backdrops: [key, CSS-like stops].
export const BACKDROPS: [string, string[]][] = [
  ["sunset", ["#f97316", "#db2777"]], ["ocean", ["#0ea5e9", "#6366f1"]], ["mint", ["#34d399", "#0ea5e9"]], ["grape", ["#a855f7", "#ec4899"]],
  ["slate", ["#334155", "#0f172a"]], ["paper", ["#f8fafc", "#e2e8f0"]], ["lemon", ["#fde047", "#f97316"]], ["none", []],
];

function backdrop(g: OffscreenCanvasRenderingContext2D, w: number, h: number, stops: string[]) {
  if (!stops.length) return;
  const gr = g.createLinearGradient(0, 0, w, h);
  stops.forEach((s, i) => gr.addColorStop(stops.length === 1 ? 0 : i / (stops.length - 1), s));
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
}

// The picture framed. `pad`: space round it (pixels); `stops`: the backdrop's colours.
export function frameDoc(d: Doc, kind: FrameKind, pad: number, stops: string[], radius: number): Doc {
  const W = d.base.width, H = d.base.height, u = Math.max(1, Math.max(W, H) / 1000);
  const bar = kind === "browser" || kind === "browser-dark" ? Math.round(38 * u) : kind === "window" ? Math.round(30 * u) : 0;
  const bez = kind === "phone" ? Math.round(Math.min(W, H) * 0.045 + 8 * u) : 0;
  const fw = W + 2 * bez, fh = H + bar + 2 * bez;
  const w = Math.round(fw + 2 * pad), h = Math.round(fh + 2 * pad);
  const c = canvas(w, h), g = ctx(c);
  backdrop(g, w, h, stops);
  const fx = pad, fy = pad, r = kind === "phone" ? Math.round(Math.min(fw, fh) * 0.09) : Math.round(radius * u);
  const rr = (x: number, y: number, ww: number, hh: number, rad: number) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, ww, hh, rad); else g.rect(x, y, ww, hh); };
  // The frame and its shadow.
  g.save();
  g.shadowColor = "rgb(0 0 0 / .35)"; g.shadowBlur = 40 * u; g.shadowOffsetY = 16 * u;
  rr(fx, fy, fw, fh, r);
  g.fillStyle = kind === "phone" ? "#0b0b0f" : kind === "browser-dark" ? "#1f2937" : kind === "shadow" ? "#ffffff" : "#e5e7eb";
  g.fill();
  g.restore();
  const px = fx + bez, py = fy + bez + bar;
  if (bar) {
    // Three dots, and an address bar on a browser.
    const cy = fy + bar / 2, dot = 6 * u;
    ["#ef4444", "#f59e0b", "#22c55e"].forEach((col, i) => { g.beginPath(); g.arc(fx + 18 * u + i * 20 * u, cy, dot, 0, Math.PI * 2); g.fillStyle = col; g.fill(); });
    if (kind !== "window") {
      const aw = Math.min(fw * 0.5, 520 * u), ax = fx + (fw - aw) / 2;
      rr(ax, cy - 11 * u, aw, 22 * u, 11 * u);
      g.fillStyle = kind === "browser-dark" ? "#374151" : "#ffffff"; g.fill();
    }
  }
  // The picture, cut to the frame's rounded corners.
  g.save();
  if (kind === "phone") rr(px, py, W, H, Math.max(0, r - bez));
  else { g.beginPath(); if (g.roundRect) g.roundRect(px, py, W, H, bar ? [0, 0, r, r] : r); else g.rect(px, py, W, H); }
  g.clip();
  g.drawImage(d.base, px, py);
  g.restore();
  if (kind === "phone") {
    // The camera notch.
    const nw = W * 0.28, nh = Math.max(10 * u, bez * 0.9);
    rr(px + (W - nw) / 2, py + 6 * u, nw, nh, nh / 2);
    g.fillStyle = "#0b0b0f"; g.fill();
  }
  return shiftDoc(d, c, px, py, (m) => { const o = canvas(w, h), og = ctx(o); og.fillStyle = "#fff"; og.fillRect(0, 0, w, h); og.clearRect(px, py, W, H); og.drawImage(m, px, py); return o; });
}

// The picture fitted to w × h: whole, on a colour or its own blur ("fit"), or filling it, cropped ("fill").
export function sizeDoc(d: Doc, w: number, h: number, mode: "fit" | "fill", bg: string): Doc {
  const W = d.base.width, H = d.base.height;
  if (mode === "fill") {
    const k = Math.max(w / W, h / H), s = scaleDoc(d, Math.round(W * k), Math.round(H * k));
    return cropDoc(s, { x: (s.base.width - w) / 2, y: (s.base.height - h) / 2, w, h });
  }
  const k = Math.min(w / W, h / H), s = scaleDoc(d, Math.max(1, Math.round(W * k)), Math.max(1, Math.round(H * k)));
  if (bg !== "blur") return canvasSize(s, w, h, 0.5, 0.5, bg);
  const out = canvasSize(s, w, h, 0.5, 0.5, "");
  const c = canvas(w, h), g = ctx(c), cover = Math.max(w / W, h / H);
  g.filter = `blur(${Math.round(Math.max(w, h) / 40)}px)`;
  g.drawImage(d.base, (w - W * cover) / 2, (h - H * cover) / 2, W * cover, H * cover);
  g.filter = "none";
  g.drawImage(out.base, 0, 0);
  return { ...out, base: c as Cv };
}
