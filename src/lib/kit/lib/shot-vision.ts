import { unbendPt } from "./arc";
// The Screenshot Editor's eyes, on plain pixels so it runs in the site's worker (worker.ts, job
// "shot") or in Node. Built for what screenshots are: flat colours and gentle gradients, sharp
// anti-aliased edges, text in lines, rounded boxes inside boxes.
//
// - detect: the picture's parts without a model. Flat regions are labelled (neighbours within 2
//   levels); a big one that is a rounded rectangle or an ellipse, and isn't the page itself, is a
//   box (button, chip, card, bubble, field, avatar); a thin outline round it is taken in. Lines of
//   text come from textfind.ts. What's left, grouped by nearness, is icons and pictures. Each part
//   knows the smallest box it sits in.
// - fill: the background under a hole, rebuilt from the ring round it. Rivals (a plane per
//   channel, i.e. flat or linear gradient; row and column interpolation, for stripes and borders
//   running through; a harmonic membrane) are each tried on a band of known pixels just inside the
//   ring as if it were missing, and the best predictor fills the hole. Texture synthesis only when
//   all of them are poor (a photo).
// - lift: a part cut out with soft edges. The background is rebuilt under it first; then every
//   pixel is un-mixed from it (p = B + α(C − B), C the nearest solid colour of the part), so the
//   part carries its own anti-aliasing and none of its old background.
// - recolour: the flat region under a point (or within a box), and the blended pixels at its
//   edges, moved from its colour to another by the same un-mixing; a gradient is shifted, not
//   flattened.
// - line: what retyping needs of a line of text: the background under it, how much of each pixel
//   is ink (coverage, un-mixed), and the ink's colour from the letters' solid cores.
import { findLines } from "./textfind";
import { pickLine } from "./textpick";
import { harmonic, inpaint } from "./inpaint";

export type Rect = { x: number; y: number; w: number; h: number };
export type ElemKind = "text" | "box" | "icon";
export type Elem = Rect & {
  id: number; kind: ElemKind; parent: number;
  // A box's surface colour; a line's ink polarity, letters, top and baseline.
  color?: [number, number, number]; round?: boolean;
  parts?: [number, number, number, number][]; top?: number; base?: number; dark?: boolean;
  // A turned line (degrees clockwise): its box, letters, top and baseline are as if turned upright
  // about the middle of `up` (the box upright); x, y, w, h are the box round it as it lies.
  angle?: number; up?: Rect;
  // A line on a circle (arc.ts): its letters, top, baseline and `up` are in the strip the circle's
  // band unrolls to; x, y, w, h are the box round it as it lies.
  arc?: { cx: number; cy: number; R: number; a?: number };
  // Shaped like a line of text, but nothing read there (kept as a picture part; a click offers to
  // type over it).
  suspect?: boolean;
};
// A patch of pixels at (x, y), its alpha saying which pixels it sets.
export type Patch = Rect & { px: Uint8ClampedArray };

const dist3 = (d: Uint8ClampedArray, i: number, j: number) => Math.max(Math.abs(d[i] - d[j]), Math.abs(d[i + 1] - d[j + 1]), Math.abs(d[i + 2] - d[j + 2]));

// ---------------------------------------------------------------- detect

