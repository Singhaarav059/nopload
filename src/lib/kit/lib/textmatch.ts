// Text already in a picture, for the image editor: read on this device (Tesseract, via
// lib/pdf/ocr), then each line matched so its replacement looks like the original —
// the closest font, weight and slant (every candidate drawn over the line and scored
// against its letters), the size and baseline from the letters' own top and bottom, the
// spacing from their width, the colour from their cores, the turn from the baseline —
// and a mask of just the letters, so only they are filled (fills.ts) when it changes.
import { canvas, ctx, type Cv } from "./img";
import { CARD_FONTS, MORE_FONTS, familyOf, installed } from "./editfonts";
import type { LineBox } from "./textfind";
import { fillFrom, hex, newId, type Box, type TextL } from "./layers";

// `parts`: the line's own letters' boxes [x0, y0, x1, y1] (textfind.ts), when known: the look is
// matched, and the old letters covered, there only, never on a neighbouring line's.
// A turned line (`angle`, degrees clockwise) has its box, letters and baseline as they'd be turned
// upright about the middle of the box.
export type Found = Box & { id: string; text: string; base: number; size: number; ink: string; paper: string; bold: boolean; angle: number; parts?: [number, number, number, number][] };

// Each line found first (textfind.ts: every line, light on dark as well as dark on light, the
// same lines every time), then read on its own, cut out clean and enlarged, as one line of text.
// A line the reader can't make out at first is read again as raw text; turned lines are turned
// upright first. A picture where no line is found (a photo of a page) is read as a whole page.
export async function readLines(src: Cv, lang: string, signal?: AbortSignal): Promise<Found[]> {
  const W = src.width, H = src.height, d = ctx(src).getImageData(0, 0, W, H).data;
  const { readEachLine } = await import("./textread");
  const read = await readEachLine(d, W, H, lang, signal, true);
  if (!read.length) return readWhole(src, lang, signal);
  const out: Found[] = [];
  read.forEach(({ line: l, text }) => {
    // The box: the letters as found (descenders included, nothing of the next line), a little room round them.
    const rise = Math.max(3, l.base - l.top), size = rise / 0.72, pad = Math.max(1, size * 0.08);
    const b = { x: Math.max(0, l.x - pad), y: Math.max(0, Math.max(l.top - size * 0.12, l.y) - pad), w: 0, h: 0 };
    b.w = Math.min(W, l.x + l.w + pad) - b.x;
    b.h = Math.min(H, Math.max(l.base + 1, Math.min(l.y + l.h, l.base + size * 0.3)) + pad) - b.y;
    const turned = l.angle ? onItsOwnMiddle(l, size, pad) : null;
    const f: Found = { ...b, id: newId(), text, base: l.base, size: Math.round(size * 2) / 2, ink: "", paper: "", bold: false, angle: 0, parts: l.parts, ...turned };
    if (turned) {
      const c = straight(src, f, 2);
      Object.assign(f, look(ctx(c.c).getImageData(0, 0, c.w, c.h).data, c.w, c.h, { x: 2, y: 2, w: f.w - 1, h: f.h - 1 }, size));
    } else Object.assign(f, look(d, W, H, b, size));
    out.push(f);
  });
  return out.sort((a, c) => a.y - c.y || a.x - c.x);
}

// A turned line's box with room round it, like an upright one's. The room isn't even (more below),
// so the box's middle moves, and what it's turned about with it: everything is moved to match.
function onItsOwnMiddle(l: LineBox, size: number, pad: number) {
  const y0 = Math.max(l.top - size * 0.12, l.y) - pad, y1 = Math.max(l.base + 1, Math.min(l.y + l.h, l.base + size * 0.3)) + pad;
  const off = (y0 + y1) / 2 - (l.y + l.h / 2), a = (l.angle! * Math.PI) / 180, dx = -off * Math.sin(a), dy = off * Math.cos(a) - off;
  return {
    x: l.x - pad + dx, y: y0 + dy, w: l.w + 2 * pad, h: y1 - y0, base: l.base + dy, angle: l.angle!,
    parts: l.parts.map(([p, q, r, s]) => [p + dx, q + dy, r + dx, s + dy] as [number, number, number, number]),
  };
}

