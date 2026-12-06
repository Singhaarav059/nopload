// The Screenshot & Image Editor's document: a picture with layers on top (text, shapes,
// arrows, brushes, blur, removed places, clone strokes, numbered steps, stickers, pictures,
// colour changes), drawn in the picture's own pixels. A part of the picture lifted out is
// a picture layer whose old place (`hole`) is filled from around it (fills.ts inpaints
// it), so it can move, grow, turn or go back. Text already in the picture (textmatch.ts)
// becomes a text layer only once it is changed: until then the picture is untouched.
import { canvas, ctx, type Cv, type G } from "./img";
import { filled, type HoleShape } from "./fills";

export type Box = { x: number; y: number; w: number; h: number };
export type Blend = "source-over" | "multiply" | "screen" | "overlay" | "darken" | "lighten" | "color-dodge" | "color-burn" | "hard-light" | "soft-light" | "difference" | "exclusion" | "hue" | "saturation" | "color" | "luminosity";
type Common = Box & { id: string; rot: number; op: number; hidden?: boolean; locked?: boolean; name?: string; blend?: Blend };
export type Align = "left" | "center" | "right";
// A freehand outline: points as fractions of the box (absent: the whole box).
export type Pts = [number, number][];
// A place in the picture, filled from around it ("auto"), made see-through ("clear") or one
// colour; cut to an outline (`pts`) or a mask (`mask`, alpha over the box).
export type Hole = Box & { fill: string; pts?: Pts; mask?: Cv };
// `fit`: "auto" grows with the words (lines break only where typed), "box" wraps inside the width.
// `cover`: the place of the original words (only their letters, by `mask`).
// `sc`, `sb`, `sx`, `sy`: the shadow's colour, blur and offset. `curve`: −100…100, an arc.
// `skew`: a slant in degrees (a matched italic that the font itself doesn't have).
export type TextL = Common & {
  kind: "text"; text: string; font: string; family: string; size: number; weight: number; italic: boolean; under: boolean; strike: boolean;
  color: string; bg: string; align: Align; lh: number; ls: number; outline: string; ow: number; shadow: boolean; sc?: string; sb?: number; sx?: number; sy?: number;
  fit: "auto" | "box"; curve?: number; skew?: number; cover?: Hole;
  look?: { font: string; family: string; size: number; weight: number; italic: boolean; color: string; ls: number };
};
export type ShapeKind = "rect" | "ellipse" | "polygon" | "star" | "bubble";
// `sides`: a polygon's sides or a star's points. `tail`: where a speech bubble's tail meets
// its bottom edge (0–1). `label`: words in the middle (a callout's), in `lc` at `lsz` pixels.
export type ShapeL = Common & { kind: ShapeKind; stroke: string; fill: string; sw: number; radius: number; dash: boolean; shadow: boolean; sides?: number; tail?: number; label?: string; lc?: string; lsz?: number };
// A line runs from (x, y) to (x + w, y + h).
export type LineL = Common & { kind: "arrow" | "line"; color: string; sw: number; head: "end" | "both" | "none"; dash: boolean; shadow: boolean };
export type Brush = "pen" | "marker" | "highlighter" | "eraser";
// Points as fractions of the box, so resizing the box resizes the stroke.
export type PenL = Common & { kind: "pen"; pts: Pts; color: string; sw: number; brush: Brush };
export type BlurL = Common & { kind: "blur"; mode: "pixel" | "blur" | "solid" | "spot"; amt: number; color: string };
export type EraseL = Common & { kind: "erase"; fill: string; pts?: Pts; mask?: Cv };
// Pixels of the picture `dx`, `dy` away, painted along the stroke (the clone stamp).
export type CloneL = Common & { kind: "clone"; pts: Pts; sw: number; dx: number; dy: number };
export type StepL = Common & { kind: "step"; n: number; color: string };
export type IconNode = [string, Record<string, string | number>][];
// A sticker: a line icon (lucide's 24 × 24 drawing) or an emoji.
export type IconL = Common & { kind: "icon"; node?: IconNode; emoji?: string; color: string; sw: number; fill: string };
// `photo`: cut from the picture (it takes the picture's adjustments).
export type ImageL = Common & { kind: "image"; src: Cv; hole?: Hole; photo?: boolean };
// Pixels near `from` (within `tol`, 0–100) turn to `to`, inside the box (and outline or mask).
export type RecolorL = Common & { kind: "recolor"; from: string; to: string; tol: number; pts?: Pts; mask?: Cv };
export type Layer = TextL | ShapeL | LineL | PenL | BlurL | EraseL | CloneL | StepL | IconL | ImageL | RecolorL;
export type Kind = Layer["kind"];

export const isLine = (l: Layer): l is LineL => l.kind === "arrow" || l.kind === "line";
export const isShape = (l: Layer): l is ShapeL => l.kind === "rect" || l.kind === "ellipse" || l.kind === "polygon" || l.kind === "star" || l.kind === "bubble";
// Blur, removed places, colour changes, clone strokes and steps stay upright.
export const turns = (l: Layer) => !(l.kind === "blur" || l.kind === "erase" || l.kind === "recolor" || l.kind === "step" || l.kind === "clone" || isLine(l));
export const newId = () => Math.random().toString(36).slice(2, 10);