export function detect(px: Uint8ClampedArray, W: number, H: number): Elem[] {
  const N = W * H;
  // Flat regions: union–find over 4-neighbours that differ by at most 2 in every channel. A
  // region's label is its first pixel (the smaller root always wins a join), so the labels don't
  // depend on the order of the joins. Everything per region lives in arrays indexed by that label
  // (no maps touched per pixel: a 4K picture has 8 million).
  const lab = new Int32Array(N);
  // Whole pixels as one number where the buffer allows it: equal pixels (most of a screenshot)
  // are near without looking at their channels.
  const p32 = px.byteOffset % 4 === 0 ? new Uint32Array(px.buffer, px.byteOffset, N) : null;
  const near = (i: number, j: number) => {
    if (p32 && p32[i] === p32[j]) return true;
    const p = i * 4, q = j * 4;
    let d = px[p] - px[q]; if (d > 2 || d < -2) return false;
    d = px[p + 1] - px[q + 1]; if (d > 2 || d < -2) return false;
    d = px[p + 2] - px[q + 2]; return d <= 2 && d >= -2;
  };
  // Which pixels joined the one on their left, this row and the last.
  let left = new Uint8Array(W), leftUp = new Uint8Array(W);
  for (let y = 0; y < H; y++) {
    const row = y * W;
    let upBefore = false;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      lab[i] = i;
      const l = x > 0 && near(i, i - 1);
      left[x] = l ? 1 : 0;
      // Joining the one on the left: this pixel is new, so it simply hangs under it.
      if (l) lab[i] = i - 1;
      const up = y > 0 && near(i, i - W);
      // Joined left and up, while the pixel up-left was joined to both already (the one above
      // to it, this one's left to it): nothing new is connected.
      if (up && !(l && upBefore && leftUp[x])) {
        // join(i, i − W), with path halving.
        let a = i, b = i - W;
        while (lab[a] !== a) { lab[a] = lab[lab[a]]; a = lab[a]; }
        while (lab[b] !== b) { lab[b] = lab[lab[b]]; b = lab[b]; }
        if (a !== b) { if (a < b) lab[b] = a; else lab[a] = b; }
      }
      upBefore = up;
    }
    const t = leftUp; leftUp = left; left = t;
  }
  // Every pixel to its root: a root is a region's first pixel, so by the time a pixel is reached
  // its parent (an earlier pixel) already points at the root.
  const area = new Int32Array(N);
  for (let i = 0; i < N; i++) { const r = lab[lab[i]]; lab[i] = r; area[r]++; }
  type Reg = { r: number; n: number; x0: number; y0: number; x1: number; y1: number };
  // Regions of 40 pixels or more, in the order of their first pixel.
  const regOf = new Int32Array(N).fill(-1), list: Reg[] = [];
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const r = lab[row + x];
      if (area[r] < 40) continue;
      let k = regOf[r], g: Reg;
      if (k < 0) { regOf[r] = k = list.length; list.push((g = { r, n: area[r], x0: x, y0: y, x1: x, y1: y })); continue; }
      g = list[k];
      if (x < g.x0) g.x0 = x; if (x > g.x1) g.x1 = x; if (y > g.y1) g.y1 = y;
    }
  }
  const regs = new Map<number, Reg>(list.map((g) => [g.r, g]));
  // A thick surface (not a 1-pixel outline or separator): area well over its perimeter.
  // An outline round something (a bordered button's border) is thin too: little of its box filled.
  const thick = (g: Reg) => { const w = g.x1 - g.x0 + 1, h = g.y1 - g.y0 + 1; return g.n > 3 * (w + h) && !(g.n < 10 * (w + h) && g.n < 0.3 * w * h); };
  const thickReg = new Uint8Array(list.length);
  list.forEach((g, k) => { thickReg[k] = thick(g) ? 1 : 0; });
  const surface = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const k = regOf[lab[i]]; if (k >= 0 && thickReg[k]) surface[i] = 1; }

  // Lines of text.
  const found = findLines(px, W, H);
  const out: Elem[] = [];
  let id = 1;
  // Inside a line of text: a letter's stem or bowl, unless it's nearly the line's height and as wide
  // (a switch's knob the line finder took for a letter).
  // (A knob is the background's side of the line's contrast; a bold letter's middle is the ink's.)
  const lum = (i: number) => 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  const textBox = (g: Reg) => found.lines.some((l) => g.x0 >= l.x - 1 && g.x1 <= l.x + l.w && g.y0 >= l.y - 1 && g.y1 <= l.y + l.h
    && !(g.x1 - g.x0 + 1 >= 0.6 * l.h && g.y1 - g.y0 + 1 >= 0.6 * l.h && (l.pol === "dark" ? lum(g.r) > 140 : lum(g.r) < 115)));

  // Boxes: thick surfaces shaped like a rounded rectangle or an ellipse.
  const boxes: Elem[] = [], rims = new Map<number, number>();
  for (const g of regs.values()) {
    const w = g.x1 - g.x0 + 1, h = g.y1 - g.y0 + 1;
    if (!thick(g) || w < 10 || h < 10 || w * h > 0.72 * N || textBox(g)) continue;
    // A band right across the picture is a section of the page, not a thing on it.
    if ((g.x0 === 0 && g.x1 === W - 1) || (g.y0 === 0 && g.y1 === H - 1)) continue;
    const spans: number[] = [];
    for (let y = g.y0; y <= g.y1; y++) {
      let a = -1, b = -1;
      for (let x = g.x0; x <= g.x1; x++) if (lab[y * W + x] === g.r) { if (a < 0) a = x; b = x; }
      spans.push(a < 0 ? 0 : b - a + 1);
    }
    // A rounded rectangle of some corner radius ρ (0: square corners; half the height: a pill;
    // half of both, square: a circle): each row's span as that shape predicts, the best ρ kept.
    let bestErr = Infinity, bestRho = 0;
    const m = Math.min(w, h) / 2;
    for (let k = 0; k <= 12; k++) {
      const rho = (m * k) / 12;
      let e = 0;
      spans.forEach((s, j) => {
        const dy = Math.min(j + 0.5, h - j - 0.5);
        const inset = dy >= rho ? 0 : rho - Math.sqrt(Math.max(0, rho * rho - (rho - dy) * (rho - dy)));
        e += Math.max(0, Math.abs(s - (w - 2 * inset)) - 1.5) / w;
      });
      if (e / h < bestErr) { bestErr = e / h; bestRho = rho; }
    }
    // Ellipses that aren't circles (w ≠ h) too.
    let ellErr = 0;
    spans.forEach((s, j) => { const v = ((j + 0.5) / h) * 2 - 1; ellErr += Math.max(0, Math.abs(s - w * Math.sqrt(Math.max(0, 1 - v * v))) - 1.5) / w; });
    ellErr /= h;
    const rect = bestErr < 0.06, ell = ellErr < 0.07;
    if (!rect && !ell) continue;
    // Enough of the inside is this surface (a frame of one colour round other things isn't a box).
    if (g.n < 0.35 * w * h) continue;
    const i0 = g.r * 4;
    const b: Elem = { id: id++, kind: "box", parent: 0, x: g.x0, y: g.y0, w, h, color: [px[i0], px[i0 + 1], px[i0 + 2]], round: (ell && !rect) || bestRho >= m * 0.9 };
    // Taken in: the anti-aliased rim and a thin outline (up to 3 px), while the ring round the box
    // isn't another thick surface.
    let k = 0;
    for (; k < 6; k++) {
      const x0 = b.x - 1, y0 = b.y - 1, x1 = b.x + b.w, y1 = b.y + b.h;
      if (x0 < 0 || y0 < 0 || x1 >= W || y1 >= H) break;
      let n = 0, s = 0;
      for (let x = x0; x <= x1; x++) for (const y of [y0, y1]) { n++; if (surface[y * W + x] && lab[y * W + x] !== g.r) s++; }
      for (let y = y0; y <= y1; y++) for (const x of [x0, x1]) { n++; if (surface[y * W + x] && lab[y * W + x] !== g.r) s++; }
      if (s > 0.6 * n) break;
      b.x = x0; b.y = y0; b.w += 2; b.h += 2;
    }
    rims.set(b.id, Math.max(3, k + 1));
    boxes.push(b);
  }

  // Lines of text, cleaned: a mark inside a box the line isn't inside (a switch's knob next to its
  // label) isn't a letter; pieces of one line split at a dash or a wide space are joined.
  type L = { x0: number; y0: number; x1: number; y1: number; top: number; base: number; dark: boolean; parts: [number, number, number, number][] };
  let lines: L[] = [];
  for (const l of found.lines) {
    if (l.angle) continue;
    const inBox = (p: [number, number, number, number]) => boxes.some((b) => {
      const cx = (p[0] + p[2]) / 2, cy = (p[1] + p[3]) / 2;
      const has = cx >= b.x && cx < b.x + b.w && cy >= b.y && cy < b.y + b.h;
      const holdsLine = l.x >= b.x - 1 && l.y >= b.y - 1 && l.x + l.w <= b.x + b.w + 1 && l.y + l.h <= b.y + b.h + 1;
      return has && !holdsLine;
    });
    const parts = l.parts.filter((p) => !inBox(p));
    if (!parts.length) continue;
    const x0 = Math.min(...parts.map((p) => p[0])), x1 = Math.max(...parts.map((p) => p[2])), y0 = Math.min(...parts.map((p) => p[1])), y1 = Math.max(...parts.map((p) => p[3]));
    if (x1 - x0 < 2 || y1 - y0 < 3) continue;
    lines.push({ x0, y0, x1, y1, top: l.top, base: l.base, dark: l.pol === "dark", parts });
  }
  lines.sort((a, b) => a.x0 - b.x0);
  for (let again = true; again;) {
    again = false;
    for (const a of lines) for (const b of lines) {
      if (a === b) continue;
      const rise = Math.max(a.base - a.top, b.base - b.top, 3);
      if (Math.abs(a.base - b.base) > Math.max(1, rise * 0.12) || Math.abs((a.base - a.top) - (b.base - b.top)) > rise * 0.25 || a.dark !== b.dark) continue;
      const gap = b.x0 - a.x1 - 1;
      // Small marks of the same colour standing between them at their height (the colon in
      // "SESSION : 2026-27"): punctuation set with spaces round it, one line with them.
      const bridge = lines.filter((c) => c !== a && c !== b && c.dark === a.dark && c.x0 > a.x1 && c.x1 < b.x0 && c.y0 >= Math.min(a.top, b.top) - 1 && c.y1 <= Math.max(a.base, b.base) + 1 && c.y1 - c.y0 + 1 <= rise * 0.4 && c.x1 - c.x0 + 1 <= rise * 0.4);
      if (gap < -1 || gap > rise * (bridge.length ? 1.9 : 0.9)) continue;
      // Not across a box's edge: both in the same box, or neither.
      const boxOf = (l: L) => boxes.filter((bx) => l.x0 >= bx.x && l.x1 < bx.x + bx.w && l.y0 >= bx.y && l.y1 < bx.y + bx.h).map((bx) => bx.id).join();
      if (boxOf(a) !== boxOf(b)) continue;
      a.x1 = Math.max(a.x1, b.x1); a.y0 = Math.min(a.y0, b.y0); a.y1 = Math.max(a.y1, b.y1); a.top = Math.min(a.top, b.top); a.parts.push(...bridge.flatMap((c) => c.parts), ...b.parts);
      lines = lines.filter((l) => l !== b && !bridge.includes(l));
      again = true;
      break;
    }
  }
  const inText = new Uint8Array(N);
  for (const l of lines) {
    out.push({ id: id++, kind: "text", parent: 0, x: l.x0, y: l.y0, w: l.x1 - l.x0 + 1, h: l.y1 - l.y0 + 1, parts: l.parts, top: l.top, base: l.base, dark: l.dark });
    for (let y = Math.max(0, l.y0 - 1); y <= Math.min(H - 1, l.y1 + 1); y++) for (let x = Math.max(0, l.x0 - 1); x <= Math.min(W - 1, l.x1 + 1); x++) inText[y * W + x] = 1;
  }
  out.push(...boxes);

  // Icons and pictures: what isn't a surface, text or a box's rim, grouped.
  const rim = new Uint8Array(N);
  for (const b of boxes) {
    const r = rims.get(b.id)!;
    for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
      if (x - b.x < r || b.x + b.w - 1 - x < r || y - b.y < r || b.y + b.h - 1 - y < r) rim[y * W + x] = 1;
    }
  }
  const seen = new Uint8Array(N), stack: number[] = [];
  type Comp = { x0: number; y0: number; x1: number; y1: number; n: number };
  const comps: Comp[] = [];
  for (let s = 0; s < N; s++) {
    if (seen[s] || surface[s] || inText[s] || rim[s]) continue;
    // A pixel barely off its neighbours (smooth shading) is part of a picture only next to others.
    const c: Comp = { x0: W, y0: H, x1: 0, y1: 0, n: 0 };
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!, x = i % W, y = (i - x) / W;
      c.n++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const j = Y * W + X;
        if (!seen[j] && !surface[j] && !inText[j] && !rim[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    if (c.n >= 8 && c.x1 - c.x0 >= 3 && c.y1 - c.y0 >= 3) comps.push(c);
  }
  // Near ones together (a gap under 3 px, more on bigger pictures).
  const gap = Math.max(2, Math.round(Math.min(W, H) / 400));
  comps.sort((a, b) => b.n - a.n);
  const groups: Comp[] = [];
  for (const c of comps.slice(0, 3000)) {
    let into = groups.find((g) => c.x0 <= g.x1 + gap && c.x1 >= g.x0 - gap && c.y0 <= g.y1 + gap && c.y1 >= g.y0 - gap);
    if (!into) { groups.push({ ...c }); continue; }
    into.x0 = Math.min(into.x0, c.x0); into.y0 = Math.min(into.y0, c.y0); into.x1 = Math.max(into.x1, c.x1); into.y1 = Math.max(into.y1, c.y1); into.n += c.n;
    // A grown group may now reach others.
    for (let k = groups.length - 1; k >= 0; k--) {
      const o = groups[k];
      if (o === into || !(o.x0 <= into.x1 + gap && o.x1 >= into.x0 - gap && o.y0 <= into.y1 + gap && o.y1 >= into.y0 - gap)) continue;
      into.x0 = Math.min(into.x0, o.x0); into.y0 = Math.min(into.y0, o.y0); into.x1 = Math.max(into.x1, o.x1); into.y1 = Math.max(into.y1, o.y1); into.n += o.n;
      groups.splice(k, 1);
      into = groups.find((g) => g === into)!;
    }
  }
  for (const g of groups) {
    const w = g.x1 - g.x0 + 1, h = g.y1 - g.y0 + 1;
    if (w < 6 || h < 6 || w * h > 0.8 * N) continue;
    // In the corners of a round box's square: its own soft edge or shading, not a thing of its own.
    const cx = (g.x0 + g.x1) / 2, cy = (g.y0 + g.y1) / 2;
    // Hugging a box's corner (two of its sides at once): its rounded corner's soft edge.
    const hugs = (b: Elem) => g.x0 >= b.x - 1 && g.y0 >= b.y - 1 && g.x1 <= b.x + b.w && g.y1 <= b.y + b.h
      && (g.x0 - b.x <= 4 || b.x + b.w - 1 - g.x1 <= 4) && (g.y0 - b.y <= 4 || b.y + b.h - 1 - g.y1 <= 4) && w < b.w / 3 && h < b.h / 2;
    if (boxes.some(hugs)) continue;
    if (boxes.some((b) => b.round && cx > b.x && cx < b.x + b.w && cy > b.y && cy < b.y + b.h && Math.hypot(cx - b.x - b.w / 2, cy - b.y - b.h / 2) > 0.6 * Math.min(b.w, b.h) / 2)) continue;
    out.push({ id: id++, kind: "icon", parent: 0, x: Math.max(0, g.x0 - 1), y: Math.max(0, g.y0 - 1), w: Math.min(W, g.x1 + 2) - Math.max(0, g.x0 - 1), h: Math.min(H, g.y1 + 2) - Math.max(0, g.y0 - 1) });
  }

  // Each part's parent: the smallest box round it.
  const holds = (b: Elem, e: Elem) => b !== e && e.x >= b.x - 1 && e.y >= b.y - 1 && e.x + e.w <= b.x + b.w + 1 && e.y + e.h <= b.y + b.h + 1 && b.w * b.h > e.w * e.h;
  for (const e of out) {
    let best: Elem | null = null;
    for (const b of boxes) if (holds(b, e) && (!best || b.w * b.h < best.w * best.h)) best = b;
    e.parent = best?.id ?? 0;
  }
  return out;
}

// ---------------------------------------------------------------- fill

// Grows a mask by r pixels (square), within w × h.
function grow(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  let a = m;
  for (let k = 0; k < r; k++) {
    const o = new Uint8Array(a);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (a[i]) continue;
      if ((x && a[i - 1]) || (x < w - 1 && a[i + 1]) || (y && a[i - w]) || (y < h - 1 && a[i + w]) || (x && y && a[i - w - 1]) || (x < w - 1 && y && a[i - w + 1]) || (x && y < h - 1 && a[i + w - 1]) || (x < w - 1 && y < h - 1 && a[i + w + 1])) o[i] = 1;
    }
    a = o;
  }
  return a;
}

