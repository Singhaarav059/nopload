// The Screenshot Editor's part finder as it was before it was made fast (12-09): every pixel
// labelled one by one, the morphology over the whole picture. Kept only for the tests, which check
// that src/lib/kit/lib/shot-vision.ts's detect() finds exactly the same parts and lines.
// (Copied from shot-vision.ts and textfind.ts at 9453698e; not to be changed.)
import { findLines } from "./reference-textfind.ts";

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
  arc?: { cx: number; cy: number; R: number };
};
// A patch of pixels at (x, y), its alpha saying which pixels it sets.
export type Patch = Rect & { px: Uint8ClampedArray };

const dist3 = (d: Uint8ClampedArray, i: number, j: number) => Math.max(Math.abs(d[i] - d[j]), Math.abs(d[i + 1] - d[j + 1]), Math.abs(d[i + 2] - d[j + 2]));

// ---------------------------------------------------------------- detect

export function detect(px: Uint8ClampedArray, W: number, H: number): Elem[] {
  const N = W * H;
  // Flat regions: union–find over 4-neighbours that differ by at most 2 in every channel.
  const par = new Int32Array(N);
  for (let i = 0; i < N; i++) par[i] = i;
  const find = (i: number) => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  const join = (a: number, b: number) => { a = find(a); b = find(b); if (a !== b) { if (a < b) par[b] = a; else par[a] = b; } };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (x && dist3(px, i * 4, (i - 1) * 4) <= 2) join(i, i - 1);
    if (y && dist3(px, i * 4, (i - W) * 4) <= 2) join(i, i - W);
  }
  const lab = new Int32Array(N), area = new Map<number, number>();
  for (let i = 0; i < N; i++) { const r = find(i); lab[i] = r; area.set(r, (area.get(r) ?? 0) + 1); }
  type Reg = { r: number; n: number; x0: number; y0: number; x1: number; y1: number };
  const regs = new Map<number, Reg>();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const r = lab[y * W + x], n = area.get(r)!;
    if (n < 40) continue;
    let g = regs.get(r);
    if (!g) regs.set(r, (g = { r, n, x0: x, y0: y, x1: x, y1: y }));
    if (x < g.x0) g.x0 = x; if (x > g.x1) g.x1 = x; if (y < g.y0) g.y0 = y; if (y > g.y1) g.y1 = y;
  }
  // A thick surface (not a 1-pixel outline or separator): area well over its perimeter.
  // An outline round something (a bordered button's border) is thin too: little of its box filled.
  const thick = (g: Reg) => { const w = g.x1 - g.x0 + 1, h = g.y1 - g.y0 + 1; return g.n > 3 * (w + h) && !(g.n < 10 * (w + h) && g.n < 0.3 * w * h); };
  const surface = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const g = regs.get(lab[i]); if (g && thick(g)) surface[i] = 1; }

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