// Adjusts a filled place or a piece of the picture the way the whole picture is adjusted
// (x, y: where it sits in the picture).
export type Tone = (c: Cv, x: number, y: number) => Cv;

// ---------- text ----------

const probe = canvas(1, 1), pg = ctx(probe);
export const fontOf = (t: Pick<TextL, "italic" | "weight" | "size" | "family">) => `${t.italic ? "italic " : ""}${Math.round(t.weight)} ${t.size}px ${t.family}`;
const spaced = (g: G, px: number) => { if ("letterSpacing" in g) (g as G & { letterSpacing: string }).letterSpacing = `${px}px`; };

// Ascent and descent of the font's line box.
export function metrics(t: Pick<TextL, "italic" | "weight" | "size" | "family">) {
  pg.font = fontOf(t);
  const m = pg.measureText("Hg");
  const asc = m.fontBoundingBoxAscent ?? t.size * 0.905, desc = m.fontBoundingBoxDescent ?? t.size * 0.212;
  return { asc, desc };
}
// Where the first line's baseline sits below the box's top.
export const firstBase = (t: Pick<TextL, "italic" | "weight" | "size" | "family" | "lh">) => { const { asc, desc } = metrics(t), L = t.size * t.lh; return (L - (asc + desc)) / 2 + asc; };

function wrapLine(g: G, text: string, max: number): string[] {
  if (g.measureText(text).width <= max) return [text];
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/(?<=\s)/)) {
    const next = line + word;
    if (g.measureText(next.trimEnd()).width <= max || !line) {
      if (!line && g.measureText(word.trimEnd()).width > max) {
        let part = "";
        for (const ch of word) { if (g.measureText(part + ch).width > max && part) { out.push(part); part = ""; } part += ch; }
        line = part;
      } else line = next;
    } else { out.push(line.trimEnd()); line = word; }
  }
  out.push(line.trimEnd());
  return out;
}

export function lines(t: TextL): { lines: string[]; widths: number[] } {
  pg.font = fontOf(t); spaced(pg, t.ls);
  const all = t.text.split("\n").flatMap((p) => (t.fit === "box" ? wrapLine(pg, p, Math.max(1, t.w)) : [p]));
  const widths = all.map((l) => pg.measureText(l).width);
  spaced(pg, 0);
  return { lines: all, widths };
}

// The width of the first `n` characters of a line, as drawn (for the caret).
export function advance(t: TextL, line: string, n: number) {
  pg.font = fontOf(t); spaced(pg, t.ls);
  const w = pg.measureText(line.slice(0, n)).width;
  spaced(pg, 0);
  return w;
}

// How far an arc of text bows: its angle and the extra height it takes.
const arcOf = (t: TextL, width: number) => {
  const a = ((t.curve ?? 0) / 100) * Math.PI;
  if (!a || width <= 0) return { a: 0, r: 0, sag: 0 };
  const r = width / Math.abs(a);
  return { a, r, sag: r * (1 - Math.cos(Math.abs(a) / 2)) };
};

// The text's box after its words or style changed: width (when it grows with the words) and height.
export function fit(t: TextL): TextL {
  const { lines: ls, widths } = lines(t);
  const w = t.fit === "auto" ? Math.max(t.size * 0.5, ...widths) + Math.max(0, t.ow) : t.w;
  const { sag } = arcOf(t, Math.max(0, ...widths));
  return { ...t, w: Math.ceil(w), h: Math.ceil(Math.max(1, ls.length) * t.size * t.lh + sag) };
}

const shadowOf = (t: TextL) => ({ c: t.sc ?? "rgb(0 0 0 / .45)", b: t.sb ?? t.size * 0.15, x: t.sx ?? 0, y: t.sy ?? t.size * 0.06 });