type Filler = (px: Uint8ClampedArray, w: number, h: number, hole: Uint8Array, ring: Uint8Array) => Float32Array;

// A plane a + bx + cy per channel, fitted to the ring by least squares, twice: the second time
// without the pixels the first fit missed by far (a neighbour's edge in the ring).
const plane: Filler = (px, w, h, hole, ring) => {
  const out = new Float32Array(w * h * 3);
  let keep = ring;
  for (let pass = 0; pass < 2; pass++) {
    const coef: number[][] = [];
    for (let c = 0; c < 3; c++) {
      let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sv = 0, sxv = 0, syv = 0;
      for (let i = 0; i < w * h; i++) {
        if (!keep[i]) continue;
        const x = (i % w) / w, y = Math.floor(i / w) / h, v = px[i * 4 + c];
        n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; sv += v; sxv += x * v; syv += y * v;
      }
      if (n < 3) { coef.push([n ? sv / n : 0, 0, 0]); continue; }
      // Solve the 3×3 normal equations (Cramer), falling back to the mean when degenerate.
      const A = [[n, sx, sy], [sx, sxx, sxy], [sy, sxy, syy]], B = [sv, sxv, syv];
      const det = (M: number[][]) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
      const D = det(A);
      if (Math.abs(D) < 1e-9) { coef.push([sv / n, 0, 0]); continue; }
      coef.push([0, 1, 2].map((k) => det(A.map((row, r) => row.map((v, j) => (j === k ? B[r] : v)))) / D));
    }
    for (let i = 0; i < w * h; i++) {
      const x = (i % w) / w, y = Math.floor(i / w) / h;
      for (let c = 0; c < 3; c++) out[i * 3 + c] = coef[c][0] + coef[c][1] * x + coef[c][2] * y;
    }
    if (pass === 0) {
      const errs: number[] = [];
      for (let i = 0; i < w * h; i++) if (ring[i]) errs.push(Math.max(...[0, 1, 2].map((c) => Math.abs(px[i * 4 + c] - out[i * 3 + c]))));
      errs.sort((a, b) => a - b);
      const cut = Math.max(4, 3 * (errs[errs.length >> 1] ?? 0));
      keep = new Uint8Array(ring);
      let k = 0;
      for (let i = 0; i < w * h; i++) if (ring[i] && Math.max(...[0, 1, 2].map((c) => Math.abs(px[i * 4 + c] - out[i * 3 + c]))) > cut) { keep[i] = 0; k++; }
      if (!k) break;
    }
  }
  return out;
};

