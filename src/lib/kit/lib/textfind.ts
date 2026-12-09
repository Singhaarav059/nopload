// Finding the lines of text in a picture, on the device and deterministically, before any of
// it is read: the text editor (textmatch.ts) then reads each line on its own (Tesseract, one
// line at a time), instead of asking the reader to find the lines in the whole picture, which
// in screenshots misses small text, light text on dark bars and buttons, and lines of mixed sizes.
//
// How: letters are thin marks of their own colour on a flatter background, dark on light or
// light on dark. A morphological top-hat (the picture against its own closing, for dark marks,
// and against its opening, for light ones) keeps everything thinner than the structuring square
// and drops whatever is larger, so bars, buttons, cards and panels vanish whole, edges and all,
// and letters on them remain, whatever their colour. The marks are then joined into letters
// (connected components), letters checked against what is round them (a letter is darker, or
// lighter, than its surroundings; the gaps between letters aren't), counters (the hole in an
// "o") and solid containers (a small chip round its words) dropped, and the letters joined into
// lines by their height and the gaps between them. Every step is plain arithmetic on the pixels:
// the same picture always gives the same lines.

import { bendPt, fitCircle, unbendPt } from "./arc";

export type Polarity = "dark" | "light";

// One line: its box (the letters' union), the top of its tallest letters and its baseline, the
// letters' own boxes, and whether the letters are darker or lighter than their background.
export type LineBox = {
  x: number; y: number; w: number; h: number;
  top: number; base: number; pol: Polarity;
  // The letters' boxes [x0, y0, x1, y1] (inclusive), in the picture.
  parts: [number, number, number, number][];
  // How much of the box the marks fill: letters leave most of it empty, a solid chip doesn't.
  ink: number;
  // Each letter's label in `labels` (for cutting the line out cleanly).
  ids: number[];
  // Turned text (cutTurned): degrees clockwise. Everything above is then as if the line had been
  // turned upright about the middle of its box.
  angle?: number;
  // Text on a circle (cutArc): everything above is in the strip the circle's band unrolls to
  // (arc.ts: dx along the circle, dy across it, a = 0).
  arc?: { cx: number; cy: number; R: number };
};

// Marks close enough together to be text, and the way their rows run: degrees clockwise, in
// (−90, 90]. (Which way up they are, only reading tells.)
export type Cluster = { angle: number; boxes: [number, number, number, number][]; long: number };

export type Found0 = { lines: LineBox[]; W: number; H: number; dark: Uint8Array; light: Uint8Array; labels: Int32Array; gray: Uint8Array; clusters: Cluster[];
  // Every look's own clusters (the picture, halved, quartered), in the picture's pixels: text on a
  // circle is looked for in each (arcsOf), as its letters are whole at one of them.
  looks: Cluster[][] };

// The square's half-size: marks thinner than 2R+1 pixels are kept (body text and bold labels),
// anything wider is background. Kept small so the square never bridges the gaps between letters
// and lines; thicker headings are found on the picture halved and quartered (findLines).
const R = 4;
// Grey levels a mark must stand out by: to be part of one, and at its strongest.
const LOW = 20, PEAK = 34;

// Running max or min over a window of 2r+1 along rows or columns, by doubling: windows of 1, 2,
// 4… are combined in place (the max of two overlapping windows is the max of their union), and
// the last two overlapping ones make the 2r+1. Four bytes at a time (one 32-bit word, compared
// byte by byte with bit tricks), in straight loops over whole rows: the vertical pass never walks
// down a column. Exact: the same result as any other running max or min. Outside the picture
// counts as nothing (0 for a max, 255 for a min).
const LE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
const HB = 0x80808080 | 0, LB = 0x7f7f7f7f;
// Byte-wise max (or min) of two words: where x < y (unsigned, per byte), from the borrow out of
// each byte's x − y.
function opWords(a: Uint32Array, from: number, to: number, off: number, max: boolean) {
  for (let i = from; i < to; i++) {
    const x = a[i] | 0, y = a[i + off] | 0;
    if (x === y) continue;
    const d = ((x | HB) - (y & LB)) ^ ((x ^ ~y) & HB);
    const lt = ((~x & y) | ((~x | y) & d)) & HB;
    const m = (lt >>> 7) * 255;
    a[i] = max ? (y & m) | (x & ~m) : (x & m) | (y & ~m);
  }
}
// The same with the second word made of the next bytes, `s` (1–3) bytes on.
function opShift(a: Uint32Array, to: number, s: number, max: boolean) {
  const lo = 8 * s, hi = 32 - lo;
  for (let i = 0; i < to; i++) {
    const x = a[i] | 0, y = (a[i] >>> lo) | (a[i + 1] << hi);
    if (x === y) continue;
    const d = ((x | HB) - (y & LB)) ^ ((x ^ ~y) & HB);
    const lt = ((~x & y) | ((~x | y) & d)) & HB;
    const m = (lt >>> 7) * 255;
    a[i] = max ? (y & m) | (x & ~m) : (x & m) | (y & ~m);
  }
}
// `buf`: scratch of at least (H + 2r) · stride(W) + 8 bytes, its offset a multiple of 4.
const stride = (W: number) => (W + 3) & ~3;
function pass(src: Uint8Array, W: number, H: number, r: number, max: boolean, vertical: boolean, out: Uint8Array, buf: Uint8Array): Uint8Array {
  if (!LE) return passBytes(src, W, H, r, max, vertical, out, buf);
  const k = 2 * r + 1, pad = max ? 0 : 255;
  let top = 1;
  while (top * 2 <= k) top *= 2;
  const a32 = new Uint32Array(buf.buffer, buf.byteOffset, buf.length >> 2);
  if (vertical) {
    // Rows of W at a stride of whole words, padded with r blank rows above and below.
    const S = stride(W), m = H + 2 * r, S4 = S >> 2;
    buf.fill(pad, 0, m * S + 8);
    for (let y = 0; y < H; y++) buf.set(src.subarray(y * W, y * W + W), (y + r) * S);
    for (let s = 1; s < top; s *= 2) opWords(a32, 0, (m - s) * S4, s * S4, max);
    opWords(a32, 0, H * S4, (k - top) * S4, max);
    for (let y = 0; y < H; y++) out.set(buf.subarray(y * S, y * S + W), y * W);
    return out;
  }
  const m = W + 2 * r, M = stride(m + 4), M4 = M >> 2, off = k - top;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    buf.fill(pad, 0, M + 4); buf.set(src.subarray(row, row + W), r);
    for (let s = 1; s < top; s *= 2) {
      if (s % 4 === 0) opWords(a32, 0, M4, s >> 2, max);
      else if (s < 4) opShift(a32, M4, s, max);
      else return passBytes(src, W, H, r, max, vertical, out, buf);
    }
    if (off % 4 === 0) opWords(a32, 0, M4, off >> 2, max);
    else if (off < 4) opShift(a32, M4, off, max);
    else { for (let i = 0; i < W; i++) { const p = buf[i], q = buf[i + off]; buf[i] = max ? (p > q ? p : q) : p < q ? p : q; } }
    out.set(buf.subarray(0, W), row);
  }
  return out;
}
// Byte by byte (a big-endian machine, or a window the word version doesn't cover).
function passBytes(src: Uint8Array, W: number, H: number, r: number, max: boolean, vertical: boolean, out: Uint8Array, buf: Uint8Array): Uint8Array {
  const k = 2 * r + 1, pad = max ? 0 : 255;
  let top = 1;
  while (top * 2 <= k) top *= 2;
  if (vertical) {
    const m = H + 2 * r, a = buf;
    a.fill(pad, 0, r * W); a.set(src.subarray(0, W * H), r * W); a.fill(pad, (r + H) * W, m * W);
    for (let s = 1; s < top; s *= 2) {
      const end = (m - s) * W, off = s * W;
      if (max) for (let i = 0; i < end; i++) { const p = a[i], q = a[i + off]; a[i] = p > q ? p : q; }
      else for (let i = 0; i < end; i++) { const p = a[i], q = a[i + off]; a[i] = p < q ? p : q; }
    }
    const off = (k - top) * W, end = W * H;
    if (max) for (let i = 0; i < end; i++) { const p = a[i], q = a[i + off]; out[i] = p > q ? p : q; }
    else for (let i = 0; i < end; i++) { const p = a[i], q = a[i + off]; out[i] = p < q ? p : q; }
    return out;
  }
  const m = W + 2 * r, a = buf, off = k - top;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    a.fill(pad, 0, r); a.set(src.subarray(row, row + W), r); a.fill(pad, r + W, m);
    for (let s = 1; s < top; s *= 2) {
      const end = m - s;
      if (max) for (let i = 0; i < end; i++) { const p = a[i], q = a[i + s]; a[i] = p > q ? p : q; }
      else for (let i = 0; i < end; i++) { const p = a[i], q = a[i + s]; a[i] = p < q ? p : q; }
    }
    if (max) for (let i = 0; i < W; i++) { const p = a[i], q = a[i + off]; out[row + i] = p > q ? p : q; }
    else for (let i = 0; i < W; i++) { const p = a[i], q = a[i + off]; out[row + i] = p < q ? p : q; }
  }
  return out;
}
// One scratch buffer, grown as needed (passes run one after another).
let scratch = new Uint8Array(0);
const filter = (src: Uint8Array, W: number, H: number, r: number, max: boolean) => {
  const need = (H + 2 * r) * stride(W) + stride(W + 2 * r + 4) + 16;
  if (scratch.length < need) scratch = new Uint8Array(need);
  const mid = new Uint8Array(W * H);
  pass(src, W, H, r, max, false, mid, scratch);
  return pass(mid, W, H, r, max, true, mid, scratch);
};