function drawText(g: G, t: TextL) {
  const { lines: ls, widths } = lines(t), L = t.size * t.lh, b0 = firstBase(t);
  g.font = fontOf(t); spaced(g, t.ls); g.textBaseline = "alphabetic"; g.lineJoin = "round";
  if (t.skew) { g.translate(0, t.h); g.transform(1, 0, -Math.tan((t.skew * Math.PI) / 180), 1, 0, 0); g.translate(0, -t.h); }
  const sh = shadowOf(t);
  const shadow = () => { if (t.shadow) { g.shadowColor = sh.c; g.shadowBlur = sh.b; g.shadowOffsetX = sh.x; g.shadowOffsetY = sh.y; } };
  const arc = arcOf(t, Math.max(0, ...widths));
  if (arc.a && ls.length) {
    // One line along an arc: each letter turned to the curve, the middle at the top (or bottom).
    const line = ls.join(" "), up = arc.a > 0, cx = t.w / 2;
    const cy = up ? b0 + arc.r : b0 - arc.r + arc.sag;
    let ang = -Math.abs(arc.a) / 2;
    shadow();
    g.fillStyle = t.color; g.strokeStyle = t.outline; g.lineWidth = t.ow * 2;
    for (const ch of line) {
      const cw = g.measureText(ch).width + t.ls, mid = ang + (cw / 2) / arc.r;
      g.save();
      if (up) { g.translate(cx + arc.r * Math.sin(mid), cy - arc.r * Math.cos(mid)); g.rotate(mid); }
      else { g.translate(cx + arc.r * Math.sin(mid), cy + arc.r * Math.cos(mid)); g.rotate(-mid); }
      if (t.outline && t.ow > 0) g.strokeText(ch, -cw / 2, 0);
      g.fillText(ch, -cw / 2, 0);
      g.restore();
      ang += cw / arc.r;
    }
    g.shadowColor = "transparent";
    spaced(g, 0);
    return;
  }
  ls.forEach((line, i) => {
    const lw = widths[i], x0 = t.align === "left" ? 0 : t.align === "center" ? (t.w - lw) / 2 : t.w - lw, yb = i * L + b0;
    if (t.bg && line) { g.fillStyle = t.bg; const e = t.size * 0.12; g.fillRect(x0 - e, i * L, lw + 2 * e, L); }
    shadow();
    if (t.outline && t.ow > 0) { g.strokeStyle = t.outline; g.lineWidth = t.ow * 2; g.strokeText(line, x0, yb); g.shadowColor = "transparent"; }
    g.fillStyle = t.color; g.fillText(line, x0, yb);
    g.shadowColor = "transparent";
    const thick = Math.max(1, t.size / 15);
    if (t.under && line) g.fillRect(x0, yb + t.size * 0.1, lw, thick);
    if (t.strike && line) g.fillRect(x0, yb - t.size * 0.3, lw, thick);
  });
  spaced(g, 0);
}

// ---------- filling a place from around it ----------

const quick = new WeakMap<Cv, Map<string, Cv>>();

// A quick stand-in until the inpainting lands: each pixel a blend of the nearest pixels
// outside the box, left/right and above/below, weighted by nearness.
export function fillFrom(src: Cv, b: Box): Cv {
  const x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y));
  const w = Math.max(1, Math.min(src.width - x, Math.ceil(b.x + b.w) - x)), h = Math.max(1, Math.min(src.height - y, Math.ceil(b.y + b.h) - y));
  const key = `${x},${y},${w},${h}`;
  let byBase = quick.get(src);
  if (!byBase) quick.set(src, (byBase = new Map()));
  const hit = byBase.get(key);
  if (hit) return hit;
  const W = src.width, H = src.height;
  const ex = Math.max(0, x - 3), ey = Math.max(0, y - 3), ew = Math.min(W, x + w + 3) - ex, eh = Math.min(H, y + h + 3) - ey;
  const d = ctx(src).getImageData(ex, ey, ew, eh).data;
  const at = (px: number, py: number, dx: number, dy: number, ch: number) => {
    const v: number[] = [];
    for (let k = 1; k <= 3; k++) { const qx = Math.min(ex + ew - 1, Math.max(ex, px + dx * k)) - ex, qy = Math.min(ey + eh - 1, Math.max(ey, py + dy * k)) - ey; v.push(d[(qy * ew + qx) * 4 + ch]); }
    return v.sort((a, c) => a - c)[1];
  };
  const out = canvas(w, h), img = ctx(out).createImageData(w, h), o = img.data;
  const L: number[][] = [], R: number[][] = [], T: number[][] = [], B: number[][] = [];
  for (let j = 0; j < h; j++) { L.push([0, 1, 2, 3].map((c) => at(x, y + j, -1, 0, c))); R.push([0, 1, 2, 3].map((c) => at(x + w - 1, y + j, 1, 0, c))); }
  for (let i = 0; i < w; i++) { T.push([0, 1, 2, 3].map((c) => at(x + i, y, 0, -1, c))); B.push([0, 1, 2, 3].map((c) => at(x + i, y + h - 1, 0, 1, c))); }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const wl = 1 / (i + 1), wr = 1 / (w - i), wt = 1 / (j + 1), wb = 1 / (h - j), sum = wl + wr + wt + wb;
    for (let c = 0; c < 4; c++) o[(j * w + i) * 4 + c] = (L[j][c] * wl + R[j][c] * wr + T[i][c] * wt + B[i][c] * wb) / sum;
  }
  ctx(out).putImageData(img, 0, 0);
  byBase.set(key, out);
  return out;
}

// The outline `pts` (fractions of `b`) as a path in the picture's pixels.
export function outline(g: G, b: Box, pts: Pts) {
  g.beginPath();
  pts.forEach(([px, py], i) => (i ? g.lineTo(b.x + px * b.w, b.y + py * b.h) : g.moveTo(b.x + px * b.w, b.y + py * b.h)));
  g.closePath();
}