// Along each row (or column): the nearest known pixels on both sides of the hole, joined straight.
const along = (vertical: boolean): Filler => (px, w, h, hole) => {
  const out = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = px[i * 4 + c];
  const n = vertical ? w : h, len = vertical ? h : w;
  const at = (l: number, k: number) => (vertical ? k * w + l : l * w + k);
  for (let l = 0; l < n; l++) {
    let k = 0;
    while (k < len) {
      if (!hole[at(l, k)]) { k++; continue; }
      const a = k - 1;
      while (k < len && hole[at(l, k)]) k++;
      const b = k;
      for (let j = a + 1; j < b; j++) {
        const t = (j - a) / (b - a);
        for (let c = 0; c < 3; c++) {
          const va = a >= 0 ? px[at(l, a) * 4 + c] : b < len ? px[at(l, b) * 4 + c] : 0;
          const vb = b < len ? px[at(l, b) * 4 + c] : va;
          out[at(l, j) * 3 + c] = va + (vb - va) * t;
        }
      }
    }
  }
  return out;
};

const membrane: Filler = (px, w, h, hole) => {
  const o = harmonic(px, w, h, hole), out = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = o[i * 4 + c];
  return out;
};

const FILLERS: [string, Filler][] = [["plane", plane], ["rows", along(false)], ["cols", along(true)], ["membrane", membrane]];

