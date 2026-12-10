// Text objects: laid out and drawn exactly the same way when matching a line's look (retype.ts),
// on screen and when saving. A text is drawn into a tile (cached by its look and words) at its
// true sub-pixel origin, so moving it is one drawImage and nothing is resampled.
//
// `dpr`: the pixel ratio of the screen the text was captured on. A 2× screenshot's 52 px text
// was set as 26 px type and enlarged: fonts that change their shapes with size (the system
// font's optical sizes, hinting) look like 26 px letters, not 52 px ones. So the letters are set
// at size ÷ dpr and drawn enlarged by dpr.
import type { Rect, TextO } from "./doc";
import { DEVANAGARI } from "@/lib/kit/lib/fonts";
import { bendPt, unbendPt, type Circle } from "@/lib/kit/lib/arc";

type G = OffscreenCanvasRenderingContext2D;
type Look = Pick<TextO, "italic" | "weight" | "size" | "family" | "ls" | "legible" | "dpr"> & { text?: string; orig?: string };
// Scripts whose letters join or stack (Devanagari and its kin, Arabic, Thai): letter spacing
// pulls them apart, so it's never applied to them.
export const JOINED = /[\u0600-\u06FF\u0750-\u077F\u0900-\u0DFF\u0E00-\u0E7F\u1000-\u109F\uA8E0-\uA8FF]/;
// Devanagari letters drawn from the served face where the font set lacks them: Hindi typed into
// a line matched as Latin. A line matched as Hindi keeps the face it was matched with (the fit
// measured it so, and it's placed by that width).
const withDeva = (family: string, text?: string, orig?: string) => (text && DEVANAGARI.test(text) && !(orig && DEVANAGARI.test(orig)) && !/Noto Devanagari/.test(family) ? family.replace(/(,\s*(serif|sans-serif|monospace|cursive|system-ui))?\s*$/, (m) => `, "Kit Noto Devanagari"${m}`) : family);
const meter = typeof OffscreenCanvas !== "undefined" ? (new OffscreenCanvas(1, 1).getContext("2d") as G) : null;

const k = (t: { dpr?: number }) => t.dpr || 1;
export const fontOf = (t: Pick<TextO, "italic" | "weight" | "size" | "family" | "dpr"> & { text?: string; orig?: string }) => `${t.italic ? "italic " : ""}${t.weight} ${t.size / k(t)}px ${withDeva(t.family, t.text, t.orig)}`;
// The font as set (at size ÷ dpr): draw with the context scaled by dpr.
export function setFont(g: G | CanvasRenderingContext2D, t: Look) {
  g.font = fontOf(t);
  const r = g as G & { textRendering?: string; fontKerning?: string };
  if ("textRendering" in r) r.textRendering = t.legible ? "optimizeLegibility" : "auto";
  if ("fontKerning" in r) r.fontKerning = t.legible ? "normal" : "auto";
  if ("letterSpacing" in g) (g as G & { letterSpacing: string }).letterSpacing = `${t.text && JOINED.test(t.text) ? 0 : t.ls / k(t)}px`;
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
}

export type Layout = { lines: string[]; widths: number[]; asc: number; desc: number; step: number; width: number; box: Rect };
const layouts = new Map<string, Layout>();
// Measured again from now on (a font has just loaded: widths measured with its stand-in are wrong).
export const clearLayouts = () => { layouts.clear(); tiles.clear(); };

