// The Screenshot & Image Editor's document: a picture with layers on top (text, shapes,
// arrows, pen, blur, erase, numbered steps, pictures, colour changes), drawn in the
// picture's own pixels. A part of the picture lifted out is a picture layer whose old
// place (`hole`) is filled from around it, so it can move, grow, turn or go back.
// Text already in the picture is read on this device (readLines) and can be retyped:
// its old place is filled from the pixels around it, and the new words are drawn
// in the same size, weight and colour.
import { canvas, ctx, type Cv, type G } from "./img";

export type Box = { x: number; y: number; w: number; h: number };
type Common = Box & { id: string; rot: number; op: number; hidden?: boolean; locked?: boolean };
export type Align = "left" | "center" | "right";
// `fit`: "auto" grows with the words (lines break only where typed), "box" wraps inside the width.
// `cover`: the place of the original words, filled from around it ("auto") or with one colour.
export type TextL = Common & {
  kind: "text"; text: string; font: string; family: string; size: number; bold: boolean; italic: boolean; under: boolean; strike: boolean;
  color: string; bg: string; align: Align; lh: number; ls: number; outline: string; ow: number; shadow: boolean; fit: "auto" | "box";
  cover?: Box & { fill: string };
};
export type ShapeL = Common & { kind: "rect" | "ellipse"; stroke: string; fill: string; sw: number; radius: number; dash: boolean; shadow: boolean };
// A line runs from (x, y) to (x + w, y + h).
export type LineL = Common & { kind: "arrow" | "line"; color: string; sw: number; head: "end" | "both" | "none"; dash: boolean; shadow: boolean };
// Points as fractions of the box, so resizing the box resizes the stroke.
export type PenL = Common & { kind: "pen"; pts: [number, number][]; color: string; sw: number; marker: boolean };
export type BlurL = Common & { kind: "blur"; mode: "pixel" | "blur" | "solid"; amt: number; color: string };
export type EraseL = Common & { kind: "erase"; fill: string; pts?: Pts };
export type StepL = Common & { kind: "step"; n: number; color: string };
// A freehand outline: points as fractions of the box (absent: the whole box).
export type Pts = [number, number][];
// `hole`: where a part of the picture was lifted from, filled from around it ("auto") or with one colour.
export type Hole = Box & { fill: string; pts?: Pts };
export type ImageL = Common & { kind: "image"; src: Cv; hole?: Hole };
// Pixels near `from` (within `tol`, 0–100) turn to `to`, inside the box (and outline).
export type RecolorL = Common & { kind: "recolor"; from: string; to: string; tol: number; pts?: Pts };
export type Layer = TextL | ShapeL | LineL | PenL | BlurL | EraseL | StepL | ImageL | RecolorL;
export type Kind = Layer["kind"];

export const isLine = (l: Layer): l is LineL => l.kind === "arrow" || l.kind === "line";
// Blur, erase, colour changes and steps stay upright.
export const turns = (l: Layer) => !(l.kind === "blur" || l.kind === "erase" || l.kind === "recolor" || l.kind === "step" || isLine(l));
export const newId = () => Math.random().toString(36).slice(2, 10);

// ---------- text ----------

const probe = canvas(1, 1), pg = ctx(probe);
export const fontOf = (t: Pick<TextL, "italic" | "bold" | "size" | "family">) => `${t.italic ? "italic " : ""}${t.bold ? 700 : 400} ${t.size}px ${t.family}`;
const spaced = (g: G, px: number) => { if ("letterSpacing" in g) (g as G & { letterSpacing: string }).letterSpacing = `${px}px`; };

// Ascent and descent of the font's line box, as CSS lays out a line (so the typing box and the drawing agree).
export function metrics(t: Pick<TextL, "italic" | "bold" | "size" | "family">) {
  pg.font = fontOf(t);
  const m = pg.measureText("Hg");
  const asc = m.fontBoundingBoxAscent ?? t.size * 0.905, desc = m.fontBoundingBoxDescent ?? t.size * 0.212;
  return { asc, desc };
}
// Where the first line's baseline sits below the box's top.
export const firstBase = (t: Pick<TextL, "italic" | "bold" | "size" | "family" | "lh">) => { const { asc, desc } = metrics(t), L = t.size * t.lh; return (L - (asc + desc)) / 2 + asc; };