// The dark marks (closing − picture) and the light ones (picture − opening).
function topHatsAll(gray: Uint8Array, W: number, H: number, r: number, dark: Uint8Array, light: Uint8Array, dx = 0, dy = 0, DW = W, cx0 = 0, cy0 = 0, cx1 = W, cy1 = H) {
  const closing = filter(filter(gray, W, H, r, true), W, H, r, false);
  const opening = filter(filter(gray, W, H, r, false), W, H, r, true);
  for (let y = cy0; y < cy1; y++) for (let x = cx0; x < cx1; x++) {
    const i = y * W + x, o = (y + dy) * DW + x + dx;
    dark[o] = closing[i] - gray[i]; light[o] = gray[i] - opening[i];
  }
}
// The dark marks (closing − picture) and the light ones (picture − opening).
// On a big picture, only where something is going on: the picture is looked at in tiles of T,
// and a tile whose neighbourhood (the 3 × 3 tiles round it, more than the 2r the closing and
// opening reach) spans fewer than LOW grey levels can hold no mark (a top-hat there is under that
// span), so it's left 0 and the morphology runs only on runs of busy tiles, each cut out with a
// margin of 2r: exactly the marks of the whole picture at a fraction of the work, since most of a
// screenshot is flat or a gentle gradient. (Below LOW, values aren't kept: nothing reads them.)
const T = 64;
export function topHats(gray: Uint8Array, W: number, H: number, r = R) {
  const dark = new Uint8Array(W * H), light = new Uint8Array(W * H);
  if (W * H < 300000 || 2 * r > T) { topHatsAll(gray, W, H, r, dark, light); return { dark, light }; }
  const tw = Math.ceil(W / T), th = Math.ceil(H / T), lo = new Uint8Array(tw * th).fill(255), hi = new Uint8Array(tw * th);
  for (let y = 0; y < H; y++) {
    const row = y * W, trow = ((y / T) | 0) * tw;
    for (let t = 0; t < tw; t++) {
      let a = lo[trow + t], b = hi[trow + t];
      const end = Math.min(W, (t + 1) * T);
      for (let x = t * T; x < end; x++) { const v = gray[row + x]; if (v < a) a = v; if (v > b) b = v; }
      lo[trow + t] = a; hi[trow + t] = b;
    }
  }
  const busy = new Uint8Array(tw * th);
  for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
    let a = 255, b = 0;
    for (let v = Math.max(0, ty - 1); v <= Math.min(th - 1, ty + 1); v++) for (let u = Math.max(0, tx - 1); u <= Math.min(tw - 1, tx + 1); u++) {
      const k = v * tw + u; if (lo[k] < a) a = lo[k]; if (hi[k] > b) b = hi[k];
    }
    if (b - a >= LOW) busy[ty * tw + tx] = 1;
  }
  const m = 2 * r;
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw;) {
      if (!busy[ty * tw + tx]) { tx++; continue; }
      let te = tx;
      while (te + 1 < tw && busy[ty * tw + te + 1]) te++;
      // Tiles tx..te of this row, with their margin (clipped to the picture: outside it the
      // filters treat as nothing, as on the whole picture).
      const x0 = tx * T, x1 = Math.min(W, (te + 1) * T), y0 = ty * T, y1 = Math.min(H, (ty + 1) * T);
      const X0 = Math.max(0, x0 - m), X1 = Math.min(W, x1 + m), Y0 = Math.max(0, y0 - m), Y1 = Math.min(H, y1 + m);
      const cw = X1 - X0, ch = Y1 - Y0, crop = new Uint8Array(cw * ch);
      for (let y = 0; y < ch; y++) crop.set(gray.subarray((Y0 + y) * W + X0, (Y0 + y) * W + X1), y * cw);
      // (Past the crop's edge the filters see nothing, but no kept pixel reaches that far.)
      topHatsAll(crop, cw, ch, r, dark, light, X0, Y0, W, x0 - X0, y0 - Y0, x1 - X0, y1 - Y0);
      tx = te + 1;
    }
  }
  return { dark, light };
}


type Comp = { x0: number; y0: number; x1: number; y1: number; area: number; peak: number; sum: number; pol: Polarity; id: number; ok: boolean };

// Connected marks (8-neighbours) above LOW, each with its box, size and strength. Labels are
// written into `labels` (offset so the two polarities' labels don't clash).
function components(top: Uint8Array, other: Uint8Array, W: number, H: number, pol: Polarity, labels: Int32Array, first: number): Comp[] {
  const out: Comp[] = [];
  const stack = new Int32Array(W * H);
  for (let s = 0; s < W * H; s++) {
    if (top[s] < LOW || top[s] < other[s] || labels[s]) continue;
    const id = first + out.length;
    const c: Comp = { x0: W, y0: H, x1: -1, y1: -1, area: 0, peak: 0, sum: 0, pol, id, ok: true };
    let sp = 0;
    stack[sp++] = s; labels[s] = id;
    while (sp) {
      const i = stack[--sp], x = i % W, y = (i - x) / W, v = top[i];
      c.area++; c.sum += v; if (v > c.peak) c.peak = v;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= W || (!dx && !dy)) continue;
          const j = yy * W + xx;
          if (!labels[j] && top[j] >= LOW && top[j] >= other[j]) { labels[j] = id; stack[sp++] = j; }
        }
      }
    }
    out.push(c);
  }
  return out;
}