// Lines (wrapped at w when set), their widths, and the box round them with the padding, relative
// to the origin (x, y).
export function layout(t: TextO): Layout {
  const key = `${fontOf(t)}|${t.ls}|${t.lh}|${t.w}|${t.pad}|${t.align}|${t.legible}|${t.dpr}|${t.text}`;
  const hit = layouts.get(key);
  if (hit) return hit;
  const g = meter!, K = k(t);
  setFont(g, t);
  const m = g.measureText("Hgjy");
  const asc = (m.fontBoundingBoxAscent ?? (t.size * 0.9) / K) * K, desc = (m.fontBoundingBoxDescent ?? (t.size * 0.25) / K) * K;
  const wOf = (s: string) => g.measureText(s).width * K;
  const lines: string[] = [];
  for (const para of t.text.split("\n")) {
    if (!(t.w > 0)) { lines.push(para); continue; }
    let cur = "";
    for (const word of para.split(/(\s+)/)) {
      const next = cur + word;
      if (cur && wOf(next.trimEnd()) > t.w) { lines.push(cur.trimEnd()); cur = word.trimStart(); } else cur = next;
    }
    lines.push(cur);
  }
  // letterSpacing adds after every letter, the last too: that last gap isn't the text's width.
  const widths = lines.map((l) => (l ? wOf(l) - (JOINED.test(t.text) ? 0 : t.ls) : 0));
  const width = t.w > 0 ? t.w : Math.max(1, ...widths);
  const step = t.size * t.lh;
  const box = { x: -t.pad, y: -asc - t.pad, w: width + 2 * t.pad, h: asc + desc + step * (lines.length - 1) + 2 * t.pad };
  const out = { lines, widths, asc, desc, step, width, box };
  if (layouts.size > 400) layouts.clear();
  layouts.set(key, out);
  return out;
}
// A text with an anchor (a retyped line that was centred or set right), placed so that point
// stays where it was: its left edge moved for its width now. (Level text only: a turned or
// curved line keeps its own way of being placed.)
// `fit` (typing): words wider than the room the line has are set smaller to fit it.
export function anchored(t: TextO, fit = false): TextO {
  const anc = t.anc;
  if (!anc || t.arc || t.rot) return t;
  if (fit && anc.max) {
    const s = anc.s ?? t.size, W0 = layout({ ...t, size: s }).width;
    const size = W0 > anc.max ? Math.max(6, s * (anc.max / W0)) : s;
    if (Math.abs(size - t.size) > 0.01) t = { ...t, size };
  }
  const W = layout(t).width;
  if (Math.abs(W - anc.w) < 0.01) return t;
  return { ...t, x: t.x + (anc.w - W) * (anc.k === "c" ? 0.5 : 1), anc: { ...anc, w: W } };
}
export const lineX = (t: TextO, L: Layout, i: number) => (t.align === "center" ? (L.width - L.widths[i]) / 2 : t.align === "right" ? L.width - L.widths[i] : 0);

// The text's box in the picture (not turned).
export function textBox(t: TextO): Rect {
  const L = layout(t);
  const r = { x: t.x + L.box.x, y: t.y + L.box.y, w: L.box.w, h: L.box.h };
  return t.arc ? bentBox(t, L, r) : r;
}

