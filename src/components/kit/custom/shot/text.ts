// Text objects: laid out and drawn exactly the same way when matching a line's look (retype.ts),
// on screen and when saving. A text is drawn into a tile (cached by its look and words) at its
// true sub-pixel origin, so moving it is one drawImage and nothing is resampled.
//
// `dpr`: the pixel ratio of the screen the text was captured on. A 2× screenshot's 52 px text
// was set as 26 px type and enlarged: fonts that change their shapes with size (the system
// font's optical sizes, hinting) look like 26 px letters, not 52 px ones. So the letters are set
// at size ÷ dpr and drawn enlarged by dpr.
import type { Rect, TextO } from "./doc";

type G = OffscreenCanvasRenderingContext2D;
type Look = Pick<TextO, "italic" | "weight" | "size" | "family" | "ls" | "legible" | "dpr">;
const meter = typeof OffscreenCanvas !== "undefined" ? (new OffscreenCanvas(1, 1).getContext("2d") as G) : null;

const k = (t: { dpr?: number }) => t.dpr || 1;
export const fontOf = (t: Pick<TextO, "italic" | "weight" | "size" | "family" | "dpr">) => `${t.italic ? "italic " : ""}${t.weight} ${t.size / k(t)}px ${t.family}`;
// The font as set (at size ÷ dpr): draw with the context scaled by dpr.
export function setFont(g: G | CanvasRenderingContext2D, t: Look) {
  g.font = fontOf(t);
  const r = g as G & { textRendering?: string; fontKerning?: string };
  if ("textRendering" in r) r.textRendering = t.legible ? "optimizeLegibility" : "auto";
  if ("fontKerning" in r) r.fontKerning = t.legible ? "normal" : "auto";
  if ("letterSpacing" in g) (g as G & { letterSpacing: string }).letterSpacing = `${t.ls / k(t)}px`;
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
}

export type Layout = { lines: string[]; widths: number[]; asc: number; desc: number; step: number; width: number; box: Rect };
const layouts = new Map<string, Layout>();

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
  const widths = lines.map((l) => (l ? wOf(l) - t.ls : 0));
  const width = t.w > 0 ? t.w : Math.max(1, ...widths);
  const step = t.size * t.lh;
  const box = { x: -t.pad, y: -asc - t.pad, w: width + 2 * t.pad, h: asc + desc + step * (lines.length - 1) + 2 * t.pad };
  const out = { lines, widths, asc, desc, step, width, box };
  if (layouts.size > 400) layouts.clear();
  layouts.set(key, out);
  return out;
}
export const lineX = (t: TextO, L: Layout, i: number) => (t.align === "center" ? (L.width - L.widths[i]) / 2 : t.align === "right" ? L.width - L.widths[i] : 0);

// The text's box in the picture (not turned).
export function textBox(t: TextO): Rect {
  const L = layout(t);
  return { x: t.x + L.box.x, y: t.y + L.box.y, w: L.box.w, h: L.box.h };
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
  const key = `${fontOf(t)}|${t.ls}|${t.lh}|${t.w}|${t.pad}|${t.align}|${t.color}|${t.bg}|${t.radius}|${t.gamma}|${t.under_line}|${t.legible}|${K}|${t.x % 1}|${t.y % 1}|${t.text}`;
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
  const out = { c, x: x0 - Math.floor(t.x), y: y0 - Math.floor(t.y) };
  if (tiles.size > 200) tiles.clear();
  tiles.set(key, out);
  return out;
}
