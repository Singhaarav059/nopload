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
};

export type Found0 = { lines: LineBox[]; W: number; H: number; dark: Uint8Array; light: Uint8Array; labels: Int32Array; gray: Uint8Array };

// The square's half-size: marks thinner than 2R+1 pixels are kept (body text and bold labels),
// anything wider is background. Kept small so the square never bridges the gaps between letters
// and lines; thicker headings are found on the picture halved and quartered (findLines).
const R = 4;
// Grey levels a mark must stand out by: to be part of one, and at its strongest.
const LOW = 20, PEAK = 34;

// Running max or min over a window of 2r+1 along rows (step 1) or columns (step W), van Herk / Gil-Werman.
function pass(src: Uint8Array, W: number, H: number, r: number, max: boolean, vertical: boolean): Uint8Array {
  const out = new Uint8Array(W * H);
  const n = vertical ? H : W, lines = vertical ? W : H, k = 2 * r + 1;
  const f = new Uint8Array(n + 2 * r), g = new Uint8Array(n + 2 * r), h = new Uint8Array(n + 2 * r);
  const pad = max ? 0 : 255;
  const op = max ? (a: number, b: number) => (a > b ? a : b) : (a: number, b: number) => (a < b ? a : b);
  for (let l = 0; l < lines; l++) {
    const at = (i: number) => (vertical ? i * W + l : l * W + i);
    const m = n + 2 * r;
    for (let i = 0; i < m; i++) { const j = i - r; f[i] = j < 0 || j >= n ? pad : src[at(j)]; }
    for (let i = 0; i < m; i++) g[i] = i % k === 0 ? f[i] : op(g[i - 1], f[i]);
    for (let i = m - 1; i >= 0; i--) h[i] = i % k === k - 1 || i === m - 1 ? f[i] : op(h[i + 1], f[i]);
    // out[j] = op over f[j .. j+2r] = op(h[j], g[j+2r]).
    for (let j = 0; j < n; j++) out[at(j)] = op(h[j], g[j + 2 * r]);
  }
  return out;
}
const filter = (src: Uint8Array, W: number, H: number, r: number, max: boolean) => pass(pass(src, W, H, r, max, false), W, H, r, max, true);

// The dark marks (closing − picture) and the light ones (picture − opening).
export function topHats(gray: Uint8Array, W: number, H: number, r = R) {
  const closing = filter(filter(gray, W, H, r, true), W, H, r, false);
  const opening = filter(filter(gray, W, H, r, false), W, H, r, true);
  const dark = new Uint8Array(W * H), light = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) { dark[i] = closing[i] - gray[i]; light[i] = gray[i] - opening[i]; }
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
function standsOut(c: Comp, gray: Uint8Array, top: Uint8Array, labels: Int32Array, W: number, H: number) {
  const pad = Math.max(3, Math.round((c.y1 - c.y0 + 1) * 0.5));
  const x0 = Math.max(0, c.x0 - pad), x1 = Math.min(W - 1, c.x1 + pad), y0 = Math.max(0, c.y0 - pad), y1 = Math.min(H - 1, c.y1 + pad);
  hist.fill(0);
  // Big boxes are sampled.
  const step = (x1 - x0 + 1) * (y1 - y0 + 1) > 40000 ? 3 : 1;
  for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) hist[gray[y * W + x] >> 2]++;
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
export function findLines(rgba: Uint8ClampedArray, W: number, H: number): Found0 {
  const gray = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) gray[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
  const full = detect(gray, W, H);
  const lines = [...full.lines];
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
    for (const l of detect(g, w, h, false).lines) {
      const s: LineBox = {
        x: l.x * k, y: l.y * k, w: l.w * k, h: l.h * k, top: l.top * k, base: l.base * k, pol: l.pol, ids: [], ink: l.ink,
        parts: l.parts.map(([a, b, c, d]) => [a * k, b * k, c * k + k - 1, d * k + k - 1]),
      };
      // Only what's too big for the finer look: capitals well over the square.
      // Only what's too big for the finer look (capitals well over the square), and lettering,
      // not a solid shape (a chip or pill seen whole at this size).
      if (s.base - s.top < 7 * k || s.ink > 0.6) continue;
      const over = lines.filter((o) => {
        const ix = Math.min(o.x + o.w, s.x + s.w) - Math.max(o.x, s.x), iy = Math.min(o.y + o.h, s.y + s.h) - Math.max(o.y, s.y);
        return ix > 0 && iy > 0 && ix * iy > 0.25 * Math.min(o.w * o.h, s.w * s.h);
      });
      // The finer look saw this line whole: it stays. Saw it in pieces (strokes too thick to
      // keep whole, holes taken for letters): the coarser line takes their place.
      // Only lines of its own polarity count as pieces: a light word on a small dark chip is
      // the word, not a dark "letter" the size of the chip.
      const m = s.h * 0.2;
      const same = over.filter((o) => o.pol === s.pol);
      // One finer line as wide as it: the finer look saw it whole.
      const pieces = !same.some((o) => o.w >= 0.85 * s.w);
      // A word of the other polarity inside it (light words on a dark chip) is real text: kept.
      const word = over.some((o) => o.pol !== s.pol && o.w > 0.3 * s.w);
      if (over.length && (!pieces || word || over.some((o) => o.x < s.x - m || o.y < s.y - m || o.x + o.w > s.x + s.w + m || o.y + o.h > s.y + s.h + m))) continue;
      for (const o of over) lines.splice(lines.indexOf(o), 1);
      lines.push(s);
    }
  }
  lines.sort((a, b) => a.y - b.y || a.x - b.x);
  return { ...full, lines, gray };
}