// The mean grey of a component's own marks against the ring just outside its box: a letter
// differs from what is round it in its own direction; the gaps between letters don't.
// The background round a mark is the commonest grey near it; a letter's middle differs from
// it in the letter's own direction. The gaps between letters (which the other polarity's
// top-hat also picks out) are that background, so they don't.
const hist = new Uint32Array(64);
// Also looked at without the marks of either colour: white letters packed close on a pill can be
// most of what is round each of them, and then the commonest grey is theirs, not the pill's. (Not
// without its own colour's alone: between dark letters the letters would be the commonest grey,
// and the gaps would stand out.)
function standsOut(c: Comp, gray: Uint8Array, top: Uint8Array, labels: Int32Array, W: number, H: number, other: Uint8Array) {
  return standsOutBy(c, gray, top, labels, W, H, null) || standsOutBy(c, gray, top, labels, W, H, other);
}
function standsOutBy(c: Comp, gray: Uint8Array, top: Uint8Array, labels: Int32Array, W: number, H: number, bare: Uint8Array | null) {
  const pad = Math.max(3, Math.round((c.y1 - c.y0 + 1) * 0.5));
  const x0 = Math.max(0, c.x0 - pad), x1 = Math.min(W - 1, c.x1 + pad), y0 = Math.max(0, c.y0 - pad), y1 = Math.min(H - 1, c.y1 + pad);
  hist.fill(0);
  // Big boxes are sampled.
  const step = (x1 - x0 + 1) * (y1 - y0 + 1) > 40000 ? 3 : 1;
  for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) if (!bare || (top[y * W + x] < LOW && bare[y * W + x] < LOW)) hist[gray[y * W + x] >> 2]++;
  let mb = 0, best = -1;
  for (let b = 0; b < 64; b++) { const v = hist[b] + (b ? hist[b - 1] : 0) * 0.5 + (b < 63 ? hist[b + 1] : 0) * 0.5; if (v > best) { best = v; mb = b; } }
  const mode = mb * 4 + 2;
  let inS = 0, inN = 0;
  const strong = c.peak * 0.5;
  for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) { const i = y * W + x; if (labels[i] === c.id && top[i] >= strong) { inS += gray[i]; inN++; } }
  if (!inN) return false;
  const d = mode - inS / inN;
  return c.pol === "dark" ? d > PEAK * 0.6 : -d > PEAK * 0.6;
}

const inside = (a: Comp, b: Comp, slack = 1) => a.x0 >= b.x0 - slack && a.y0 >= b.y0 - slack && a.x1 <= b.x1 + slack && a.y1 <= b.y1 + slack;

type Line = { comps: Comp[]; x0: number; x1: number; y0: number; y1: number; hMax: number; pol: Polarity; mass: number };

// The lines at three scales: the picture itself (body text, small print), and halved and
// quartered for headings whose strokes are too thick for the square. A big line is kept where
// no smaller one already is.
// `curves`: also every look's clusters (Found0.looks), for text on circles (only reading needs them).
export function findLines(rgba: Uint8ClampedArray, W: number, H: number, curves = false): Found0 { return findIn(grayOf(rgba, W, H), W, H, curves); }

function grayOf(rgba: Uint8ClampedArray, W: number, H: number) {
  const gray = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) gray[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
  return gray;
}

function findIn(gray: Uint8Array, W: number, H: number, curves = false): Found0 {
  const full = detect(gray, W, H);
  const clusters = clustersOf(full.marks, full.labels, W), looks: Cluster[][] = curves ? [[...clusters, ...slices(full.marks, full.labels, W)]] : [];
  // A "line" whose tallest letters start below where its letters stand is pieces of different
  // rows chained together (the thin strokes of thick headings), not text.
  const lines = full.lines.filter((l) => l.base > l.top);
  let g = gray, w = W, h = H;
  for (const k of [2, 4]) {
    const nw = Math.floor(w / 2), nh = Math.floor(h / 2);
    if (nw < 40 || nh < 12) break;
    const half = new Uint8Array(nw * nh);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      const i = 2 * y * w + 2 * x;
      half[y * nw + x] = (g[i] + g[i + 1] + g[i + w] + g[i + w + 1] + 2) >> 2;
    }
    g = half; w = nw; h = nh;
    const look = detect(g, w, h, false);
    // Turned headings too big for the finer look.
    const up = (c: Cluster): Cluster => ({ ...c, boxes: c.boxes.map(([a, b, p, q]) => [a * k, b * k, p * k + k - 1, q * k + k - 1] as [number, number, number, number]), long: c.long * k });
    for (const c0 of clustersOf(look.marks.filter((m) => Math.max(m.x1 - m.x0, m.y1 - m.y0) >= 12), look.labels, w)) {
      const c = up(c0);
      if (!c.boxes.some((b) => clusters.some((o) => o.boxes.some((q) => meets(b, q))))) clusters.push(c);
    }
    if (curves) looks.push([...clustersOf(look.marks, look.labels, w), ...slices(look.marks, look.labels, w)].map(up));
    for (const l of look.lines) {
      const s: LineBox = {
        x: l.x * k, y: l.y * k, w: l.w * k, h: l.h * k, top: l.top * k, base: l.base * k, pol: l.pol, ids: [], ink: l.ink,
        parts: l.parts.map(([a, b, c, d]) => [a * k, b * k, c * k + k - 1, d * k + k - 1]),
      };
      // Only what's too big for the finer look: capitals well over the square.
      // Only what's too big for the finer look (capitals well over the square), and lettering,
      // not a solid shape (a chip or pill seen whole at this size).
      if (s.base - s.top < 7 * k || s.ink > 0.6) continue;
      // Lines whose letters lie on each other (the letters, not the boxes: a title's descender
      // reaches over a small word set under it).
      const over = lines.filter((o) => {
        const ix = Math.min(o.x + o.w, s.x + s.w) - Math.max(o.x, s.x), iy = Math.min(o.y + o.h, s.y + s.h) - Math.max(o.y, s.y);
        if (ix <= 0 || iy <= 0) return false;
        let n = 0;
        for (const p of o.parts) for (const q of s.parts) n += Math.max(0, Math.min(p[2], q[2]) - Math.max(p[0], q[0]) + 1) * Math.max(0, Math.min(p[3], q[3]) - Math.max(p[1], q[1]) + 1);
        const area = (ps: LineBox["parts"]) => ps.reduce((m, p) => m + (p[2] - p[0] + 1) * (p[3] - p[1] + 1), 0);
        return n > 0.25 * Math.min(area(o.parts), area(s.parts));
      });
      // The finer look saw this line whole: it stays. Saw it in pieces (strokes too thick to
      // keep whole, holes taken for letters): the coarser line takes their place.
      // Only lines of its own polarity count as pieces: a light word on a small dark chip is
      // the word, not a dark "letter" the size of the chip.
      const m = s.h * 0.2;
      const same = over.filter((o) => o.pol === s.pol);
      // One finer line as wide as it: the finer look saw it whole.
      // (Not for big letters: a bold stroke near the square's width comes and goes there, and takes
      // an o out of the middle of a word.)
      const pieces = s.base - s.top >= 14 * k || !same.some((o) => o.w >= 0.85 * s.w);
      // A word of the other polarity inside it (light words on a dark chip) is real text: kept.
      const word = over.some((o) => o.pol !== s.pol && o.w > 0.3 * s.w);
      if (over.length && (!pieces || word || over.some((o) => o.x < s.x - m || o.y < s.y - m || o.x + o.w > s.x + s.w + m || o.y + o.h > s.y + s.h + m))) continue;
      // Its own pieces go; a line of the other colour (light words on a dark pill the heading's box
      // reaches over) stays unless it lies on the heading's letters.
      const onLetters = (o: LineBox) => { let n = 0; for (const p of s.parts) n += Math.max(0, Math.min(o.x + o.w, p[2] + 1) - Math.max(o.x, p[0])) * Math.max(0, Math.min(o.y + o.h, p[3] + 1) - Math.max(o.y, p[1])); return n > 0.5 * o.w * o.h; };
      for (const o of over) if (o.pol === s.pol || onLetters(o)) lines.splice(lines.indexOf(o), 1);
      lines.push(s);
    }
  }
  lines.sort((a, b) => a.y - b.y || a.x - b.x);
  return { ...full, lines, gray, clusters, looks };
}