// `c` (drawn at x, y) cut to the place's outline or mask.
function cutTo(c: Cv, x: number, y: number, h: Hole): Cv {
  if (!h.mask && !(h.pts && h.pts.length > 2)) return c;
  const o = canvas(c.width, c.height), g = ctx(o);
  g.drawImage(c, 0, 0);
  g.globalCompositeOperation = "destination-in";
  if (h.mask) g.drawImage(h.mask, h.x - x, h.y - y, h.w, h.h);
  else { g.fillStyle = "#000"; outline(g, { x: h.x - x, y: h.y - y, w: h.w, h: h.h }, h.pts!); g.fill(); }
  return o;
}

const shapeOf = (h: Hole): HoleShape => ({ x: h.x, y: h.y, w: h.w, h: h.h, pts: h.pts, mask: h.mask });

function cover(g: G, base: Cv, h: Hole, tone?: Tone) {
  g.save();
  if (h.fill === "clear") {
    g.globalCompositeOperation = "destination-out";
    if (h.mask) g.drawImage(h.mask, h.x, h.y, h.w, h.h);
    else { g.fillStyle = "#000"; if (h.pts && h.pts.length > 2) { outline(g, h, h.pts); g.fill(); } else g.fillRect(h.x, h.y, h.w, h.h); }
  } else if (h.fill === "auto") {
    const f = filled(base, shapeOf(h));
    if (f) g.drawImage(tone ? tone(f.c, f.x, f.y) : f.c, f.x, f.y);
    else {
      const x = Math.max(0, Math.floor(h.x)), y = Math.max(0, Math.floor(h.y)), p = cutTo(fillFrom(base, h), x, y, h);
      g.drawImage(tone ? tone(p, x, y) : p, x, y);
    }
  } else {
    if (h.mask) {
      const c = canvas(Math.max(1, Math.ceil(h.w)), Math.max(1, Math.ceil(h.h))), cg = ctx(c);
      cg.fillStyle = h.fill; cg.fillRect(0, 0, c.width, c.height);
      cg.globalCompositeOperation = "destination-in"; cg.drawImage(h.mask, 0, 0, c.width, c.height);
      g.drawImage(c, h.x, h.y, h.w, h.h);
    } else { g.fillStyle = h.fill; if (h.pts && h.pts.length > 2) { outline(g, h, h.pts); g.fill(); } else g.fillRect(h.x, h.y, h.w, h.h); }
  }
  g.restore();
}

// Every place the layers fill from around them (for saving: fills.ts settle).
export function holesOf(layers: Layer[]): HoleShape[] {
  const out: HoleShape[] = [];
  for (const l of layers) {
    if (l.hidden) continue;
    const h = l.kind === "erase" ? l : l.kind === "text" ? l.cover : l.kind === "image" ? l.hole : undefined;
    if (h && h.fill === "auto") out.push(shapeOf(h));
  }
  return out;
}

// ---------- parts of the picture ----------

// The box round a freehand outline, and the outline as fractions of it.
export function boxOfPts(abs: Pts): { box: Box; pts: Pts } {
  const xs = abs.map((p) => p[0]), ys = abs.map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys);
  const w = Math.max(1, Math.max(...xs) - x), h = Math.max(1, Math.max(...ys) - y);
  return { box: { x, y, w, h }, pts: abs.map(([px, py]) => [(px - x) / w, (py - y) / h]) };
}

// The pixels of `src` inside the box, see-through outside the outline or mask.
export function cutOut(src: Cv, b: Box, pts?: Pts, mask?: Cv): Cv {
  const x = Math.round(b.x), y = Math.round(b.y), w = Math.max(1, Math.round(b.w)), h = Math.max(1, Math.round(b.h));
  const c = canvas(w, h), g = ctx(c);
  g.drawImage(src, -x, -y);
  if (mask) { g.globalCompositeOperation = "destination-in"; g.drawImage(mask, 0, 0, w, h); }
  else if (pts && pts.length > 2) { g.globalCompositeOperation = "destination-in"; g.fillStyle = "#000"; outline(g, { x: 0, y: 0, w, h }, pts); g.fill(); }
  return c;
}

// A picture made to fill the box (cover) or fit inside it (contain), cut to the outline or
// mask; `feather`: its edge fades over that many pixels, so it blends in.
export function fitInto(src: Cv, b: Box, pts?: Pts, opts: { mode?: "cover" | "contain"; feather?: number; mask?: Cv } = {}): Cv {
  const w = Math.max(1, Math.round(b.w)), h = Math.max(1, Math.round(b.h)), c = canvas(w, h), g = ctx(c);
  const k = (opts.mode === "contain" ? Math.min : Math.max)(w / src.width, h / src.height), sw = src.width * k, sh = src.height * k;
  g.imageSmoothingQuality = "high";
  g.drawImage(src, (w - sw) / 2, (h - sh) / 2, sw, sh);
  const f = opts.feather ?? 0;
  if (opts.mask || (pts && pts.length > 2) || f > 0) {
    const m = canvas(w, h), mg = ctx(m);
    if (f > 0) mg.filter = `blur(${f / 2}px)`;
    mg.fillStyle = "#000";
    const inset = f > 0 ? f / 2 : 0;
    if (opts.mask) mg.drawImage(opts.mask, inset, inset, w - 2 * inset, h - 2 * inset);
    else if (pts && pts.length > 2) { outline(mg, { x: inset, y: inset, w: w - 2 * inset, h: h - 2 * inset }, pts); mg.fill(); }
    else mg.fillRect(inset, inset, w - 2 * inset, h - 2 * inset);
    g.globalCompositeOperation = "destination-in"; g.drawImage(m, 0, 0);
  }
  return c;
}