// Whether a point of the picture is in a line's box, turned or not; and how far along it.
export function alongFound(f: Found, x: number, y: number): number | null {
  const a = (f.angle * Math.PI) / 180, dx = x - f.x - f.w / 2, dy = y - f.y - f.h / 2;
  const u = dx * Math.cos(a) + dy * Math.sin(a) + f.w / 2, v = dy * Math.cos(a) - dx * Math.sin(a) + f.h / 2;
  return u >= 0 && u <= f.w && v >= 0 && v <= f.h ? u / Math.max(1, f.w) : null;
}

// The whole picture read as a page (photos of documents): Tesseract finds the lines.
async function readWhole(src: Cv, lang: string, signal?: AbortSignal): Promise<Found[]> {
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
  // A line of text across a wide gap (a label and its figure, columns) is two pieces, each edited on its own.
  const pieces: (typeof read.words)[] = [];
  for (const line of byLine.values()) {
    const ws = [...line].sort((a, c) => a.corners[0][0] - c.corners[0][0]);
    if (!ws.length) continue;
    const rise0 = Math.max(...ws.map((w) => (w.corners[0][1] + w.corners[1][1]) / 2 - w.corners[2][1]));
    let cur = [ws[0]];
    for (let i = 1; i < ws.length; i++) {
      if (ws[i].corners[0][0] - ws[i - 1].corners[1][0] > rise0 * 1.2) { pieces.push(cur); cur = []; }
      cur.push(ws[i]);
    }
    pieces.push(cur);
  }
  for (const words of pieces) {
    // Corners: baseline start, baseline end, top of the start, in the enlarged picture.
    const x0 = Math.min(...words.map((w) => w.corners[0][0])) / k, x1 = Math.max(...words.map((w) => w.corners[1][0])) / k;
    const top = Math.min(...words.map((w) => w.corners[2][1])) / k, base = Math.max(...words.map((w) => (w.corners[0][1] + w.corners[1][1]) / 2)) / k;
    const first = words[0].corners[0], last = words[words.length - 1].corners[1];
    const angle = words.length && last[0] - first[0] > 4 ? (Math.atan2(last[1] - first[1], last[0] - first[0]) * 180) / Math.PI : 0;
    const rise = base - top;
    if (rise < 3 || x1 <= x0) continue;
    const size = rise / 0.72, pad = Math.max(1, size * 0.08);
    const b = { x: Math.max(0, x0 - pad), y: Math.max(0, top - pad), w: 0, h: 0 };
    b.w = Math.min(W, x1 + pad) - b.x; b.h = Math.min(H, base + size * 0.24 + pad) - b.y;
    const { ink, paper, bold } = look(d, W, H, b, size);
    out.push({ ...b, id: newId(), text: words.map((w) => w.text).join(" "), base, size: Math.round(size * 2) / 2, ink, paper, bold, angle: Math.abs(angle) < 0.4 ? 0 : angle });
  }
  return out.sort((a, c) => a.y - c.y || a.x - c.x);
}

// Screenshots put light words on dark bars, buttons and dark themes; the reader (made for
// scans: dark ink on light paper) takes a dark bar for ink and loses the words in it. Where
// the surroundings are dark, the picture is turned negative, so every word reaches it dark on light.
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
// Bold: the strokes are thick for the letter size.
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

// ---------- matching a line's look ----------

// The fonts a line is tried in: the served ones that suit body text, and the device's own
// common ones that are really there.
type Cand = { key: string; family: string };
let candP: Promise<Cand[]> | null = null;
function candidates(): Promise<Cand[]> {
  return (candP ??= (async () => {
    const served = CARD_FONTS.map(([k]) => k).filter((k) => ["arimo", "carlito", "tinos", "caladea", "cousine"].includes(k));
    const out: Cand[] = [];
    for (const k of served) {
      const family = await familyOf(k, "Aa", 400);
      await familyOf(k, "Aa", 700);
      out.push({ key: k, family });
    }
    for (const [k, , css] of MORE_FONTS) {
      if (k === "site-mono" || k === "sys-comic" || k === "sys-impact") continue;
      const family = await familyOf(k, "Aa", 400);
      if (k.startsWith("sys-") && !installed(family)) continue;
      out.push({ key: k, family: css.startsWith("var:") ? family : family });
    }
    return out;
  })());
}

export type Match = {
  font: string; family: string; size: number; weight: number; italic: boolean; ls: number; color: string;
  // The text's origin (left end of its baseline) in the picture, and its turn in degrees.
  ox: number; oy: number; rot: number;
  // Just the letters (grown a little), alpha over `maskBox`.
  mask: Cv; maskBox: Box; score: number;
};