function detect(gray: Uint8Array, W: number, H: number, strays0 = true): Omit<Found0, "gray" | "clusters" | "looks"> & { marks: Comp[] } {
  const { dark, light } = topHats(gray, W, H);
  const labels = new Int32Array(W * H);
  const cd = components(dark, light, W, H, "dark", labels, 1);
  // Light marks get their own labels where no dark mark is (a pixel is one or the other).
  const cl = components(light, dark, W, H, "light", labels, 1 + cd.length);
  const all = [...cd, ...cl];
  const maxH = Math.min(H * 0.6, 220);
  for (const c of all) {
    const w = c.x1 - c.x0 + 1, h = c.y1 - c.y0 + 1;
    if (c.peak < PEAK || h > maxH || w > W * 0.9) { c.ok = false; continue; }
    // Rules and dividers: long and thin.
    if ((h <= 3 && w >= 6 * h + 8) || (w <= 3 && h >= 40 && h >= 8 * w)) { c.ok = false; continue; }
    if (!standsOut(c, gray, c.pol === "dark" ? dark : light, labels, W, H, c.pol === "dark" ? light : dark)) c.ok = false;
  }
  // Counters and containers: marks inside another of the other polarity are the holes in a
  // letter (one, or two stacked as in B, 8 and g), unless they stand side by side or are three
  // or more: then they're letters, and the outer mark is a chip or badge round them, which goes.
  const live = all.filter((c) => c.ok).sort((a, b) => a.x0 - b.x0);
  for (let i = 0; i < live.length; i++) {
    const a = live[i];
    if (!a.ok) continue;
    const held: Comp[] = [];
    let framed = 0;
    for (let j = 0; j < live.length; j++) {
      const b = live[j];
      if (b.x0 > a.x1) break;
      if (i === j || !b.ok || !inside(b, a, 0)) continue;
      // A hole is walled in by the letter's strokes; a mark reaching its holder's edge is a letter
      // that the marks round it (the dark between light letters on a pill) happen to frame.
      if (b.pol !== a.pol) { if (Math.min(b.x0 - a.x0, a.x1 - b.x1, b.y0 - a.y0, a.y1 - b.y1) >= Math.max(1, 0.06 * Math.min(a.x1 - a.x0 + 1, a.y1 - a.y0 + 1))) held.push(b); }
      else framed++;
    }
    // An outline round marks of its own colour (a button's or field's border round its words):
    // no letter holds others whole.
    if (framed >= 2 && a.area < 0.3 * (a.x1 - a.x0 + 1) * (a.y1 - a.y0 + 1)) { a.ok = false; continue; }
    if (!held.length) continue;
    const sized = held.filter((b) => b.y1 - b.y0 + 1 >= 0.25 * (a.y1 - a.y0 + 1));
    const beside = sized.some((p) => sized.some((q) => q !== p && q.x0 > p.x1 && Math.min(p.y1, q.y1) > Math.max(p.y0, q.y0)));
    // A word whose letters touch is one mark: a hole is hardly ever that much wider than tall, and
    // what holds a word is wide itself (a bold s has a slit for a hole, but isn't).
    const word = a.x1 - a.x0 > 1.3 * (a.y1 - a.y0) && sized.some((b) => b.x1 - b.x0 + 1 > 2.2 * (b.y1 - b.y0 + 1));
    if (sized.length >= 3 || beside || word) a.ok = false;
    else for (const b of held) b.ok = false;
  }
  const comps = live.filter((c) => c.ok);
  // Letters into lines: left to right, each joins the line it sits on (same polarity, overlapping
  // it in height by half, of a similar size, and close enough after its last letter).
  const big = comps.filter((c) => c.y1 - c.y0 + 1 >= 4).sort((a, b) => a.x0 - b.x0 || a.y0 - b.y0);
  const small = comps.filter((c) => c.y1 - c.y0 + 1 < 4);
  const lines: Line[] = [];
  const addTo = (l: Line, c: Comp) => {
    l.comps.push(c); l.x0 = Math.min(l.x0, c.x0); l.x1 = Math.max(l.x1, c.x1); l.y0 = Math.min(l.y0, c.y0); l.y1 = Math.max(l.y1, c.y1);
    l.hMax = Math.max(l.hMax, c.y1 - c.y0 + 1); l.mass += c.sum;
  };
  for (const c of big) {
    const h = c.y1 - c.y0 + 1;
    let best: Line | null = null, bestScore = 0;
    for (const l of lines) {
      if (l.pol !== c.pol) continue;
      const gap = c.x0 - l.x1;
      if (gap > Math.max(4, l.hMax * 1.0) || c.x1 < l.x0) continue;
      const ov = Math.min(c.y1, l.y1) - Math.max(c.y0, l.y0) + 1;
      if (ov < 0.5 * Math.min(h, l.y1 - l.y0 + 1)) continue;
      if (h > l.hMax * 2.6 || h * 2.2 < l.hMax) continue;
      const score = ov / Math.max(h, l.y1 - l.y0 + 1) - Math.max(0, gap) / (l.hMax * 4);
      if (score > bestScore) { best = l; bestScore = score; }
    }
    if (best) addTo(best, c);
    else { const l: Line = { comps: [], x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, hMax: 0, pol: c.pol, mass: 0 }; addTo(l, c); lines.push(l); }
  }
  // Lines on the same row that the order above left apart (a letter reaching back under another).
  lines.sort((a, b) => a.x0 - b.x0);
  for (let i = 0; i < lines.length; i++) {
    const a = lines[i];
    if (!a.comps.length) continue;
    for (let j = i + 1; j < lines.length; j++) {
      const b = lines[j];
      if (!b.comps.length || b.pol !== a.pol) continue;
      const gap = b.x0 - a.x1, hh = Math.max(a.hMax, b.hMax);
      if (gap > hh * 1.0) continue;
      const ov = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1;
      if (ov < 0.6 * Math.min(a.y1 - a.y0 + 1, b.y1 - b.y0 + 1) || Math.max(a.hMax, b.hMax) > 2.6 * Math.min(a.hMax, b.hMax)) continue;
      for (const c of b.comps) addTo(a, c);
      b.comps = [];
    }
  }
  let rows = lines.filter((l) => l.comps.length);
  // Dots, commas and accents: with the line they're over, under or beside.
  const near = (l: Line, x0: number, y0: number, x1: number, y1: number) =>
    x1 >= l.x0 - l.hMax * 0.5 && x0 <= l.x1 + l.hMax * 0.5 && y1 >= l.y0 - l.hMax * 0.6 && y0 <= l.y1 + l.hMax * 0.45;
  const strays: Comp[] = strays0 ? [...small] : [];
  // A "line" much smaller than one it touches (an i's dot alone, a comma) is part of that one.
  rows.sort((a, b) => b.hMax - a.hMax);
  const kept: Line[] = [];
  // Where most of a line's letters stand.
  const footOf = (k: Line) => { const b = k.comps.filter((c) => c.y1 - c.y0 + 1 >= k.hMax * 0.35).map((c) => c.y1).sort((p, q) => p - q); return b.length ? b[Math.floor((b.length - 1) * 0.5)] : k.y1; };
  for (const l of rows) {
    let host: Line | null = null, gap = Infinity;
    for (const k of kept) {
      if (k.pol !== l.pol || l.hMax >= k.hMax * 0.55 || !near(k, l.x0, l.y0, l.x1, l.y1) || l.x1 - l.x0 >= k.hMax * 1.5) continue;
      // Under the line, a mark of it (a comma, a period) starts above the letters' feet; a smaller
      // line set under a heading ("on" under a title) starts below them.
      if (l.y0 > k.y1 - k.hMax * 0.3 && l.y0 > footOf(k)) continue;
      // Over it, a dot or an accent sits close over one letter: a word set over a heading is wider
      // or further up.
      if (l.y1 < k.y0 + k.hMax * 0.2 && (l.x1 - l.x0 > k.hMax * 0.6 || k.y0 - l.y1 > k.hMax * 0.35)) continue;
      const g = Math.max(0, k.y0 - l.y1, l.y0 - k.y1) + Math.max(0, k.x0 - l.x1, l.x0 - k.x1) * 0.5;
      if (g < gap) { gap = g; host = k; }
    }
    if (host) { for (const c of l.comps) addTo(host, c); continue; }
    kept.push(l);
  }
  for (const c of strays) {
    // The nearest line it could belong to (an i's dot sits just over its own line, not under the one above).
    let host: Line | null = null, gap = Infinity;
    for (const k of kept) {
      if (k.pol !== c.pol || !near(k, c.x0, c.y0, c.x1, c.y1)) continue;
      const g = Math.max(0, k.y0 - c.y1, c.y0 - k.y1) + Math.max(0, k.x0 - c.x1, c.x0 - k.x1) * 0.5;
      if (g < gap) { gap = g; host = k; }
    }
    if (!host) continue;
    // Its box grows, its height (what the size is read from) doesn't.
    host.comps.push(c);
    host.x0 = Math.min(host.x0, c.x0); host.x1 = Math.max(host.x1, c.x1); host.y0 = Math.min(host.y0, c.y0); host.y1 = Math.max(host.y1, c.y1);
  }
  rows = kept.filter((l) => l.hMax >= 4);
  // Where a dark line and a light one cover the same place, the stronger one is the text.
  rows.sort((a, b) => b.mass - a.mass);
  const out: Line[] = [];
  for (const l of rows) {
    const clash = out.some((o) => {
      const ix = Math.min(o.x1, l.x1) - Math.max(o.x0, l.x0) + 1, iy = Math.min(o.y1, l.y1) - Math.max(o.y0, l.y0) + 1;
      return ix > 0 && iy > 0 && ix * iy > 0.4 * Math.min((o.x1 - o.x0 + 1) * (o.y1 - o.y0 + 1), (l.x1 - l.x0 + 1) * (l.y1 - l.y0 + 1)) && o.pol !== l.pol;
    });
    if (!clash) out.push(l);
  }
  // A button's or field's border beside its words: a thin upright mark at an end of the line,
  // taller than its letters. Left out (it would be read as "|", "1" or ")").
  for (const l of out) {
    for (;;) {
      if (l.comps.length < 3) break;
      const xs = [...l.comps].sort((a, b) => a.x0 - b.x0);
      // Taller than every letter of the line (an l or a 1 is as tall as the capitals, no more).
      const tallest = (but: Comp) => Math.max(...l.comps.filter((c) => c !== but).map((c) => c.y1 - c.y0 + 1));
      // A rounded border's side is an arc: thin for its size, and far taller still than a bracket.
      const thin = (c: Comp) => c.x1 - c.x0 + 1 <= 3 || c.area / ((c.x1 - c.x0 + 1) * (c.y1 - c.y0 + 1)) < 0.3;
      const ends = [xs[0], xs[xs.length - 1]].filter((c) => {
        const h = c.y1 - c.y0 + 1, w = c.x1 - c.x0 + 1, top = tallest(c);
        return (w <= 3 && h > top * 1.2) || (thin(c) && h > top * 1.35);
      });
      if (!ends.length) break;
      l.comps = l.comps.filter((c) => !ends.includes(c));
      l.x0 = Math.min(...l.comps.map((c) => c.x0)); l.x1 = Math.max(...l.comps.map((c) => c.x1));
      l.y0 = Math.min(...l.comps.map((c) => c.y0)); l.y1 = Math.max(...l.comps.map((c) => c.y1));
      l.hMax = Math.max(...l.comps.map((c) => c.y1 - c.y0 + 1));
    }
  }
  const boxes: LineBox[] = out.map((l) => {
    const tall = l.comps.filter((c) => c.y1 - c.y0 + 1 >= l.hMax * 0.6);
    const top = Math.min(...tall.map((c) => c.y0));
    // The baseline: where most letters end (descenders reach below it, so a low quantile of the bottoms).
    const bottoms = l.comps.filter((c) => c.y1 - c.y0 + 1 >= l.hMax * 0.35).map((c) => c.y1).sort((a, b) => a - b);
    const base = bottoms[Math.floor((bottoms.length - 1) * 0.4)] + 1;
    return {
      x: l.x0, y: l.y0, w: l.x1 - l.x0 + 1, h: l.y1 - l.y0 + 1, top, base, pol: l.pol,
      parts: l.comps.map((c) => [c.x0, c.y0, c.x1, c.y1] as [number, number, number, number]), ids: l.comps.map((c) => c.id),
      ink: l.comps.reduce((s, c) => s + c.area, 0) / ((l.x1 - l.x0 + 1) * (l.y1 - l.y0 + 1)),
    };
  });
  boxes.sort((a, b) => a.y - b.y || a.x - b.x);
  return { lines: boxes, W, H, dark, light, labels, marks: comps };
}