// Fills `hole` (one byte a pixel) in a w × h crop `px`, in place; says which method won and how
// far off it was on the check band (mean absolute error, levels).
export function fillHole(px: Uint8ClampedArray, w: number, h: number, hole: Uint8Array): { method: string; err: number } {
  const R = 5;
  const reach = grow(hole, w, h, R), ring = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (reach[i] && !hole[i]) ring[i] = 1;
  // The check: the hole grown by 2 is filled from the ring beyond it, and the 2-pixel band (known)
  // compared with what each method put there.
  const big = grow(hole, w, h, 2), outer = new Uint8Array(w * h);
  const far = grow(big, w, h, R);
  for (let i = 0; i < w * h; i++) if (far[i] && !big[i]) outer[i] = 1;
  let best = { method: "plane", err: Infinity, f: plane };
  for (const [name, f] of FILLERS) {
    const guess = f(px, w, h, big, outer);
    let e = 0, n = 0;
    for (let i = 0; i < w * h; i++) if (big[i] && !hole[i]) { n++; for (let c = 0; c < 3; c++) e += Math.abs(guess[i * 3 + c] - px[i * 4 + c]); }
    const err = n ? e / n / 3 : 0;
    // Simpler wins ties (a plane over a membrane).
    if (err < best.err - 0.05) best = { method: name, err, f };
  }
  if (best.err > 10) {
    // A photo or texture: copied in patch by patch.
    const o = inpaint(px, w, h, hole, "patch");
    for (let i = 0; i < w * h; i++) if (hole[i]) { px[i * 4] = o[i * 4]; px[i * 4 + 1] = o[i * 4 + 1]; px[i * 4 + 2] = o[i * 4 + 2]; px[i * 4 + 3] = 255; }
    return { method: "texture", err: best.err };
  }
  const v = best.f(px, w, h, hole, ring);
  for (let i = 0; i < w * h; i++) if (hole[i]) { px[i * 4] = v[i * 3]; px[i * 4 + 1] = v[i * 3 + 1]; px[i * 4 + 2] = v[i * 3 + 2]; px[i * 4 + 3] = 255; }
  return { method: best.method, err: best.err };
}