// The line's pixels straightened: the crop around `f`, turned by −angle about its middle.
function straight(src: Cv, f: Found, pad: number) {
  const w = Math.ceil(f.w + 2 * pad), h = Math.ceil(f.h + 2 * pad);
  const c = canvas(w, h), g = ctx(c);
  if (!f.angle) {
    // Not turned: whole pixels, so nothing is resampled.
    const x0 = Math.floor(f.x - pad), y0 = Math.floor(f.y - pad);
    g.drawImage(src, -x0, -y0);
    return { c, w, h, back: (x: number, y: number): [number, number] => [x + x0, y + y0] };
  }
  const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
  const a = (-f.angle * Math.PI) / 180;
  g.translate(w / 2, h / 2); g.rotate(a); g.translate(-cx, -cy);
  g.drawImage(src, 0, 0);
  // Back to the picture: a point in this crop to the picture's pixels.
  const back = (x: number, y: number): [number, number] => {
    const dx = x - w / 2, dy = y - h / 2, b = -a;
    return [cx + dx * Math.cos(b) - dy * Math.sin(b), cy + dx * Math.sin(b) + dy * Math.cos(b)];
  };
  return { c, w, h, back };
}

const extents = (m: Float32Array, w: number, h: number, t: number, x0 = 0, y0 = 0, x1 = w - 1, y1 = h - 1) => {
  let l = w, r = -1, top = h, bot = -1;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (m[y * w + x] > t) { if (x < l) l = x; if (x > r) r = x; if (y < top) top = y; if (y > bot) bot = y; }
  return r < 0 ? null : { l, r, top, bot };
};