// In small print an i's dot, the gap under it and its stem share two or three pixels, so no gap
// is left and the i is read as an l. The stem still tells: an l is at full strength from its
// second row down (only its first can be partly covered), an i is dimmer there. That dimmer row
// is made the gap again, and the dot above it solid.
function reopenDots(crop: Float32Array, cw: number, top: number, rise: number) {
  const end = top + Math.round(rise * 0.7), mid = top + Math.round(rise * 0.45), rows = crop.length / cw;
  if (top < 0 || end >= rows) return;
  const over = top + Math.max(2, Math.round(rise * 0.25));
  const inked = (x: number) => { for (let y = top; y < over; y++) if (crop[y * cw + x] > 0.12) return true; return false; };
  for (let x = 0; x < cw; x++) {
    if (!inked(x)) continue;
    const from = x;
    while (x + 1 < cw && inked(x + 1)) x++;
    // Alone above the small letters' height and a pixel or two wide: an i or j, or the stem of an
    // l, b, d, h… (lower down the next letter may touch it).
    if (x - from > 1) continue;
    const row = (y: number) => { let v = 0; for (let k = from; k <= x; k++) v += crop[y * cw + k]; return v; };
    let body = 0;
    for (let y = mid; y <= end; y++) body += row(y) / (end - mid + 1);
    let first = top;
    while (first < mid && row(first) < 0.15 * body) first++;
    if (body < 0.4 || first > top + 1) continue;
    let gap = first + 1;
    for (let y = first + 1; y < mid; y++) if (row(y) < row(gap)) gap = y;
    if (gap >= mid || row(gap) > 0.87 * body) continue;
    for (let k = from; k <= x; k++) {
      crop[gap * cw + k] = 0;
      for (let y = first; y < gap; y++) crop[y * cw + k] = crop[mid * cw + k];
    }
  }
}