// ---------------------------------------------------------------- lift

// `shape`: which pixels of the crop may belong to the part (1) — a box's or line's rectangle, or
// the user's freehand outline. `hard`: take everything inside (a photo), not just what differs
// from the background.
export function lift(px: Uint8ClampedArray, w: number, h: number, shape: Uint8Array, hard = false): { cut: Uint8ClampedArray; fill: Uint8ClampedArray; method: string } {
  const bg = new Uint8ClampedArray(px);
  // First pass: the background guessed from round the whole shape.
  const r0 = fillHole(bg, w, h, shape);
  const textured = r0.method === "texture";
  const cut = new Uint8ClampedArray(w * h * 4), fill = new Uint8ClampedArray(w * h * 4);
  if (hard || textured) {
    for (let i = 0; i < w * h; i++) if (shape[i]) {
      for (let c = 0; c < 3; c++) { cut[i * 4 + c] = px[i * 4 + c]; fill[i * 4 + c] = bg[i * 4 + c]; }
      cut[i * 4 + 3] = 255; fill[i * 4 + 3] = 255;
    }
    return { cut, fill, method: r0.method };
  }
  // What differs from that background is the part; the hole is that, grown by one pixel (the
  // anti-aliased rim), and the background is rebuilt again round just it.
  const d = new Float32Array(w * h);
  const own = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!shape[i]) continue;
    d[i] = Math.hypot(px[i * 4] - bg[i * 4], px[i * 4 + 1] - bg[i * 4 + 1], px[i * 4 + 2] - bg[i * 4 + 2]);
    if (d[i] > 6) own[i] = 1;
  }
  const hole = grow(own, w, h, 1), near = grow(shape, w, h, 1);
  for (let i = 0; i < w * h; i++) if (!near[i]) hole[i] = 0;
  const bg2 = new Uint8ClampedArray(px);
  const r = fillHole(bg2, w, h, hole);
  // Un-mixing: each pixel against the most solid pixel of the part near it.
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!hole[i]) continue;
    const B = [bg2[i * 4], bg2[i * 4 + 1], bg2[i * 4 + 2]], P = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]];
    const dp = Math.hypot(P[0] - B[0], P[1] - B[1], P[2] - B[2]);
    let C = P, dc = dp;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const X = x + dx, Y = y + dy;
      if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const j = Y * w + X;
      if (!hole[j]) continue;
      const q = [px[j * 4], px[j * 4 + 1], px[j * 4 + 2]];
      // Measured against this pixel's own background, so a gradient doesn't fool it.
      const dq = Math.hypot(q[0] - B[0], q[1] - B[1], q[2] - B[2]);
      if (dq > dc) { dc = dq; C = q; }
    }
    let a = 0;
    if (dc > 1) {
      const v = [C[0] - B[0], C[1] - B[1], C[2] - B[2]];
      a = ((P[0] - B[0]) * v[0] + (P[1] - B[1]) * v[1] + (P[2] - B[2]) * v[2]) / (dc * dc);
    }
    a = a < 0.03 ? 0 : a > 0.97 ? 1 : a;
    // A pixel that is its own solid colour keeps it; a blended one takes the solid colour it blends.
    const col = a >= 1 || dc - dp < 2 ? P : C;
    cut[i * 4] = col[0]; cut[i * 4 + 1] = col[1]; cut[i * 4 + 2] = col[2]; cut[i * 4 + 3] = Math.round(a * 255);
    fill[i * 4] = bg2[i * 4]; fill[i * 4 + 1] = bg2[i * 4 + 1]; fill[i * 4 + 2] = bg2[i * 4 + 2]; fill[i * 4 + 3] = 255;
  }
  return { cut, fill, method: r.method };
}

// ---------------------------------------------------------------- recolour