export async function matchLine(src: Cv, f: Found): Promise<Match> {
  const text = f.text.trim();
  const pad = Math.max(3, Math.round(f.size * 0.25));
  const { c, w, h, back } = straight(src, f, pad);
  const d = ctx(c).getImageData(0, 0, w, h).data;
  // The background under the letters, guessed from round the line's box.
  const inner = { x: pad, y: pad, w: Math.max(1, w - 2 * pad), h: Math.max(1, h - 2 * pad) };
  const bgc = canvas(w, h), bgg = ctx(bgc);
  bgg.drawImage(c, 0, 0);
  bgg.drawImage(fillFrom(c, inner), inner.x, inner.y);
  const bgd = bgg.getImageData(0, 0, w, h).data;
  // How much of each pixel is ink: 0 the background, 1 the ink's colour.
  const ink0 = [1, 3, 5].map((i) => parseInt(f.ink.slice(i, i + 2), 16));
  const k = new Float32Array(w * h), dist = new Float32Array(w * h), strong: number[] = [];
  for (let i = 0; i < w * h; i++) {
    dist[i] = Math.hypot(d[i * 4] - bgd[i * 4], d[i * 4 + 1] - bgd[i * 4 + 1], d[i * 4 + 2] - bgd[i * 4 + 2]);
    if (dist[i] > 24) strong.push(dist[i]);
  }
  // Full ink is how far the letters' solid middles are from the background: the reader's ink
  // colour is an average that takes in the soft edges, and measuring against it alone makes
  // every edge pixel count as solid, so thin grey letters look bold.
  strong.sort((a, b) => a - b);
  const solid = strong.length > 8 ? strong[Math.floor(strong.length * 0.9)] : 0;
  for (let i = 0; i < w * h; i++) {
    const full = Math.max(solid, Math.hypot(ink0[0] - bgd[i * 4], ink0[1] - bgd[i * 4 + 1], ink0[2] - bgd[i * 4 + 2])) || 1;
    k[i] = Math.min(1, dist[i] / full);
  }
  // Only this line's letters count: a line just below or above reaching into the crop doesn't
  // make the letters look taller, and isn't filled over when the line changes.
  let own: Uint8Array | null = null;
  if (f.parts?.length) {
    const g = Math.max(1, Math.round(f.size * 0.06)), [ox, oy] = f.angle ? [f.x + f.w / 2 - w / 2, f.y + f.h / 2 - h / 2] : back(0, 0);
    own = new Uint8Array(w * h);
    for (const [a, b, c, e] of f.parts)
      for (let y = Math.max(0, Math.round(b - g - oy)); y <= Math.min(h - 1, e + g - oy); y++)
        for (let x = Math.max(0, Math.round(a - g - ox)); x <= Math.min(w - 1, c + g - ox); x++) own[y * w + x] = 1;
    for (let i = 0; i < w * h; i++) if (!own[i]) k[i] = 0;
  }
  // The letters' own extent, inside the reader's box.
  const e = extents(k, w, h, 0.42, inner.x, inner.y, inner.x + inner.w - 1, inner.y + inner.h - 1) ?? { l: inner.x, r: inner.x + inner.w - 1, top: inner.y, bot: inner.y + inner.h - 1 };
  const inkW = e.r - e.l + 1, inkH = e.bot - e.top + 1, n = [...text].length;

  const cands = await candidates();
  const r = canvas(w, h), rg = ctx(r);
  const spacedG = (px: number) => { if ("letterSpacing" in rg) (rg as typeof rg & { letterSpacing: string }).letterSpacing = `${px}px`; };
  // Draws `text` so its letters' extent sits on the original's; returns where and how well.
  const tryOne = (cand: Cand, weight: number, italic: boolean) => {
    const font = (s: number) => `${italic ? "italic " : ""}${weight} ${s}px ${cand.family}`;
    let size = f.size, ls = 0;
    let ex: ReturnType<typeof extents> = null;
    let alpha: Float32Array | null = null;
    const draw = (ox: number, oy: number) => {
      rg.setTransform(1, 0, 0, 1, 0, 0); rg.clearRect(0, 0, w, h);
      rg.font = font(size); spacedG(ls); rg.fillStyle = "#000"; rg.textBaseline = "alphabetic";
      rg.fillText(text, ox, oy);
      const a = rg.getImageData(0, 0, w, h).data, m = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) m[i] = a[i * 4 + 3] / 255;
      return m;
    };
    // Two rounds: measure as drawn, then correct size and spacing to the original's extent.
    let ox = e.l, oy = e.bot;
    for (let round = 0; round < 3; round++) {
      rg.font = font(size); spacedG(ls);
      const mt = rg.measureText(text);
      ox = e.l + (mt.actualBoundingBoxLeft || 0);
      oy = e.top + (mt.actualBoundingBoxAscent || size * 0.7);
      alpha = draw(ox, oy);
      ex = extents(alpha, w, h, 0.42);
      if (!ex) return null;
      const hNow = ex.bot - ex.top + 1, wNow = ex.r - ex.l + 1;
      if (round < 2) {
        size *= inkH / Math.max(1, hNow);
        // The size changed the width too: spacing makes up the rest.
        const wAt = wNow * (inkH / Math.max(1, hNow)) - ls * (n - 1);
        ls = n > 1 ? (inkW - wAt) / (n - 1) : 0;
        ls = Math.max(-size * 0.12, Math.min(size * 0.35, ls));
      }
    }
    if (!alpha || !ex) return null;
    // Shift so the drawn extent sits exactly on the original's.
    const sx = e.l - ex.l, sy = e.top - ex.top;
    if (sx || sy) { ox += sx; oy += sy; alpha = draw(ox, oy); }
    let inter = 0, uni = 0;
    for (let i = 0; i < w * h; i++) { const a = alpha[i], b = k[i] > 0.12 ? k[i] : 0; inter += Math.min(a, b); uni += Math.max(a, b); }
    // Spacing far from the font's own is a sign it's the wrong font.
    const penalty = Math.min(0.15, Math.abs(ls) / size);
    // Overlap favours thick strokes a little (a thin stroke half a pixel off loses more), so the
    // stroke-thickness reading of the line (`f.bold`) has a say too.
    const against = f.bold !== weight >= 600 ? 0.05 : 0;
    return { cand, weight, italic, size, ls, ox, oy, alpha, score: uni ? inter / uni - penalty - against : 0 };
  };
  let best: NonNullable<ReturnType<typeof tryOne>> | null = null;
  for (const cand of cands) for (const weight of [400, 700]) {
    const one = tryOne(cand, weight, false);
    if (one && (!best || one.score > best.score)) best = one;  }
  if (best) {
    // Slanted and in-between weights, for the best family only.
    for (const weight of [300, 500, 600, 800]) {
      const one = tryOne(best.cand, weight, false);
      if (one && one.score > best.score + 0.005) best = one;
    }
    const slanted = tryOne(best.cand, best.weight, true);
    if (slanted && slanted.score > best.score + 0.01) best = slanted;
  }
  const fam = best?.cand ?? { key: "arimo", family: await familyOf("arimo", text, 400) };
  // The colour: the original's pixels where the drawn letters are solid and the ink is strong.
  let cr = 0, cg = 0, cb = 0, cn = 0;
  if (best) for (let i = 0; i < w * h; i++) if (best.alpha[i] > 0.85 && k[i] > 0.7) { cr += d[i * 4]; cg += d[i * 4 + 1]; cb += d[i * 4 + 2]; cn++; }
  const color = cn > 3 ? hex(cr / cn, cg / cn, cb / cn) : f.ink;
  // The letters to fill: ink or drawn letter, grown by a little.
  const grow = Math.max(1, Math.round((best?.size ?? f.size) * 0.07));
  let m = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const x = i % w, y = (i - x) / w;
    const inBox = x >= inner.x - 1 && x <= inner.x + inner.w && y >= inner.y - 1 && y <= inner.y + inner.h;
    if (inBox && (!own || own[i]) && (k[i] > 0.1 || (best && best.alpha[i] > 0.05))) m[i] = 1;
  }
  for (let g = 0; g < grow; g++) {
    const o = new Uint8Array(m);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (!m[i] && (m[i - 1] || m[i + 1] || m[i - w] || m[i + w])) o[i] = 1; }
    m = o;
  }
  const straightMask = canvas(w, h), sg = ctx(straightMask), md = sg.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { md.data[i * 4] = md.data[i * 4 + 1] = md.data[i * 4 + 2] = 255; md.data[i * 4 + 3] = m[i] ? 255 : 0; }
  sg.putImageData(md, 0, 0);
  // The mask in the picture's frame: turned back, over the box round the turned crop.
  const corners = [back(0, 0), back(w, 0), back(0, h), back(w, h)];
  const bx = Math.floor(Math.min(...corners.map((p) => p[0]))), by = Math.floor(Math.min(...corners.map((p) => p[1])));
  const bw = Math.ceil(Math.max(...corners.map((p) => p[0]))) - bx, bh = Math.ceil(Math.max(...corners.map((p) => p[1]))) - by;
  let mask = straightMask;
  if (f.angle) {
    mask = canvas(bw, bh);
    const mg = ctx(mask);
    const [ox0, oy0] = back(0, 0);
    mg.translate(ox0 - bx, oy0 - by); mg.rotate((f.angle * Math.PI) / 180);
    mg.drawImage(straightMask, 0, 0);
  }
  const [ox, oy] = back(best?.ox ?? e.l, best?.oy ?? e.bot);
  return {
    font: fam.key, family: fam.family, size: Math.round((best?.size ?? f.size) * 10) / 10, weight: best?.weight ?? (f.bold ? 700 : 400), italic: best?.italic ?? false,
    ls: Math.round((best?.ls ?? 0) * 100) / 100, color, ox, oy, rot: f.angle,
    mask, maskBox: f.angle ? { x: bx, y: by, w: bw, h: bh } : { x: back(0, 0)[0], y: back(0, 0)[1], w, h }, score: best?.score ?? 0,
  };
}