// One line cut out for the reader: dark letters on white whatever their colours were, only this
// line's letters (a neighbour's reaching into the crop, a button's edge, are left out), enlarged
// so its capitals are about `cap` pixels tall, with a white margin.
// `gamma` over 1 thins the strokes (opens an i's gap, an e's eye), under 1 thickens them.
export function lineImage(f: Found0, l: LineBox, cap = 34, gamma = 1): { w: number; h: number; data: Uint8Array } {
  const { W, H, labels, gray } = f, sign = l.pol === "dark" ? -1 : 1;
  const own = new Set(l.ids), scaled = !l.ids.length;
  const rise = Math.max(4, l.base - l.top);
  const pad = Math.ceil(rise * 0.35);
  const x0 = Math.max(0, l.x - pad), y0 = Math.max(0, l.y - pad), x1 = Math.min(W - 1, l.x + l.w - 1 + pad), y1 = Math.min(H - 1, l.y + l.h - 1 + pad);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  // Within reach of this line's letters (their soft edges count); everything else white.
  // A line found on the reduced picture: its whole box (dots and accents weren't looked for
  // there), less the letters of other lines in it (on a poster a heading's box reaches over the
  // words round it).
  const g2 = scaled ? Math.max(2, Math.round(rise * 0.08)) : 2;
  const reach = new Uint8Array(cw * ch);
  for (const [a, b, c, d] of scaled ? [[l.x, l.y - Math.round(rise * 0.15), l.x + l.w - 1, l.y + l.h - 1]] : l.parts) for (let y = Math.max(y0, b - g2); y <= Math.min(y1, d + g2); y++) for (let x = Math.max(x0, a - g2); x <= Math.min(x1, c + g2); x++) reach[(y - y0) * cw + x - x0] = 1;
  if (scaled) for (const o of f.lines) {
    if (o === l || o.x > x1 || o.x + o.w < x0 || o.y > y1 || o.y + o.h < y0) continue;
    for (const [a, b, c, d] of o.parts) for (let y = Math.max(y0, b - 1); y <= Math.min(y1, d + 1); y++) for (let x = Math.max(x0, a - 1); x <= Math.min(x1, c + 1); x++) reach[(y - y0) * cw + x - x0] = 0;
  }
  // Small print: all of its band. An i's dot or a thin joint can be too faint to have been taken
  // for a mark, and without it the i is read as an l.
  const small = !scaled && rise < SMALL, others = small ? new Set(f.lines.flatMap((o) => (o === l ? [] : o.ids))) : null;
  if (small) for (let y = Math.max(y0, Math.min(l.y, l.top - 1)); y <= Math.min(y1, l.y + l.h); y++) for (let x = Math.max(x0, l.x - 1); x <= Math.min(x1, l.x + l.w); x++) reach[(y - y0) * cw + x - x0] = 1;
  // The paper: the middle grey of the crop away from the letters. The ink: the letters' strongest tenth.
  const paperV: number[] = [], inkV: number[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * W + x, k = (y - y0) * cw + x - x0;
    if (!reach[k]) paperV.push(gray[i]);
    else if (scaled || own.has(labels[i])) inkV.push(gray[i] * sign);
  }
  paperV.sort((a, b) => a - b); inkV.sort((a, b) => b - a);
  const paper = paperV.length ? paperV[paperV.length >> 1] : sign < 0 ? 255 : 0;
  const ink = inkV.length ? sign * inkV[Math.floor(inkV.length * 0.1)] : sign < 0 ? 0 : 255;
  const span = (ink - paper) * sign || 1;
  const crop = new Float32Array(cw * ch);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * W + x, k = (y - y0) * cw + x - x0, lab = labels[i];
    if (!reach[k] || (!scaled && lab && (others ? others.has(lab) : !own.has(lab)))) continue;
    crop[k] = Math.max(0, Math.min(1, ((gray[i] - paper) * sign) / span));
  }
  if (small) reopenDots(crop, cw, l.top - y0, rise);
  // Enlarged to the reader's favourite size, never shrunk below the original: along smooth
  // curves (Catmull-Rom), which keep thin strokes and the gaps in small letters that straight
  // blending between pixels washes out.
  const s = Math.max(1, Math.min(8, cap / rise));
  const m = Math.round(cap * 0.6);
  const ow = Math.round(cw * s) + 2 * m, oh = Math.round(ch * s) + 2 * m, iw = ow - 2 * m, ih = oh - 2 * m;
  const taps = (n: number, size: number) => Array.from({ length: n }, (_, o) => {
    const c = (o + 0.5) / s - 0.5, f = Math.floor(c), t = c - f, a = -0.5 * t * (1 - t) ** 2, d = -0.5 * t * t * (1 - t), b = 1.5 * t ** 3 - 2.5 * t * t + 1;
    return [a, b, 1 - a - b - d, d].map((v, k) => [Math.max(0, Math.min(size - 1, f - 1 + k)), v] as const);
  });
  const tx = taps(iw, cw), ty = taps(ih, ch);
  const wide = new Float32Array(iw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < iw; x++) { let v = 0; for (const [k, w] of tx[x]) v += crop[y * cw + k] * w; wide[y * iw + x] = v; }
  const data = new Uint8Array(ow * oh).fill(255);
  for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
    let v = 0;
    for (const [k, w] of ty[y]) v += wide[k * iw + x] * w;
    data[(y + m) * ow + x + m] = Math.round(255 * (1 - Math.max(0, Math.min(1, v)) ** gamma));
  }
  return { w: ow, h: oh, data };
}

// What the reader is given for a line: one picture, or for small print (capitals under SMALL
// pixels, where a letter is a handful of soft pixels) three, drawn differently, for it to vote on.
const SMALL = 14, VOTE = 11;
export const lineImages = (f: Found0, l: LineBox) =>
  l.base - l.top < VOTE ? [lineImage(f, l, 34, 1.3), lineImage(f, l, 28, 0.8), lineImage(f, l, 20, 1)] : [lineImage(f, l)];

// ---------- text on a circle ----------