export const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
export const rgbOf = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);

// Colours close to `from` move by the difference to `to`: a flat button turns exactly, and
// the soft edge of its letters turns in part, so the words stay sharp. Near the limit of
// the tolerance the change fades out.
function recolorBox(g: G, l: RecolorL, k: number) {
  const x = Math.max(0, Math.floor(l.x * k)), y = Math.max(0, Math.floor(l.y * k));
  const w = Math.min(g.canvas.width - x, Math.ceil(l.w * k)), h = Math.min(g.canvas.height - y, Math.ceil(l.h * k));
  if (w < 1 || h < 1) return;
  const img = g.getImageData(x, y, w, h), d = img.data;
  let mask: Uint8ClampedArray | null = null;
  if (l.mask || (l.pts && l.pts.length > 2)) {
    const m = canvas(w, h), mg = ctx(m);
    mg.fillStyle = "#000";
    if (l.mask) mg.drawImage(l.mask, l.x * k - x, l.y * k - y, l.w * k, l.h * k);
    else { outline(mg, { x: l.x * k - x, y: l.y * k - y, w: l.w * k, h: l.h * k }, l.pts!); mg.fill(); }
    mask = mg.getImageData(0, 0, w, h).data;
  }
  const [fr, fg, fb] = rgbOf(l.from), [tr, tg, tb] = rgbOf(l.to), dr = tr - fr, dg = tg - fg, db = tb - fb;
  const T = 2 + l.tol * 2.2, soft = T * 0.5, op = l.op / 100;
  for (let i = 0; i < d.length; i += 4) {
    const dist = Math.hypot(d[i] - fr, d[i + 1] - fg, d[i + 2] - fb);
    if (dist > T) continue;
    let wgt = dist <= soft ? 1 : 1 - (dist - soft) / (T - soft);
    if (mask) wgt *= mask[i + 3] / 255;
    wgt *= op;
    d[i] += dr * wgt; d[i + 1] += dg * wgt; d[i + 2] += db * wgt;
  }
  g.putImageData(img, x, y);
}

// The colour at (x, y) of a drawn picture: the middle of the 3 × 3 pixels there.
export function colourAt(c: HTMLCanvasElement | Cv, x: number, y: number): string {
  const g = (c as HTMLCanvasElement).getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D | G | null;
  if (!g) return "#000000";
  const px = Math.max(0, Math.min(c.width - 3, Math.round(x) - 1)), py = Math.max(0, Math.min(c.height - 3, Math.round(y) - 1));
  const d = g.getImageData(px, py, 3, 3).data, mid = (ch: number) => [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => d[i * 4 + ch]).sort((a, b) => a - b)[4];
  return hex(mid(0), mid(1), mid(2));
}

// ---------- drawing ----------

function arrowHead(g: G, x1: number, y1: number, x2: number, y2: number, s: number) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  g.beginPath(); g.moveTo(x2, y2);
  g.lineTo(x2 - s * Math.cos(a - 0.45), y2 - s * Math.sin(a - 0.45));
  g.lineTo(x2 - s * Math.cos(a + 0.45), y2 - s * Math.sin(a + 0.45));
  g.closePath(); g.fill();
}

function blurBox(g: G, l: BlurL, k: number) {
  const x = Math.max(0, Math.round(l.x * k)), y = Math.max(0, Math.round(l.y * k));
  const w = Math.min(g.canvas.width - x, Math.round(l.w * k)), h = Math.min(g.canvas.height - y, Math.round(l.h * k));
  if (w < 1 || h < 1) return;
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  if (l.mode === "spot") {
    // Everything but the box dims: a spotlight on one part of a screenshot.
    g.fillStyle = `rgb(0 0 0 / ${Math.min(0.9, Math.max(0.1, l.amt / 100))})`;
    g.beginPath(); g.rect(0, 0, g.canvas.width, g.canvas.height);
    const r = Math.min(w, h) * 0.08;
    if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h);
    g.fill("evenodd");
  } else if (l.mode === "solid") { g.fillStyle = l.color; g.fillRect(x, y, w, h); }
  else if (l.mode === "pixel") {
    const cell = Math.max(2, l.amt * k), sw = Math.max(1, Math.round(w / cell)), sh = Math.max(1, Math.round(h / cell));
    const small = canvas(sw, sh), sg = ctx(small);
    sg.imageSmoothingQuality = "high"; sg.drawImage(g.canvas, x, y, w, h, 0, 0, sw, sh);
    g.imageSmoothingEnabled = false; g.drawImage(small, 0, 0, sw, sh, x, y, w, h);
  } else {
    const r = Math.max(1, Math.round(l.amt * k * 0.5)), m = r * 2;
    const ex = Math.max(0, x - m), ey = Math.max(0, y - m), ew = Math.min(g.canvas.width - ex, w + 2 * m), eh = Math.min(g.canvas.height - ey, h + 2 * m);
    const img = g.getImageData(ex, ey, ew, eh);
    boxBlur3(img.data, ew, eh, r);
    const t = canvas(ew, eh); ctx(t).putImageData(img, 0, 0);
    g.drawImage(t, x - ex, y - ey, w, h, x, y, w, h);
  }
  g.restore();
}