// A text layer that draws `text` the way the matched line looks, its old letters covered.
export function textFromMatch(m: Match, text: string, firstBase: (t: TextL) => number, fit: (t: TextL) => TextL): TextL {
  let t: TextL = {
    kind: "text", id: newId(), text, font: m.font, family: m.family, size: m.size, weight: m.weight, italic: m.italic, under: false, strike: false,
    color: m.color, bg: "", align: "left", lh: 1.2, ls: Math.max(-0.06 * m.size, Math.min(0.12 * m.size, m.ls)), outline: "", ow: 0, shadow: false, fit: "auto", rot: 0, op: 100, x: 0, y: 0, w: 0, h: 0,
    cover: { ...m.maskBox, fill: "auto", mask: m.mask },
  };
  // What the picture's own text looked like, to come back to after trying another style.
  t.look = { font: t.font, family: t.family, size: t.size, weight: t.weight, italic: t.italic, color: t.color, ls: t.ls };
  t = fit(t);
  // The origin is the box's left end of the first baseline; turned, the box turns about its middle.
  const b0 = firstBase(t);
  if (!m.rot) return { ...t, x: m.ox, y: m.oy - b0 };
  const a = (m.rot * Math.PI) / 180;
  // The box's middle, from the origin: (w/2, h/2 − b0) along and across the baseline.
  const ux = t.w / 2, uy = t.h / 2 - b0;
  const cx = m.ox + ux * Math.cos(a) - uy * Math.sin(a), cy = m.oy + ux * Math.sin(a) + uy * Math.cos(a);
  return { ...t, x: cx - t.w / 2, y: cy - t.h / 2, rot: m.rot };
}