// Letters standing on a circle: three marks of a size picked, the circle through them, the marks
// of that size on it counted, and the longest unbroken run along it kept. Only runs that curve
// clearly (a straight row is a line's work) and are long enough to be words. Deterministic: the
// marks are tried in a fixed order.
export function arcsOf(clusters: Cluster[]): { cx: number; cy: number; R: number; boxes: Cluster["boxes"] }[] {
  type B = { b: Cluster["boxes"][number]; x: number; y: number; s: number };
  let pool: B[] = [];
  const seen = new Set<string>();
  for (const c of clusters) for (const b of c.boxes) {
    const k = b.join(); if (seen.has(k)) continue; seen.add(k);
    const s = Math.max(b[2] - b[0], b[3] - b[1]) + 1;
    if (s >= 8) pool.push({ b, x: (b[0] + b[2] + 1) / 2, y: (b[1] + b[3] + 1) / 2, s });
  }
  const out: { cx: number; cy: number; R: number; boxes: Cluster["boxes"] }[] = [];
  for (let round = 0; round < 3 && pool.length >= 6; round++) {
    let best: { cx: number; cy: number; r: number; run: B[] } | null = null;
    pool.sort((p, q) => p.x - q.x || p.y - q.y);
    // A fixed sequence standing in for random picks.
    let seed = 12345;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    for (let it = 0; it < 1500; it++) {
      const A = pool[rnd(pool.length)];
      const near = pool.filter((p) => p !== A && p.s < A.s * 2 && A.s < p.s * 2 && Math.hypot(p.x - A.x, p.y - A.y) <= 14 * A.s);
      if (near.length < 4) continue;
      const Bp = near[rnd(near.length)], Cp = near[rnd(near.length)];
      if (Bp === Cp || Math.hypot(Bp.x - Cp.x, Bp.y - Cp.y) < 2 * A.s) continue;
      // The circle through the three.
      const ax = A.x, ay = A.y, bx = Bp.x, by = Bp.y, cx3 = Cp.x, cy3 = Cp.y;
      const d = 2 * (ax * (by - cy3) + bx * (cy3 - ay) + cx3 * (ay - by));
      if (Math.abs(d) < 1e-6) continue;
      const ux = ((ax * ax + ay * ay) * (by - cy3) + (bx * bx + by * by) * (cy3 - ay) + (cx3 * cx3 + cy3 * cy3) * (ay - by)) / d;
      const uy = ((ax * ax + ay * ay) * (cx3 - bx) + (bx * bx + by * by) * (ax - cx3) + (cx3 * cx3 + cy3 * cy3) * (bx - ax)) / d;
      const r = Math.hypot(ax - ux, ay - uy);
      if (r < 3 * A.s || r > 60 * A.s) continue;
      const on = pool.filter((p) => p.s < A.s * 2.2 && A.s < p.s * 2.2 && Math.abs(Math.hypot(p.x - ux, p.y - uy) - r) < 0.3 * A.s);
      if (on.length < 6 || (best && on.length <= best.run.length)) continue;
      // Along the circle, the longest run with no gap over two letters.
      // Measured from A's own angle, so a run at the circle's foot (a smile) doesn't wrap.
      const a0 = Math.atan2(A.x - ux, -(A.y - uy));
      const ang = (p: B) => { let t = Math.atan2(p.x - ux, -(p.y - uy)) - a0; while (t > Math.PI) t -= 2 * Math.PI; while (t <= -Math.PI) t += 2 * Math.PI; return t; };
      on.sort((p, q) => ang(p) - ang(q));
      let run: B[] = [], cur: B[] = [];
      for (const p of on) {
        if (cur.length && (ang(p) - ang(cur[cur.length - 1])) * r > 2.4 * A.s) { if (cur.length > run.length) run = cur; cur = []; }
        cur.push(p);
      }
      if (cur.length > run.length) run = cur;
      if (run.length < 6 || (best && run.length <= best.run.length)) continue;
      // Clearly curved: the run's sagitta well over the letters' own wobble.
      const span = (ang(run[run.length - 1]) - ang(run[0])) * r;
      const sag = r * (1 - Math.cos(span / r / 2));
      if (sag < 0.6 * A.s || span < 5 * A.s) continue;
      best = { cx: ux, cy: uy, r, run };
    }
    if (!best) break;
    // Refined on the run itself.
    const f = fitCircle(best.run.map((p) => p.x), best.run.map((p) => p.y));
    const c = f && f.err < 0.25 * best.run[0].s ? f : { cx: best.cx, cy: best.cy, r: best.r };
    const my = best.run.reduce((sum, p) => sum + p.y, 0) / best.run.length;
    out.push({ cx: c.cx, cy: c.cy, R: my < c.cy ? c.r : -c.r, boxes: best.run.map((p) => p.b) });
    const used = new Set(best.run);
    pool = pool.filter((p) => !used.has(p));
  }
  return out;
}

// Letters that touch (bold type, tight spacing) are one long mark: cut into slices about a letter
// wide, each the height its own columns reach, they follow the line's curve as letters would.
function slices(marks: Comp[], labels: Int32Array, W: number): Cluster[] {
  const out: Cluster[] = [];
  for (const m of marks) {
    const mw = m.x1 - m.x0 + 1;
    if (mw < 24) continue;
    const lo = new Int32Array(mw).fill(-1), hi = new Int32Array(mw).fill(-1);
    for (let y = m.y0; y <= m.y1; y++) for (let x = m.x0; x <= m.x1; x++) if (labels[y * W + x] === m.id) { const i = x - m.x0; if (lo[i] < 0) lo[i] = y; hi[i] = y; }
    const hs = [...lo].map((v, i) => (v < 0 ? 0 : hi[i] - v + 1)).filter((v) => v > 0).sort((a, b) => a - b);
    const hh = hs[Math.floor(hs.length * 0.75)] ?? 0;
    if (hh < 6 || mw < 3 * hh) continue;
    const step = Math.max(3, Math.round(hh * 0.7)), boxes: Cluster["boxes"] = [];
    for (let s0 = 0; s0 + step <= mw; s0 += step) {
      let a = Infinity, b = -Infinity;
      for (let i = s0; i < s0 + step; i++) if (lo[i] >= 0) { a = Math.min(a, lo[i]); b = Math.max(b, hi[i]); }
      if (b >= a && b - a + 1 <= 1.6 * hh) boxes.push([m.x0 + s0, a, m.x0 + s0 + step - 1, b]);
    }
    if (boxes.length >= 4) out.push({ angle: 0, boxes, long: mw });
  }
  return out;
}

// The lines of text on a circle: its band unrolled into a straight strip (arc.ts), its lines
// found there as any others, kept in the strip's frame (LineBox.arc says which circle).
export function cutArc(rgba: Uint8ClampedArray, W: number, H: number, cx: number, cy: number, R: number, boxes: Cluster["boxes"]) {
  const C = { cx, cy, R };
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [a, b, p, q] of boxes) for (const [x, y] of [[a, b], [p + 1, b], [a, q + 1], [p + 1, q + 1]]) {
    const [u, v] = unbendPt(C, x, y);
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const sizes = boxes.map(([a, b, p, q]) => Math.max(p - a, q - b) + 1).sort((a, b) => a - b), mid = sizes[sizes.length >> 1];
  const z = mid < 24 && (u1 - u0) * (v1 - v0) < 4e6 ? 2 : 1, pad = Math.max(8, Math.round(mid * 0.6));
  u0 = Math.floor(u0) - pad; v0 = Math.floor(v0) - pad;
  const w = Math.ceil((u1 + pad - u0) * z), h = Math.ceil((v1 + pad - v0) * z), gray = new Uint8Array(w * h);
  const at = (x: number, y: number) => { const i = (Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))) * 4; return (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) / 256; };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const [x0, y0] = bendPt(C, (i + 0.5) / z + u0, (j + 0.5) / z + v0), x = x0 - 0.5, y = y0 - 0.5;
    const X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y;
    gray[j * w + i] = Math.round((at(X, Y) * (1 - fx) + at(X + 1, Y) * fx) * (1 - fy) + (at(X, Y + 1) * (1 - fx) + at(X + 1, Y + 1) * fx) * fy);
  }
  const f = findIn(gray, w, h);
  const back = (i: number, j: number) => bendPt(C, i / z + u0, j / z + v0);
  const own = f.lines.filter((l) => l.parts.filter(([a, b, p, q]) => { const [x, y] = back((a + p + 1) / 2, (b + q + 1) / 2); return boxes.some((o) => meets([x - 2, y - 2, x + 2, y + 2], o)); }).length * 2 >= l.parts.length);
  const images = own.map((l) => lineImages(f, l));
  const lines = own.map((l): LineBox => ({
    ...l, x: l.x / z + u0, y: l.y / z + v0, w: l.w / z, h: l.h / z, top: l.top / z + v0, base: l.base / z + v0, ids: [], arc: C,
    parts: l.parts.map(([a, b, p, q]) => [a / z + u0, b / z + v0, (p + 1) / z - 1 + u0, (q + 1) / z - 1 + v0]),
  }));
  return { lines, images };
}