// A text set on a circle: its circle, with the straight layout's middle of the baseline at dx = 0.
export function circleOf(t: TextO, L = layout(t)): Circle & { mx: number } {
  const R = t.arc!.R, a = t.arc!.a, mx = t.x + L.width / 2;
  return { cx: mx - R * Math.sin(a), cy: t.y + R * Math.cos(a), R, a, mx };
}
// A point of the straight layout → where it is drawn.
export function bend(t: TextO, x: number, y: number, L = layout(t)): [number, number] {
  if (!t.arc) return [x, y];
  const c = circleOf(t, L);
  return bendPt(c, x - c.mx, y - t.y);
}
// Where a drawn point is in the straight layout.
export function unbend(t: TextO, X: number, Y: number, L = layout(t)): [number, number] {
  if (!t.arc) return [X, Y];
  const c = circleOf(t, L), [u, v] = unbendPt(c, X, Y);
  return [c.mx + u, t.y + v];
}
// The box round a bent rectangle of the straight layout.
function bentBox(t: TextO, L: Layout, r: Rect): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i <= 16; i++) for (const [u, v] of [[r.x + (r.w * i) / 16, r.y], [r.x + (r.w * i) / 16, r.y + r.h]]) {
    const [X, Y] = bend(t, u, v, L);
    x0 = Math.min(x0, X); y0 = Math.min(y0, Y); x1 = Math.max(x1, X); y1 = Math.max(y1, Y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// Where each letter edge of line i is, from the line's left (for the caret and picking).
export function edges(t: TextO, i: number): number[] {
  const L = layout(t), g = meter!, s = L.lines[i] ?? "", K = k(t);
  setFont(g, t);
  const out = [0];
  for (let j = 1; j <= s.length; j++) out.push(g.measureText(s.slice(0, j)).width * K);
  return out;
}

// The drawn tile: words, pill behind them, the line's anti-alias curve (gamma). Drawn at
// (floor(t.x) + x, floor(t.y) + y).
type Tile = { c: OffscreenCanvas; x: number; y: number };
const tiles = new Map<string, Tile>();
export function tile(t: TextO): Tile {
  const L = layout(t), K = k(t);
  const key = `${t.arc ? `${t.arc.R}|${t.arc.a}|` : ""}${fontOf(t)}|${t.ls}|${t.lh}|${t.w}|${t.pad}|${t.align}|${t.color}|${t.bg}|${t.radius}|${t.gamma}|${t.under_line}|${t.legible}|${K}|${t.x % 1}|${t.y % 1}|${t.text}`;
  const hit = tiles.get(key);
  if (hit) return hit;
  const m = Math.ceil(t.size * 0.3) + 2;
  // The tile's corner, in whole pixels, and the origin inside it with its fraction kept.
  const x0 = Math.floor(t.x + L.box.x) - m, y0 = Math.floor(t.y + L.box.y) - m;
  const W = Math.ceil(L.box.w) + 2 * m + 2, H = Math.ceil(L.box.h) + 2 * m + 2;
  const c = new OffscreenCanvas(Math.max(1, W), Math.max(1, H)), g = c.getContext("2d")!;
  const ox = t.x - x0, oy = t.y - y0;
  if (t.bg) {
    g.fillStyle = t.bg;
    g.beginPath();
    g.roundRect(ox + L.box.x, oy + L.box.y, L.box.w, L.box.h, Math.min(t.radius, L.box.h / 2));
    g.fill();
  }
  const ink = t.gamma && t.gamma !== 1 ? new OffscreenCanvas(c.width, c.height) : c;
  const gi = ink.getContext("2d")!;
  setFont(gi, t);
  gi.fillStyle = t.color;
  gi.setTransform(K, 0, 0, K, 0, 0);
  L.lines.forEach((s, i) => {
    const lx = ox + lineX(t, L, i), ly = oy + i * L.step;
    gi.fillText(s, lx / K, ly / K);
    if (t.under_line && s) gi.fillRect(lx / K, (ly + Math.max(1, t.size * 0.08)) / K, L.widths[i] / K, Math.max(1, t.size / 14) / K);
  });
  gi.setTransform(1, 0, 0, 1, 0, 0);
  if (ink !== c) {
    // The anti-alias curve matched to the original's edges: coverage a becomes a^gamma.
    const d = gi.getImageData(0, 0, c.width, c.height), lut = new Uint8ClampedArray(256);
    for (let j = 0; j < 256; j++) lut[j] = Math.round(255 * Math.pow(j / 255, t.gamma));
    for (let j = 3; j < d.data.length; j += 4) d.data[j] = lut[d.data[j]];
    gi.putImageData(d, 0, 0);
    g.drawImage(ink, 0, 0);
  }
  // Kept relative to the origin's whole pixel, so a text moved by whole pixels reuses its tile.
  const out = t.arc ? bentTile(t, L, c, x0, y0) : { c, x: x0 - Math.floor(t.x), y: y0 - Math.floor(t.y) };
  if (tiles.size > 200) tiles.clear();
  tiles.set(key, out);
  return out;
}

// The straight tile wrapped onto the text's circle: each drawn pixel looked up in the straight
// one (bilinear), so the letters keep their own anti-aliasing.
function bentTile(t: TextO, L: Layout, c: OffscreenCanvas, x0: number, y0: number): Tile {
  const m = Math.ceil(t.size * 0.3) + 2, B = bentBox(t, L, { x: x0, y: y0, w: c.width, h: c.height });
  const X0 = Math.floor(B.x) - m, Y0 = Math.floor(B.y) - m, W = Math.ceil(B.w) + 2 * m + 1, H = Math.ceil(B.h) + 2 * m + 1;
  const src = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data, sw = c.width, sh = c.height;
  const out = new OffscreenCanvas(Math.max(1, W), Math.max(1, H)), g = out.getContext("2d")!, img = g.createImageData(out.width, out.height), d = img.data;
  const C = circleOf(t, L);
  for (let j = 0; j < out.height; j++) for (let i = 0; i < out.width; i++) {
    const [u, v] = unbendPt(C, X0 + i + 0.5, Y0 + j + 0.5);
    const sx = u + C.mx - x0 - 0.5, sy = v + t.y - y0 - 0.5, X = Math.floor(sx), Y = Math.floor(sy);
    if (X < -1 || Y < -1 || X >= sw || Y >= sh) continue;
    const fx = sx - X, fy = sy - Y, o = (j * out.width + i) * 4;
    // Premultiplied, so edges don't darken.
    let a = 0, r = 0, gg = 0, b = 0;
    for (const [dx, dy, wt] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]] as const) {
      const xx = X + dx, yy = Y + dy;
      if (xx < 0 || yy < 0 || xx >= sw || yy >= sh || !wt) continue;
      const q = (yy * sw + xx) * 4, al = (src[q + 3] / 255) * wt;
      a += al; r += src[q] * al; gg += src[q + 1] * al; b += src[q + 2] * al;
    }
    if (a <= 0) continue;
    d[o] = r / a; d[o + 1] = gg / a; d[o + 2] = b / a; d[o + 3] = a * 255;
  }
  g.putImageData(img, 0, 0);
  return { c: out, x: X0 - Math.floor(t.x), y: Y0 - Math.floor(t.y) };
}