// The region of colour round (sx, sy) in a crop, within `tol`, or every such pixel (`all`); moved
// to `to`, its edges un-mixed. Returns the changed pixels (alpha 255 where changed).
export function recolor(px: Uint8ClampedArray, w: number, h: number, sx: number, sy: number, to: [number, number, number], tol: number, all: boolean): Uint8ClampedArray {
  const s0 = (sy * w + sx) * 4, S = [px[s0], px[s0 + 1], px[s0 + 2]];
  const near = (i: number) => Math.max(Math.abs(px[i * 4] - S[0]), Math.abs(px[i * 4 + 1] - S[1]), Math.abs(px[i * 4 + 2] - S[2])) <= tol;
  const reg = new Uint8Array(w * h);
  if (all) { for (let i = 0; i < w * h; i++) if (near(i)) reg[i] = 1; }
  else {
    // Flooded through neighbours close to each other as well as to the seed, so a gradient fill
    // is followed but an anti-aliased edge stops it.
    const st = [sy * w + sx];
    reg[st[0]] = 1;
    while (st.length) {
      const i = st.pop()!, x = i % w, y = (i - x) / w;
      for (const [X, Y] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const j = Y * w + X;
        if (reg[j] || !near(j) || dist3(px, i * 4, j * 4) > 6) continue;
        reg[j] = 1; st.push(j);
      }
    }
  }
  const out = new Uint8ClampedArray(w * h * 4), dS = [to[0] - S[0], to[1] - S[1], to[2] - S[2]];
  const band = grow(reg, w, h, 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!band[i]) continue;
    let a = 1;
    if (!reg[i]) {
      // The colour it blends S with: the pixel near it farthest from S.
      let N = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]], dn = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const j = (Y * w + X) * 4, dd = Math.hypot(px[j] - S[0], px[j + 1] - S[1], px[j + 2] - S[2]);
        if (dd > dn) { dn = dd; N = [px[j], px[j + 1], px[j + 2]]; }
      }
      const v = [S[0] - N[0], S[1] - N[1], S[2] - N[2]], vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
      a = vv < 1 ? 0 : ((px[i * 4] - N[0]) * v[0] + (px[i * 4 + 1] - N[1]) * v[1] + (px[i * 4 + 2] - N[2]) * v[2]) / vv;
      a = Math.max(0, Math.min(1, a));
      if (a < 0.04) continue;
    }
    for (let c = 0; c < 3; c++) out[i * 4 + c] = px[i * 4 + c] + dS[c] * a;
    out[i * 4 + 3] = 255;
  }
  return out;
}

// ---------------------------------------------------------------- line (for retyping)

// `parts`: the letters' boxes in the crop. Returns the background under the line (filled where
// the letters were), each pixel's ink coverage (0–1), and the ink colour.
export function line(px: Uint8ClampedArray, w: number, h: number, parts: [number, number, number, number][], guide?: Uint8Array): { bg: Uint8ClampedArray; cover: Float32Array; ink: [number, number, number]; hole: Uint8Array; method: string } {
  const letters = guide ?? new Uint8Array(w * h);
  // (Whole pixels: a box drawn by hand has fractional edges, and a fractional index marks nothing.)
  if (!guide) for (const [a, b, c, d] of parts) for (let y = Math.max(0, Math.floor(b)); y <= Math.min(h - 1, Math.ceil(d)); y++) for (let x = Math.max(0, Math.floor(a)); x <= Math.min(w - 1, Math.ceil(c)); x++) letters[y * w + x] = 1;
  // Grown by a pixel, more for big lettering: a heading's soft edges and shading reach well past
  // the marks its letters were found by.
  const hs = parts.map(([, b, , d]) => d - b + 1).sort((a, b) => a - b), mid = hs[hs.length >> 1] ?? 0;
  const hole = grow(letters, w, h, Math.max(1, Math.round(mid * 0.06)));
  // A halo, outline or shadow round the letters (a poster's light glow round dark words) reaches
  // past their boxes: what still stands out from the background in a thin band round them, and
  // touches them, is cleared too, or the old words' outline would show round the new ones.
  // (The band is narrow, so a box's border or the next line beside them is left alone.)
  if (!guide) {
    const R = Math.max(2, Math.round(mid * 0.2)), band = grow(hole, w, h, R), est = new Uint8ClampedArray(px);
    fillHole(est, w, h, band);
    const seen = new Uint8Array(w * h), halo = new Uint8Array(w * h), st: number[] = [];
    for (let i = 0; i < w * h; i++) if (hole[i]) { seen[i] = 1; st.push(i); }
    while (st.length) {
      const i = st.pop()!, x = i % w, y = (i - x) / w;
      for (const [X, Y] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const j = Y * w + X;
        if (seen[j] || !band[j]) continue;
        seen[j] = 1;
        if (Math.max(Math.abs(px[j * 4] - est[j * 4]), Math.abs(px[j * 4 + 1] - est[j * 4 + 1]), Math.abs(px[j * 4 + 2] - est[j * 4 + 2])) > 16) { halo[j] = 1; st.push(j); }
      }
    }
    // (With its soft rim: a pixel more.)
    const rim = grow(halo, w, h, 1);
    for (let i = 0; i < w * h; i++) if (rim[i] && band[i]) hole[i] = 1;
    // Marks in the letters' own colour just beside them (a comma, a full stop, an accent the
    // boxes missed): cleared too. Left at the hole's edge, the fill would drag them into a streak.
    const ds: [number, number][] = [];
    for (let i = 0; i < w * h; i++) if (letters[i]) ds.push([Math.abs(px[i * 4] - est[i * 4]) + Math.abs(px[i * 4 + 1] - est[i * 4 + 1]) + Math.abs(px[i * 4 + 2] - est[i * 4 + 2]), i]);
    ds.sort((a, b) => b[0] - a[0]);
    const k = ds.slice(0, Math.max(3, Math.floor(ds.length * 0.05)));
    const inkC = [0, 1, 2].map((c) => { const v = k.map(([, i]) => px[i * 4 + c]).sort((a, b) => a - b); return v[v.length >> 1] ?? 0; });
    const inky = (i: number) => { const di = Math.abs(px[i * 4] - inkC[0]) + Math.abs(px[i * 4 + 1] - inkC[1]) + Math.abs(px[i * 4 + 2] - inkC[2]); const db = Math.abs(px[i * 4] - est[i * 4]) + Math.abs(px[i * 4 + 1] - est[i * 4 + 1]) + Math.abs(px[i * 4 + 2] - est[i * 4 + 2]); return db > 24 && di < db; };
    const reach = grow(hole, w, h, 2), mark = new Uint8Array(w * h), q: number[] = [];
    for (let i = 0; i < w * h; i++) if (reach[i] && !hole[i] && band[i] && inky(i)) { mark[i] = 1; q.push(i); }
    while (q.length) {
      const i = q.pop()!, x = i % w, y = (i - x) / w;
      for (const [X, Y] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const j = Y * w + X;
        if (mark[j] || hole[j] || !band[j] || !inky(j)) continue;
        mark[j] = 1; q.push(j);
      }
    }
    const mr = grow(mark, w, h, 1);
    for (let i = 0; i < w * h; i++) if (mr[i] && band[i]) hole[i] = 1;
  }
  const bg = new Uint8ClampedArray(px);
  const r = fillHole(bg, w, h, hole);
  // The ink: the pixels farthest from the background (the letters' solid middles).
  const ds: [number, number][] = [];
  for (let i = 0; i < w * h; i++) if (hole[i]) ds.push([Math.hypot(px[i * 4] - bg[i * 4], px[i * 4 + 1] - bg[i * 4 + 1], px[i * 4 + 2] - bg[i * 4 + 2]), i]);
  ds.sort((a, b) => b[0] - a[0]);
  const top = ds.slice(0, Math.max(3, Math.floor(ds.length * 0.08))).filter(([d]) => d >= ds[0][0] * 0.85);
  const ink: [number, number, number] = [0, 1, 2].map((c) => { const v = top.map(([, i]) => px[i * 4 + c]).sort((a, b) => a - b); return v[v.length >> 1] ?? 0; }) as [number, number, number];
  const cover = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!hole[i]) continue;
    const v = [ink[0] - bg[i * 4], ink[1] - bg[i * 4 + 1], ink[2] - bg[i * 4 + 2]], vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
    if (vv < 1) continue;
    const a = ((px[i * 4] - bg[i * 4]) * v[0] + (px[i * 4 + 1] - bg[i * 4 + 1]) * v[1] + (px[i * 4 + 2] - bg[i * 4 + 2]) * v[2]) / vv;
    cover[i] = Math.max(0, Math.min(1, a));
  }
  return { bg, cover, ink, hole, method: r.method };
}