// Three box blurs (close to a Gaussian), running sums per row and column.
export function boxBlur3(d: Uint8ClampedArray, w: number, h: number, r: number) {
  const tmp = new Uint8ClampedArray(d.length);
  const pass = (src: Uint8ClampedArray, dst: Uint8ClampedArray, horiz: boolean) => {
    const len = horiz ? w : h, n = horiz ? h : w, div = 2 * r + 1;
    for (let l = 0; l < n; l++) for (let ch = 0; ch < 4; ch++) {
      const at = (q: number) => (horiz ? l * w + Math.min(len - 1, Math.max(0, q)) : Math.min(len - 1, Math.max(0, q)) * w + l) * 4 + ch;
      let acc = 0;
      for (let q = -r; q <= r; q++) acc += src[at(q)];
      for (let q = 0; q < len; q++) { dst[at(q)] = acc / div; acc += src[at(q + r + 1)] - src[at(q - r)]; }
    }
  };
  for (let i = 0; i < 3; i++) { pass(d, tmp, true); pass(tmp, d, false); }
}

// A lucide icon (24 × 24 units) as paths.
function iconPath(node: IconNode): Path2D {
  const p = new Path2D();
  const n = (v: string | number | undefined) => +(v ?? 0);
  for (const [tag, a] of node) {
    if (tag === "path") p.addPath(new Path2D(String(a.d)));
    else if (tag === "circle") { p.moveTo(n(a.cx) + n(a.r), n(a.cy)); p.arc(n(a.cx), n(a.cy), n(a.r), 0, Math.PI * 2); }
    else if (tag === "ellipse") { p.moveTo(n(a.cx) + n(a.rx), n(a.cy)); p.ellipse(n(a.cx), n(a.cy), n(a.rx), n(a.ry), 0, 0, Math.PI * 2); }
    else if (tag === "rect") { const r = n(a.rx ?? a.ry); if (r && p.roundRect) p.roundRect(n(a.x), n(a.y), n(a.width), n(a.height), r); else p.rect(n(a.x), n(a.y), n(a.width), n(a.height)); }
    else if (tag === "line") { p.moveTo(n(a.x1), n(a.y1)); p.lineTo(n(a.x2), n(a.y2)); }
    else if (tag === "polyline" || tag === "polygon") {
      const v = String(a.points).trim().split(/[\s,]+/).map(Number);
      for (let i = 0; i + 1 < v.length; i += 2) (i ? p.lineTo(v[i], v[i + 1]) : p.moveTo(v[i], v[i + 1]));
      if (tag === "polygon") p.closePath();
    }
  }
  return p;
}
const iconPaths = new WeakMap<IconNode, Path2D>();

function shapePath(g: G, l: ShapeL) {
  const { w, h } = l;
  g.beginPath();
  if (l.kind === "ellipse") g.ellipse(w / 2, h / 2, Math.max(0.5, w / 2), Math.max(0.5, h / 2), 0, 0, Math.PI * 2);
  else if (l.kind === "polygon" || l.kind === "star") {
    const n = Math.max(3, Math.round(l.sides ?? (l.kind === "star" ? 5 : 6))), pts = l.kind === "star" ? n * 2 : n;
    for (let i = 0; i < pts; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / pts, r = l.kind === "star" && i % 2 ? 0.45 : 1;
      const px = w / 2 + (Math.cos(a) * w * r) / 2, py = h / 2 + (Math.sin(a) * h * r) / 2;
      if (i) g.lineTo(px, py); else g.moveTo(px, py);
    }
    g.closePath();
  } else if (l.kind === "bubble") {
    // A rounded box with a tail under it.
    const bh = h * 0.78, r = Math.min(l.radius || Math.min(w, bh) * 0.2, w / 2, bh / 2), tx = Math.max(r + 4, Math.min(w - r - 4, (l.tail ?? 0.25) * w)), tw = Math.min(w * 0.12, 40);
    g.moveTo(r, 0); g.lineTo(w - r, 0); g.quadraticCurveTo(w, 0, w, r); g.lineTo(w, bh - r); g.quadraticCurveTo(w, bh, w - r, bh);
    g.lineTo(tx + tw / 2, bh); g.lineTo(tx - tw * 0.6, h); g.lineTo(tx - tw / 2, bh);
    g.lineTo(r, bh); g.quadraticCurveTo(0, bh, 0, bh - r); g.lineTo(0, r); g.quadraticCurveTo(0, 0, r, 0); g.closePath();
  } else if (l.radius && g.roundRect) g.roundRect(0, 0, w, h, Math.min(l.radius, w / 2, h / 2));
  else g.rect(0, 0, w, h);
}