function detect(gray: Uint8Array, W: number, H: number, strays0 = true): Omit<Found0, "gray"> {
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
    if (!standsOut(c, gray, c.pol === "dark" ? dark : light, labels, W, H)) c.ok = false;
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
      if (b.pol !== a.pol) held.push(b);
      else framed++;
    }
    // An outline round marks of its own colour (a button's or field's border round its words):
    // no letter holds others whole.
    if (framed >= 2 && a.area < 0.3 * (a.x1 - a.x0 + 1) * (a.y1 - a.y0 + 1)) { a.ok = false; continue; }
    if (!held.length) continue;
    const sized = held.filter((b) => b.y1 - b.y0 + 1 >= 0.25 * (a.y1 - a.y0 + 1));
    const beside = sized.some((p) => sized.some((q) => q !== p && q.x0 > p.x1 && Math.min(p.y1, q.y1) > Math.max(p.y0, q.y0)));
    // A word whose letters touch is one mark: a hole is never that much wider than tall.
    const word = sized.some((b) => b.x1 - b.x0 + 1 > 2.2 * (b.y1 - b.y0 + 1));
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
  for (const l of rows) {
    let host: Line | null = null, gap = Infinity;
    for (const k of kept) {
      if (k.pol !== l.pol || l.hMax >= k.hMax * 0.55 || !near(k, l.x0, l.y0, l.x1, l.y1) || l.x1 - l.x0 >= k.hMax * 1.5) continue;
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
        return (w <= 3 && h > top * 1.2) || (thin(c) && h > top * 1.6);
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
  return { lines: boxes, W, H, dark, light, labels };
}

// One line cut out for the reader: dark letters on white whatever their colours were, only this
// line's letters (a neighbour's reaching into the crop, a button's edge, are left out), enlarged
// so its capitals are about `cap` pixels tall, with a white margin.
export function lineImage(f: Found0, l: LineBox, cap = 34): { w: number; h: number; data: Uint8Array } {
  const { W, H, labels, gray } = f, sign = l.pol === "dark" ? -1 : 1;
  const own = new Set(l.ids), scaled = !l.ids.length;
  const rise = Math.max(4, l.base - l.top);
  const pad = Math.ceil(rise * 0.35);
  const x0 = Math.max(0, l.x - pad), y0 = Math.max(0, l.y - pad), x1 = Math.min(W - 1, l.x + l.w - 1 + pad), y1 = Math.min(H - 1, l.y + l.h - 1 + pad);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  // Within reach of this line's letters (their soft edges count); everything else white.
  // A line found on the reduced picture: its whole box (dots and accents weren't looked for there).
  const g2 = scaled ? Math.max(2, Math.round(rise * 0.08)) : 2;
  const reach = new Uint8Array(cw * ch);
  for (const [a, b, c, d] of scaled ? [[l.x, l.y - Math.round(rise * 0.15), l.x + l.w - 1, l.y + l.h - 1]] : l.parts) for (let y = Math.max(y0, b - g2); y <= Math.min(y1, d + g2); y++) for (let x = Math.max(x0, a - g2); x <= Math.min(x1, c + g2); x++) reach[(y - y0) * cw + x - x0] = 1;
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
    if (!reach[k] || (!scaled && lab && !own.has(lab))) continue;
    crop[k] = Math.max(0, Math.min(1, ((gray[i] - paper) * sign) / span));
  }
  // Enlarged (bilinear) to the reader's favourite size, never shrunk below the original.
  const s = Math.max(1, Math.min(8, cap / rise));
  const m = Math.round(cap * 0.6);
  const ow = Math.round(cw * s) + 2 * m, oh = Math.round(ch * s) + 2 * m;
  const data = new Uint8Array(ow * oh).fill(255);
  for (let y = 0; y < oh - 2 * m; y++) {
    const sy = Math.min(ch - 1, Math.max(0, (y + 0.5) / s - 0.5)), ya = Math.floor(sy), yb = Math.min(ch - 1, ya + 1), fy = sy - ya;
    for (let x = 0; x < ow - 2 * m; x++) {
      const sx = Math.min(cw - 1, Math.max(0, (x + 0.5) / s - 0.5)), xa = Math.floor(sx), xb = Math.min(cw - 1, xa + 1), fx = sx - xa;
      const v = (crop[ya * cw + xa] * (1 - fx) + crop[ya * cw + xb] * fx) * (1 - fy) + (crop[yb * cw + xa] * (1 - fx) + crop[yb * cw + xb] * fx) * fy;
      data[(y + m) * ow + x + m] = Math.round(255 * (1 - v));
    }
  }
  return { w: ow, h: oh, data };
}