function wrapLine(g: G, text: string, max: number): string[] {
  if (g.measureText(text).width <= max) return [text];
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/(?<=\s)/)) {
    const next = line + word;
    if (g.measureText(next.trimEnd()).width <= max || !line) {
      // A word longer than the box breaks by letters.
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

// The text's box after its words or style changed: width (when it grows with the words) and height.
export function fit(t: TextL): TextL {
  const { lines: ls, widths } = lines(t);
  const w = t.fit === "auto" ? Math.max(t.size * 0.5, ...widths) + Math.max(0, t.ow) : t.w;
  return { ...t, w: Math.ceil(w), h: Math.ceil(Math.max(1, ls.length) * t.size * t.lh) };
}

function drawText(g: G, t: TextL) {
  const { lines: ls, widths } = lines(t), L = t.size * t.lh, b0 = firstBase(t);
  g.font = fontOf(t); spaced(g, t.ls); g.textBaseline = "alphabetic"; g.lineJoin = "round";
  ls.forEach((line, i) => {
    const lw = widths[i], x0 = t.align === "left" ? 0 : t.align === "center" ? (t.w - lw) / 2 : t.w - lw, yb = i * L + b0;
    if (t.bg && line) { g.fillStyle = t.bg; const e = t.size * 0.12; g.fillRect(x0 - e, i * L, lw + 2 * e, L); }
    if (t.shadow) { g.shadowColor = "rgb(0 0 0 / .45)"; g.shadowBlur = t.size * 0.15; g.shadowOffsetY = t.size * 0.06; }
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

const fills = new WeakMap<Cv, Map<string, Cv>>();

// Each pixel inside the box gets a blend of the nearest pixels outside it, left/right and above/below,
// weighted by nearness: flat backgrounds come out flat, gradients stay gradients.
export function fillFrom(src: Cv, b: Box): Cv {
  const x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y));
  const w = Math.max(1, Math.min(src.width - x, Math.ceil(b.x + b.w) - x)), h = Math.max(1, Math.min(src.height - y, Math.ceil(b.y + b.h) - y));
  const key = `${x},${y},${w},${h}`;
  let byBase = fills.get(src);
  if (!byBase) fills.set(src, (byBase = new Map()));
  const hit = byBase.get(key);
  if (hit) return hit;
  const W = src.width, H = src.height, d = ctx(src).getImageData(0, 0, W, H).data;
  // The median of three pixels just outside the edge, so stray bits of letters don't smear in.
  const at = (px: number, py: number, dx: number, dy: number, ch: number) => {
    const v: number[] = [];
    for (let k = 1; k <= 3; k++) { const qx = Math.min(W - 1, Math.max(0, px + dx * k)), qy = Math.min(H - 1, Math.max(0, py + dy * k)); v.push(d[(qy * W + qx) * 4 + ch]); }
    return v.sort((a, b) => a - b)[1];
  };
  const out = canvas(w, h), img = ctx(out).createImageData(w, h), o = img.data;
  const L: number[][] = [], R: number[][] = [], T: number[][] = [], B: number[][] = [];
  for (let j = 0; j < h; j++) { L.push([0, 1, 2, 3].map((c) => at(x, y + j, -1, 0, c))); R.push([0, 1, 2, 3].map((c) => at(x + w - 1, y + j, 1, 0, c))); }
  for (let i = 0; i < w; i++) { T.push([0, 1, 2, 3].map((c) => at(x + i, y, 0, -1, c))); B.push([0, 1, 2, 3].map((c) => at(x + i, y + h - 1, 0, 1, c))); }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const dl = i + 1, dr = w - i, dt = j + 1, db = h - j;
    const wl = 1 / dl, wr = 1 / dr, wt = 1 / dt, wb = 1 / db, sum = wl + wr + wt + wb;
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

function cover(g: G, base: Cv, b: Box & { fill: string; pts?: Pts }) {
  g.save();
  if (b.pts && b.pts.length > 2) { outline(g, b, b.pts); g.clip(); }
  if (b.fill === "auto") { const p = fillFrom(base, b); g.drawImage(p, Math.max(0, Math.floor(b.x)), Math.max(0, Math.floor(b.y))); }
  else { g.fillStyle = b.fill; g.fillRect(b.x, b.y, b.w, b.h); }
  g.restore();
}

// ---------- parts of the picture ----------

// The box round a freehand outline, and the outline as fractions of it.
export function boxOfPts(abs: Pts): { box: Box; pts: Pts } {
  const xs = abs.map((p) => p[0]), ys = abs.map((p) => p[1]), x = Math.min(...xs), y = Math.min(...ys);
  const w = Math.max(1, Math.max(...xs) - x), h = Math.max(1, Math.max(...ys) - y);
  return { box: { x, y, w, h }, pts: abs.map(([px, py]) => [(px - x) / w, (py - y) / h]) };
}

// The pixels of `src` inside the box (and outline), transparent outside the outline.
export function cutOut(src: Cv, b: Box, pts?: Pts): Cv {
  const x = Math.round(b.x), y = Math.round(b.y), w = Math.max(1, Math.round(b.w)), h = Math.max(1, Math.round(b.h));
  const c = canvas(w, h), g = ctx(c);
  if (pts && pts.length > 2) { outline(g, { x: 0, y: 0, w, h }, pts); g.clip(); }
  g.drawImage(src, -x, -y);
  return c;
}

// A picture made to fill the box: cropped to its shape from the middle, then cut to the outline.
export function fitInto(src: Cv, b: Box, pts?: Pts): Cv {
  const w = Math.max(1, Math.round(b.w)), h = Math.max(1, Math.round(b.h)), c = canvas(w, h), g = ctx(c);
  if (pts && pts.length > 2) { outline(g, { x: 0, y: 0, w, h }, pts); g.clip(); }
  const k = Math.max(w / src.width, h / src.height), sw = src.width * k, sh = src.height * k;
  g.imageSmoothingQuality = "high";
  g.drawImage(src, (w - sw) / 2, (h - sh) / 2, sw, sh);
  return c;
}

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
const rgbOf = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);

// Colours close to `from` move by the difference to `to`: a flat button turns exactly, and
// the soft edge of its letters turns in part, so the words stay sharp. Near the limit of
// the tolerance the change fades out.
function recolorBox(g: G, l: RecolorL, k: number) {
  const x = Math.max(0, Math.floor(l.x * k)), y = Math.max(0, Math.floor(l.y * k));
  const w = Math.min(g.canvas.width - x, Math.ceil(l.w * k)), h = Math.min(g.canvas.height - y, Math.ceil(l.h * k));
  if (w < 1 || h < 1) return;
  const img = g.getImageData(x, y, w, h), d = img.data;
  let mask: Uint8ClampedArray | null = null;
  if (l.pts && l.pts.length > 2) {
    const m = canvas(w, h), mg = ctx(m);
    mg.fillStyle = "#000"; outline(mg, { x: l.x * k - x, y: l.y * k - y, w: l.w * k, h: l.h * k }, l.pts); mg.fill();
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
export function colourAt(c: HTMLCanvasElement, x: number, y: number): string {
  const g = c.getContext("2d");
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
  if (l.mode === "solid") { g.fillStyle = l.color; g.fillRect(x, y, w, h); }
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
function boxBlur3(d: Uint8ClampedArray, w: number, h: number, r: number) {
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

function drawLayer(g: G, l: Layer, base: Cv, k: number, editing?: string) {
  if (l.hidden) return;
  if (l.kind === "blur") { g.globalAlpha = l.op / 100; blurBox(g, l, k); g.globalAlpha = 1; return; }
  if (l.kind === "recolor") { recolorBox(g, l, k); return; }
  g.save();
  g.globalAlpha = l.op / 100;
  if (l.kind === "erase") { g.globalAlpha = 1; cover(g, base, { ...l, fill: l.fill }); g.restore(); return; }
  if (l.kind === "text" && l.cover) { g.save(); g.globalAlpha = 1; cover(g, base, l.cover); g.restore(); }
  if (l.kind === "image" && l.hole) { g.save(); g.globalAlpha = 1; cover(g, base, l.hole); g.restore(); }
  const shadow = (on: boolean, s: number) => { if (on) { g.shadowColor = "rgb(0 0 0 / .35)"; g.shadowBlur = s; g.shadowOffsetY = s / 3; } };
  if (isLine(l)) {
    const x2 = l.x + l.w, y2 = l.y + l.h, s = Math.max(10, l.sw * 3.4), len = Math.hypot(l.w, l.h) || 1;
    // The line stops inside each head so its square end doesn't poke past the point.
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
  if (l.kind === "text") { if (editing !== l.id) drawText(g, l); }
  else if (l.kind === "rect" || l.kind === "ellipse") {
    g.beginPath();
    if (l.kind === "ellipse") g.ellipse(l.w / 2, l.h / 2, Math.max(0.5, l.w / 2), Math.max(0.5, l.h / 2), 0, 0, Math.PI * 2);
    else if (l.radius && g.roundRect) g.roundRect(0, 0, l.w, l.h, Math.min(l.radius, l.w / 2, l.h / 2));
    else g.rect(0, 0, l.w, l.h);
    shadow(l.shadow, Math.max(6, l.sw * 3));
    if (l.fill) { g.fillStyle = l.fill; g.fill(); g.shadowColor = "transparent"; }
    if (l.sw > 0 && l.stroke) { g.strokeStyle = l.stroke; g.lineWidth = l.sw; g.lineJoin = "round"; if (l.dash) g.setLineDash([l.sw * 3, l.sw * 2]); g.stroke(); }
  } else if (l.kind === "pen") {
    g.strokeStyle = l.color; g.lineWidth = l.sw; g.lineCap = g.lineJoin = "round";
    if (l.marker) { g.globalAlpha = (l.op / 100) * 0.45; g.globalCompositeOperation = "multiply"; g.lineCap = "square"; }
    g.beginPath();
    l.pts.forEach(([px, py], i) => (i ? g.lineTo(px * l.w, py * l.h) : g.moveTo(px * l.w, py * l.h)));
    if (l.pts.length === 1) g.lineTo(l.pts[0][0] * l.w + 0.1, l.pts[0][1] * l.h);
    g.stroke();
  } else if (l.kind === "step") {
    const r = l.w / 2;
    g.beginPath(); g.arc(r, r, r, 0, Math.PI * 2); g.fillStyle = l.color; g.shadowColor = "rgb(0 0 0 / .3)"; g.shadowBlur = r / 3; g.shadowOffsetY = r / 8; g.fill();
    g.shadowColor = "transparent"; g.lineWidth = Math.max(1, r / 8); g.strokeStyle = "#fff"; g.stroke();
    g.fillStyle = contrast(l.color); g.font = `700 ${r * (String(l.n).length > 1 ? 0.95 : 1.15)}px system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(String(l.n), r, r * 1.06);
  } else if (l.kind === "image") g.drawImage(l.src, 0, 0, l.w, l.h);
  g.restore();
}

// White or black, whichever reads on `hex`.
export function contrast(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#111111" : "#ffffff";
}

// The picture and its layers at `k` times the picture's size. `editing`: a text whose words are being typed (drawn by the typing box).
export function render(base: Cv, layers: Layer[], k = 1, editing?: string): Cv {
  const out = canvas(Math.max(1, Math.round(base.width * k)), Math.max(1, Math.round(base.height * k))), g = ctx(out);
  g.imageSmoothingQuality = "high";
  g.drawImage(base, 0, 0, out.width, out.height);
  g.scale(k, k);
  for (const l of layers) drawLayer(g, l, base, k, editing);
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
    // A colour change covers what it changes, often the whole picture: it is picked from the list.
    if (l.hidden || l.kind === "recolor") continue;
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

// ---------- reading the words already in the picture ----------

export type Found = Box & { id: string; text: string; base: number; size: number; ink: string; paper: string; bold: boolean };

export async function readLines(src: Cv, lang: string, signal?: AbortSignal): Promise<Found[]> {
  const [{ engine, readPage }, { grayOf }] = await Promise.all([import("@/lib/pdf/ocr"), import("@/lib/pdf/ocrprep")]);
  // Small screenshots read better enlarged (letters 20–30 px tall suit Tesseract); huge ones are capped.
  const px = src.width * src.height, k = px < 4e6 ? 2 : Math.min(1, Math.sqrt(25e6 / px));
  const big = canvas(Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k))), bg = ctx(big);
  bg.fillStyle = "#fff"; bg.fillRect(0, 0, big.width, big.height); bg.imageSmoothingQuality = "high"; bg.drawImage(src, 0, 0, big.width, big.height);
  const { recognise, stop } = await engine.create(lang, 1, signal);
  let read;
  try { read = await readPage(recognise, lightPaper(grayOf(bg.getImageData(0, 0, big.width, big.height)))); }
  finally { await stop(); big.width = big.height = 0; }
  if (read.turns) return [];
  const W = src.width, H = src.height, d = ctx(src).getImageData(0, 0, W, H).data;
  const byLine = new Map<number, typeof read.words>();
  for (const w of read.words) byLine.set(w.line, [...(byLine.get(w.line) ?? []), w]);
  const out: Found[] = [];
  for (const words of byLine.values()) {
    // Corners: baseline start, baseline end, top of the start, in the enlarged picture.
    const x0 = Math.min(...words.map((w) => w.corners[0][0])) / k, x1 = Math.max(...words.map((w) => w.corners[1][0])) / k;
    const top = Math.min(...words.map((w) => w.corners[2][1])) / k, base = Math.max(...words.map((w) => (w.corners[0][1] + w.corners[1][1]) / 2)) / k;
    const rise = base - top;
    if (rise < 3 || x1 <= x0) continue;
    const size = rise / 0.72, pad = Math.max(1, size * 0.08);
    const b = { x: Math.max(0, x0 - pad), y: Math.max(0, top - pad), w: 0, h: 0 };
    b.w = Math.min(W, x1 + pad) - b.x; b.h = Math.min(H, base + size * 0.24 + pad) - b.y;
    const { ink, paper, bold } = look(d, W, H, b, size);
    out.push({ ...b, id: newId(), text: words.map((w) => w.text).join(" "), base, size: Math.round(size * 2) / 2, ink, paper, bold });
  }
  return out.sort((a, c) => a.y - c.y || a.x - c.x);
}

// Screenshots put light words on dark bars, buttons and dark themes; the reader (made for
// scans: dark ink on light paper) takes a dark bar for ink and loses the words in it. Where
// the surroundings are dark (the mean over about two letters' height), the picture is
// turned negative, so every word reaches it dark on light. Dark words on light stay.
function lightPaper(g: { w: number; h: number; data: Uint8Array }) {
  const { w, h, data } = g, R = 24, sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += data[y * w + x]; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row; } }
  const flip = new Uint8Array(w * h);
  let any = false;
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - R), yb = Math.min(h, y + R + 1);
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - R), xb = Math.min(w, x + R + 1);
      const mean = (sum[yb * (w + 1) + xb] - sum[ya * (w + 1) + xb] - sum[yb * (w + 1) + xa] + sum[ya * (w + 1) + xa]) / ((yb - ya) * (xb - xa));
      if (mean < 100) { flip[y * w + x] = 1; any = true; }
    }
  }
  if (!any) return g;
  const out = new Uint8Array(data);
  for (let i = 0; i < out.length; i++) if (flip[i]) out[i] = 255 - out[i];
  return { w, h, data: out };
}

// The paper: the middle colour along the box's edge. The ink: the pixels farthest from it.
// Bold: the strokes are thick for the letter size. Regular sans faces measure about 0.08 of the size and
// bold 0.11; small letters (hinted to whole pixels) and light letters on dark (drawn heavier) run thicker.
const lum = (p: number[]) => 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2];
function look(d: Uint8ClampedArray, W: number, H: number, b: Box, size: number) {
  const x0 = Math.floor(b.x), y0 = Math.floor(b.y), x1 = Math.min(W - 1, Math.ceil(b.x + b.w)), y1 = Math.min(H - 1, Math.ceil(b.y + b.h));
  const px = (x: number, y: number) => { const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };
  const edge: number[][] = [];
  for (let x = x0; x <= x1; x++) edge.push(px(x, y0), px(x, y1));
  for (let y = y0; y <= y1; y++) edge.push(px(x0, y), px(x1, y));
  const mid = (ch: number) => edge.map((p) => p[ch]).sort((a, c) => a - c)[edge.length >> 1];
  const paper = [mid(0), mid(1), mid(2)];
  const dist = (p: number[]) => Math.hypot(p[0] - paper[0], p[1] - paper[1], p[2] - paper[2]);
  const inside: [number, number[]][] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const p = px(x, y); inside.push([dist(p), p]); }
  inside.sort((a, c) => c[0] - a[0]);
  const far = inside.slice(0, Math.max(1, Math.round(inside.length * 0.06)));
  const ink = [0, 1, 2].map((ch) => far.reduce((s, f) => s + f[1][ch], 0) / far.length);
  // Strokes: runs of ink along each row, half way between paper and ink.
  // Stroke width = 2 × ink area ÷ ink edges (a stroke of width w and length L has area wL and
  // edges 2L). Each pixel counts by how much ink it holds, so smoothing doesn't change the answer.
  const full = dist(ink) || 1, w = x1 - x0 + 1;
  const k = new Float32Array(w * (y1 - y0 + 1));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) k[(y - y0) * w + x - x0] = Math.min(1, dist(px(x, y)) / full);
  let area = 0, edges = 0;
  for (let i = 0; i < k.length; i++) {
    area += k[i];
    const on = k[i] > 0.5;
    if (i % w && on !== k[i - 1] > 0.5) edges++;
    if (i >= w && on !== k[i - w] > 0.5) edges++;
  }
  const stroke = edges ? (2 * area) / edges : 0;
  return { ink: hex(ink[0], ink[1], ink[2]), paper: hex(paper[0], paper[1], paper[2]), bold: stroke / size > 0.088 + 0.2 / size + (lum(ink) > lum(paper) ? 0.008 : 0) };
}