function strokePts(g: G, pts: Pts, w: number, h: number, x0 = 0, y0 = 0) {
  g.beginPath();
  pts.forEach(([px, py], i) => (i ? g.lineTo(x0 + px * w, y0 + py * h) : g.moveTo(x0 + px * w, y0 + py * h)));
  if (pts.length === 1) g.lineTo(x0 + pts[0][0] * w + 0.1, y0 + pts[0][1] * h);
}

function drawLayer(g: G, l: Layer, base: Cv, k: number, tone?: Tone) {
  if (l.hidden) return;
  if (l.kind === "blur") { g.save(); g.globalAlpha = l.op / 100; blurBox(g, l, k); g.restore(); return; }
  if (l.kind === "recolor") { recolorBox(g, l, k); return; }
  g.save();
  g.globalAlpha = l.op / 100;
  if (l.kind === "erase") { g.globalAlpha = 1; cover(g, base, l, tone); g.restore(); return; }
  if (l.kind === "clone") {
    // The picture shifted by (dx, dy), seen only along the stroke (with a soft edge).
    const pad = l.sw, bx = l.x - pad, by = l.y - pad, bw = l.w + 2 * pad, bh = l.h + 2 * pad;
    const c = canvas(Math.max(1, Math.ceil(bw)), Math.max(1, Math.ceil(bh))), cg = ctx(c);
    cg.drawImage(base, -(bx + l.dx), -(by + l.dy));
    cg.globalCompositeOperation = "destination-in";
    cg.filter = `blur(${Math.max(0.5, l.sw * 0.12)}px)`;
    cg.strokeStyle = "#000"; cg.lineWidth = l.sw; cg.lineCap = cg.lineJoin = "round";
    strokePts(cg, l.pts, l.w, l.h, pad, pad); cg.stroke();
    g.drawImage(tone ? tone(c, bx, by) : c, bx, by);
    g.restore(); return;
  }
  if (l.blend && l.blend !== "source-over") g.globalCompositeOperation = l.blend;
  if (l.kind === "text" && l.cover) { g.save(); g.globalAlpha = 1; g.globalCompositeOperation = "source-over"; cover(g, base, l.cover, tone); g.restore(); }
  if (l.kind === "image" && l.hole) { g.save(); g.globalAlpha = 1; g.globalCompositeOperation = "source-over"; cover(g, base, l.hole, tone); g.restore(); }
  const shadow = (on: boolean, s: number) => { if (on) { g.shadowColor = "rgb(0 0 0 / .35)"; g.shadowBlur = s; g.shadowOffsetY = s / 3; } };
  if (isLine(l)) {
    const x2 = l.x + l.w, y2 = l.y + l.h, s = Math.max(10, l.sw * 3.4), len = Math.hypot(l.w, l.h) || 1;
    const cut = (on: boolean) => (on && l.kind === "arrow" ? Math.min(len / 2, s * 0.6) : 0);
    const c1 = cut(l.head === "both"), c2 = cut(l.head !== "none");
    shadow(l.shadow, l.sw * 2);
    g.strokeStyle = g.fillStyle = l.color; g.lineWidth = l.sw; g.lineCap = "round"; if (l.dash) g.setLineDash([l.sw * 3, l.sw * 2]);
    g.beginPath(); g.moveTo(l.x + (l.w / len) * c1, l.y + (l.h / len) * c1); g.lineTo(x2 - (l.w / len) * c2, y2 - (l.h / len) * c2); g.stroke();
    g.setLineDash([]);
    if (l.kind === "arrow") { if (l.head !== "none") arrowHead(g, l.x, l.y, x2, y2, s); if (l.head === "both") arrowHead(g, x2, y2, l.x, l.y, s); }
    g.restore(); return;
  }
  g.translate(l.x + l.w / 2, l.y + l.h / 2); g.rotate((l.rot * Math.PI) / 180); g.translate(-l.w / 2, -l.h / 2);
  if (l.kind === "text") drawText(g, l);
  else if (isShape(l)) {
    shapePath(g, l);
    shadow(l.shadow, Math.max(6, l.sw * 3));
    if (l.fill) { g.fillStyle = l.fill; g.fill(); g.shadowColor = "transparent"; }
    if (l.sw > 0 && l.stroke) { g.strokeStyle = l.stroke; g.lineWidth = l.sw; g.lineJoin = "round"; if (l.dash) g.setLineDash([l.sw * 3, l.sw * 2]); g.stroke(); }
    if (l.label) {
      // The words, wrapped to the shape's width and centred in its body (above a bubble's tail).
      const size = l.lsz ?? Math.max(10, Math.min(l.w, l.h) * 0.18), bodyH = l.kind === "bubble" ? l.h * 0.78 : l.h;
      g.setLineDash([]); g.shadowColor = "transparent";
      g.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`; g.fillStyle = l.lc ?? contrast(l.fill || "#ffffff"); g.textAlign = "center"; g.textBaseline = "middle";
      const ls = l.label.split("\n").flatMap((p) => wrapLine(g, p, Math.max(10, l.w - size * 1.2)));
      const lh = size * 1.25, y0 = bodyH / 2 - ((ls.length - 1) * lh) / 2;
      ls.forEach((line, i) => g.fillText(line, l.w / 2, y0 + i * lh));
    }
  } else if (l.kind === "pen") {
    g.strokeStyle = l.color; g.lineWidth = l.sw; g.lineCap = g.lineJoin = "round";
    if (l.brush === "highlighter") { g.globalAlpha = (l.op / 100) * 0.45; g.globalCompositeOperation = "multiply"; g.lineCap = "square"; }
    else if (l.brush === "marker") g.globalAlpha = (l.op / 100) * 0.8;
    else if (l.brush === "eraser") { g.globalCompositeOperation = "destination-out"; g.strokeStyle = "#000"; }
    strokePts(g, l.pts, l.w, l.h);
    g.stroke();
  } else if (l.kind === "step") {
    const r = l.w / 2;
    g.beginPath(); g.arc(r, r, r, 0, Math.PI * 2); g.fillStyle = l.color; g.shadowColor = "rgb(0 0 0 / .3)"; g.shadowBlur = r / 3; g.shadowOffsetY = r / 8; g.fill();
    g.shadowColor = "transparent"; g.lineWidth = Math.max(1, r / 8); g.strokeStyle = "#fff"; g.stroke();
    g.fillStyle = contrast(l.color); g.font = `700 ${r * (String(l.n).length > 1 ? 0.95 : 1.15)}px system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(String(l.n), r, r * 1.06);
  } else if (l.kind === "icon") {
    if (l.emoji) {
      g.font = `${l.h * 0.86}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(l.emoji, l.w / 2, l.h / 2 + l.h * 0.04);
    } else if (l.node) {
      let p = iconPaths.get(l.node);
      if (!p) iconPaths.set(l.node, (p = iconPath(l.node)));
      g.scale(l.w / 24, l.h / 24);
      if (l.fill) { g.fillStyle = l.fill; g.fill(p); }
      g.strokeStyle = l.color; g.lineWidth = l.sw; g.lineCap = g.lineJoin = "round"; g.stroke(p);
    }
  } else if (l.kind === "image") {
    g.imageSmoothingQuality = "high";
    g.drawImage(l.photo && tone ? tone(l.src, l.x, l.y) : l.src, 0, 0, l.w, l.h);
  }
  g.restore();
}

// White or black, whichever reads on `hex`.
export function contrast(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#111111" : "#ffffff";
}

// The picture and its layers at `k` times the picture's size. `base`: the picture as opened
// (fills come from it); `shown`: what to draw as the picture (adjusted, its background
// changed), at any size; `tone`: the adjustment, for fills and pieces of the picture.
export function render(base: Cv, layers: Layer[], k = 1, opts: { shown?: Cv; tone?: Tone } = {}): Cv {
  const out = canvas(Math.max(1, Math.round(base.width * k)), Math.max(1, Math.round(base.height * k))), g = ctx(out);
  g.imageSmoothingQuality = "high";
  g.drawImage(opts.shown ?? base, 0, 0, out.width, out.height);
  g.scale(k, k);
  for (const l of layers) drawLayer(g, l, base, k, opts.tone);
  return out;
}

// ---------- finding layers under the pointer ----------

// The point in the layer's own unturned frame.
export function local(l: Layer, px: number, py: number): [number, number] {
  if (!l.rot || !turns(l)) return [px, py];
  const cx = l.x + l.w / 2, cy = l.y + l.h / 2, a = (-l.rot * Math.PI) / 180, dx = px - cx, dy = py - cy;
  return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)];
}

export function hit(layers: Layer[], px: number, py: number, tol: number): Layer | null {
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    // Colour changes and spotlights cover what they change, often the whole picture: they're picked from the list.
    if (l.hidden || l.kind === "recolor" || (l.kind === "blur" && l.mode === "spot")) continue;
    if (isLine(l)) {
      const len2 = l.w * l.w + l.h * l.h || 1, t = Math.max(0, Math.min(1, ((px - l.x) * l.w + (py - l.y) * l.h) / len2));
      if (Math.hypot(px - (l.x + t * l.w), py - (l.y + t * l.h)) <= l.sw / 2 + tol) return l;
      continue;
    }
    const [x, y] = local(l, px, py);
    if (x >= l.x - tol && x <= l.x + l.w + tol && y >= l.y - tol && y <= l.y + l.h + tol) return l;
  }
  return null;
}