// ---------- reading each line ----------

// Tesseract, one line at a time (page segmentation 7); a line it can't make out or isn't sure
// of is read again as raw text (13), which short words alone (a button's "OK") often need.
const LINE = { tessedit_pageseg_mode: "7", preserve_interword_spaces: "1", user_defined_dpi: "300" };
const RAW = { ...LINE, tessedit_pageseg_mode: "13" };
type Read = { text: string; conf: number };
type Page = { confidence: number; blocks: { paragraphs: { lines: { words: { text: string }[] }[] }[] }[] | null };
function textOf(page: Page): Read {
  const words = (page.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words.map((w) => w.text))));
  // Stray marks the reader sometimes adds at the ends (a quote for a chip's edge, a bar for a border).
  const text = words.join(" ").replace(/\s+/g, " ").trim().replace(/^[‘’'`|_~»«]+(?=[\p{L}\p{N}])/u, "").replace(/(?<=[\p{L}\p{N}])[‘’`|_~]+$/u, "");
  return { text, conf: page.confidence };
}
// Something worth offering: letters or figures, read with some confidence (more for a letter or two alone).
const meaningful = (r: Read) => /[\p{L}\p{N}]/u.test(r.text) && r.conf >= (r.text.replace(/\s/g, "").length <= 2 ? 60 : 35);

export type LineRead = { line: LineBox; text: string; conf: number };

export async function readEachLine(rgba: Uint8ClampedArray, W: number, H: number, lang: string, signal?: AbortSignal): Promise<LineRead[]> {
  const found = findLines(rgba, W, H);
  if (!found.lines.length) return [];
  const { engine } = await import("@/lib/pdf/ocr");
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 2 : 2;
  const n = Math.max(1, Math.min(3, cores - 1, Math.ceil(found.lines.length / 6)));
  const images = found.lines.map((l) => lineImage(found, l));
  const reader = await engine.create(lang, n, signal, LINE);
  let raw: Awaited<ReturnType<typeof engine.create>> | null = null;
  let reads: Read[];
  try {
    reads = await Promise.all(images.map(async (g) => textOf(await reader.recognise(g))));
    const again = reads.map((r, i) => (!meaningful(r) || r.conf < 70 ? i : -1)).filter((i) => i >= 0);
    if (again.length && !signal?.aborted) {
      raw = await engine.create(lang, 1, signal, RAW);
      for (const i of again) {
        const r = textOf(await raw.recognise(images[i]));
        if (meaningful(r) && (!meaningful(reads[i]) || r.conf > reads[i].conf + 5)) reads[i] = r;
      }
    }
  } finally {
    await reader.stop();
    await raw?.stop();
  }
  signal?.throwIfAborted();
  return found.lines.map((line, i) => ({ line, ...reads[i] })).filter((r) => meaningful(r));
}