// ---------------------------------------------------------------- worker job

export type ShotJob =
  | { op: "detect"; px: Uint8ClampedArray; w: number; h: number }
  | { op: "lift"; px: Uint8ClampedArray; w: number; h: number; shape: Uint8Array; hard?: boolean }
  | { op: "recolor"; px: Uint8ClampedArray; w: number; h: number; sx: number; sy: number; to: [number, number, number]; tol: number; all: boolean }
  | { op: "line"; px: Uint8ClampedArray; w: number; h: number; guide?: Uint8Array; parts: [number, number, number, number][] }
  | { op: "pickBatch"; px: Uint8ClampedArray; w: number; h: number; seeds: { x: number; y: number; curve?: boolean }[] }
  | { op: "pick"; px: Uint8ClampedArray; w: number; h: number; x: number; y: number };

export function run(job: ShotJob): { out: unknown; transfer: ArrayBuffer[] } {
  if (job.op === "detect") return { out: detect(job.px, job.w, job.h), transfer: [] };
  if (job.op === "lift") { const r = lift(job.px, job.w, job.h, job.shape, job.hard); return { out: r, transfer: [r.cut.buffer as ArrayBuffer, r.fill.buffer as ArrayBuffer] }; }
  if (job.op === "pickBatch") {
    const out: NonNullable<ReturnType<typeof pickLine>>[] = [];
    for (const seed of job.seeds) {
      if (out.some((line) => {
        if (seed.curve && !line.arc) return false;
        const [u, v] = line.arc ? unbendPt(line.arc, seed.x, seed.y) : [seed.x, seed.y];
        return u >= line.up.x && u <= line.up.x + line.up.w && v >= line.top && v <= line.base;
      })) continue;
      const line = pickLine(job.px, job.w, job.h, seed.x, seed.y);
      if (line && (!seed.curve || line.arc) && line.letters >= 3 && line.up.h <= 2.6 * (line.base - line.top)) out.push(line);
    }
    return { out, transfer: out.map((line) => line.image.data.buffer as ArrayBuffer) };
  }
  if (job.op === "pick") { const r = pickLine(job.px, job.w, job.h, job.x, job.y); return { out: r, transfer: r ? [r.image.data.buffer as ArrayBuffer] : [] }; }
  if (job.op === "recolor") { const r = recolor(job.px, job.w, job.h, job.sx, job.sy, job.to, job.tol, job.all); return { out: r, transfer: [r.buffer as ArrayBuffer] }; }
  const r = line(job.px, job.w, job.h, job.parts, job.guide);
  return { out: r, transfer: [r.bg.buffer as ArrayBuffer, r.cover.buffer as ArrayBuffer] };
}

export function handle(data: ShotJob & { id: number }) {
  try {
    const { out, transfer } = run(data);
    (self as unknown as Worker).postMessage({ id: data.id, out }, transfer);
  } catch (e) {
    self.postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e) });
  }
}