// ---------- turned text ----------

const meets = (a: number[], b: number[]) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
const RAD = Math.PI / 180;

// Marks of one polarity and like size, each within reach of the next.
function clustersOf(marks: Comp[], labels: Int32Array, W: number): Cluster[] {
  const ms = marks.filter((m) => m.y1 - m.y0 >= 3 || m.x1 - m.x0 >= 3).sort((a, b) => a.x0 - b.x0);
  const size = ms.map((m) => Math.max(m.x1 - m.x0, m.y1 - m.y0) + 1), up = ms.map((_, i) => i);
  const root = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const widest = Math.max(0, ...size);
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length && ms[j].x0 - ms[i].x0 <= widest * 1.8; j++) {
    const a = ms[i], b = ms[j], s = Math.max(size[i], size[j]);
    if (a.pol !== b.pol || s > 3 * Math.min(size[i], size[j])) continue;
    if (Math.hypot(Math.max(0, b.x0 - a.x1), Math.max(0, b.y0 - a.y1, a.y0 - b.y1)) <= s * 0.8) up[root(i)] = root(j);
  }
  const by = new Map<number, Comp[]>();
  ms.forEach((m, i) => { const r = root(i); if (!by.has(r)) by.set(r, []); by.get(r)!.push(m); });
  return [...by.values()].filter((c) => c.length >= 3).map((c) => {
    // Their pixels, a couple of thousand at most.
    const step = Math.max(1, Math.floor(c.reduce((n, m) => n + m.area, 0) / 2500)), xs: number[] = [], ys: number[] = [];
    let k = 0;
    for (const m of c) for (let y = m.y0; y <= m.y1; y++) for (let x = m.x0; x <= m.x1; x++) if (labels[y * W + x] === m.id && k++ % step === 0) { xs.push(x); ys.push(y); }
    const long = Math.hypot(Math.max(...c.map((m) => m.x1)) - Math.min(...c.map((m) => m.x0)), Math.max(...c.map((m) => m.y1)) - Math.min(...c.map((m) => m.y0)));
    return { angle: rowsRun(xs, ys, long), boxes: c.map((m) => [m.x0, m.y0, m.x1, m.y1] as [number, number, number, number]), long };
  });
}

// The way the rows run: seen along it, the ink piles up in the fewest, fullest rows. Looked for
// coarsely all the way round, then closer about the best few.
function rowsRun(xs: number[], ys: number[], long: number): number {
  const rows = new Float32Array(Math.ceil(long * 2) + 8);
  const x0 = xs[0] ?? 0, y0 = ys[0] ?? 0;
  const full = (deg: number, bin: number) => {
    const s = Math.sin(deg * RAD) / bin, c = Math.cos(deg * RAD) / bin, mid = rows.length / 2;
    rows.fill(0);
    for (let i = 0; i < xs.length; i++) {
      const v = (ys[i] - y0) * c - (xs[i] - x0) * s + mid, f = Math.floor(v), t = v - f;
      rows[f] += 1 - t; rows[f + 1] += t;
    }
    let sum = 0;
    for (const v of rows) sum += v * v;
    return sum;
  };
  let best = Array.from({ length: 45 }, (_, i) => i * 4 - 88);
  for (const [step, keep] of [[4, 4], [1, 2], [0.25, 1]]) {
    const bin = Math.max(1, long * step * RAD * 0.6);
    best = [...new Set(step === 4 ? best : best.flatMap((a) => Array.from({ length: 9 }, (_, i) => a + (i - 4) * step)))]
      .map((a) => [a, full(a, bin)] as const).sort((a, b) => b[1] - a[1] || Math.abs(a[0]) - Math.abs(b[0])).slice(0, keep).map((a) => a[0]);
  }
  const a = ((best[0] + 90) % 180 + 180) % 180 - 90;
  return a === -90 ? 90 : a;
}

// The lines of some clusters that run at `angle`: that part of the picture turned upright (small
// letters at twice the size, so turning doesn't soften them), its lines found as any others, and
// put back where they are.
export function cutTurned(rgba: Uint8ClampedArray, W: number, H: number, angle: number, boxes: Cluster["boxes"]) {
  const s = Math.sin(angle * RAD), c = Math.cos(angle * RAD);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [a, b, p, q] of boxes) for (const [x, y] of [[a, b], [p + 1, b], [a, q + 1], [p + 1, q + 1]]) {
    const u = x * c + y * s, v = y * c - x * s;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const sizes = boxes.map(([a, b, p, q]) => Math.max(p - a, q - b) + 1).sort((a, b) => a - b), mid = sizes[sizes.length >> 1];
  const z = mid < 24 && (u1 - u0) * (v1 - v0) < 4e6 ? 2 : 1, pad = Math.max(8, Math.round(mid * 0.6));
  u0 = Math.floor(u0) - pad; v0 = Math.floor(v0) - pad;
  const w = Math.ceil((u1 + pad - u0) * z), h = Math.ceil((v1 + pad - v0) * z), gray = new Uint8Array(w * h);
  const at = (x: number, y: number) => { const i = (Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))) * 4; return (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) / 256; };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = (i + 0.5) / z + u0, v = (j + 0.5) / z + v0, x = u * c - v * s - 0.5, y = u * s + v * c - 0.5;
    const X = Math.floor(x + 1e-6), Y = Math.floor(y + 1e-6), fx = Math.max(0, x - X), fy = Math.max(0, y - Y);
    gray[j * w + i] = Math.round((at(X, Y) * (1 - fx) + at(X + 1, Y) * fx) * (1 - fy) + (at(X, Y + 1) * (1 - fx) + at(X + 1, Y + 1) * fx) * fy);
  }
  const f = findIn(gray, w, h);
  const back = (i: number, j: number) => { const u = i / z + u0, v = j / z + v0; return [u * c - v * s, u * s + v * c]; };
  // Only these clusters' own lines, not what else the turned rectangle took in.
  const own = f.lines.filter((l) => l.parts.filter(([a, b, p, q]) => { const [x, y] = back((a + p + 1) / 2, (b + q + 1) / 2); return boxes.some((o) => meets([x - 1, y - 1, x + 1, y + 1], o)); }).length * 2 >= l.parts.length);
  const images = own.map((l) => lineImages(f, l));
  const lines = own.map((l): LineBox => {
    const [x, y] = back(l.x + l.w / 2, l.y + l.h / 2), dx = x - (l.x + l.w / 2) / z, dy = y - (l.y + l.h / 2) / z;
    return {
      ...l, x: l.x / z + dx, y: l.y / z + dy, w: l.w / z, h: l.h / z, top: l.top / z + dy, base: l.base / z + dy, ids: [], angle,
      parts: l.parts.map(([a, b, p, q]) => [a / z + dx, b / z + dy, (p + 1) / z - 1 + dx, (q + 1) / z - 1 + dy]),
    };
  });
  return { lines, images };
}
