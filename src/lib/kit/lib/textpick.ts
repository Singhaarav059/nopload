// The line of text under a point, found from that point alone: what the Screenshot & Image
// Editor does when a person clicks on words. It doesn't depend on any look at the whole picture
// having found the line first (that look, textfind.ts, misses lines of posters and photos as
// often as not: thick headings, shaded letters, compression noise). Here the click says where the
// text is; the line is followed out from it.
//
// 1. The ink. A few colours near the point are tried as the letters' ink (the colour under it,
//    and the colours that stand out from it nearby); each is judged by the line it gives.
// 2. The letters. Pixels close to the ink's colour (closer than to the background round them)
//    make a mask; its connected pieces are the candidate letters.
// 3. The line. From the piece under the point, letters are taken one at a time to the left and
//    right: about as tall, near enough along the way the line runs, and close to where the line,
//    as far as it's known, says the next letter should be. The way is re-fitted as letters are
//    added, so a line that turns or curves is followed round. Dots, accents and punctuation then
//    join the letters they sit with.
// 4. Its path: level, turned (a straight line at an angle) or on a circle, whichever fits.
// 5. What reading and retyping need, in the line's own upright frame: the letters' boxes, top and
//    baseline, and the line cut out as black letters on white for the reader.
//
// Plain arithmetic on the pixels, deterministic, in the site's worker (worker.ts, job "shot").
import { bendPt, fitCircle, unbendPt } from "./arc";

export type ArcInk = { x: number; y: number; scale: number; image: Gray };
export type Gray = { w: number; h: number; data: Uint8Array };
export type Picked = {
  // The box round the line as it lies in the picture.
  x: number; y: number; w: number; h: number;
  // Its path: level; turned by `angle` degrees clockwise about the middle of `up`; or on a circle.
  arcInk?: ArcInk;
  angle?: number; arc?: { cx: number; cy: number; R: number; a?: number };
  // In the upright frame (the picture's own for a level line): its box, its letters' boxes, the
  // top of its capitals and its baseline.
  up: { x: number; y: number; w: number; h: number };
  parts: [number, number, number, number][]; top: number; base: number;
  dark: boolean; ink: [number, number, number];
  // The line for the reader: black letters on white, capitals about 40 px tall.
  image: Gray;
  letters: number;
  // The letter under the point: its pixels (one byte each, non-zero where it is) over a box of the
  // picture, for choosing it alone.
  letter: { x: number; y: number; w: number; h: number; d: Uint8Array };
};

type Comp = { id: number; x0: number; y0: number; x1: number; y1: number; n: number; cx: number; cy: number };

const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
const d3 = (a: ArrayLike<number>, i: number, c: readonly number[]) => Math.hypot(a[i] - c[0], a[i + 1] - c[1], a[i + 2] - c[2]);

// The median colour of the pixels in a list.
function median(px: Uint8ClampedArray, idx: number[]): [number, number, number] {
  return [0, 1, 2].map((c) => { const v = idx.map((i) => px[i * 4 + c]).sort((a, b) => a - b); return v[v.length >> 1] ?? 0; }) as [number, number, number];
}

export function pickLine(px: Uint8ClampedArray, W: number, H: number, x: number, y: number): Picked | null {
  x = Math.max(0, Math.min(W - 1, Math.round(x))); y = Math.max(0, Math.min(H - 1, Math.round(y)));
  // Candidate inks: the colour under the point, and the colours standing out from it near it.
  const near = (r: number) => { const out: number[] = []; for (let j = Math.max(0, y - r); j <= Math.min(H - 1, y + r); j++) for (let i = Math.max(0, x - r); i <= Math.min(W - 1, x + r); i++) out.push(j * W + i); return out; };
  const here = median(px, near(1));
  const inks: [number, number, number][] = [here];
  // (Darker and lighter apart: a click on a letter's soft edge or between words sits between the
  // ink and the paper, and both are wanted.)
  const L0 = lum(...here);
  for (const r of [8, 16, 28]) {
    const ring = near(r).filter((i) => d3(px, i * 4, here) > 40);
    for (const side of [-1, 1]) {
      const part = ring.filter((i) => (lum(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) - L0) * side > 0);
      if (part.length < 4) continue;
      // The farthest of them: the solid middle of that colour.
      part.sort((a, b) => d3(px, b * 4, here) - d3(px, a * 4, here));
      const c = median(px, part.slice(0, Math.max(4, Math.ceil(part.length * 0.3))));
      if (!inks.some((k) => Math.hypot(k[0] - c[0], k[1] - c[1], k[2] - c[2]) < 30)) inks.push(c);
    }
  }
  let best: (Picked & { score: number }) | null = null;
  for (const ink of inks) {
    const r = lineFor(px, W, H, x, y, ink);
    if (r && (!best || r.score > best.score)) best = r;
  }
  if (!best) return null;
  const { score, ...rest } = best;
  void score;
  return rest;
}

// The line a given ink makes through the point, with how good a line it is.
function lineFor(px: Uint8ClampedArray, W: number, H: number, x: number, y: number, ink: [number, number, number]): (Picked & { score: number }) | null {
  // The background round the ink: the commonest colour near the point that's well away from it.
  const R0 = 60, bgs: number[] = [];
  for (let j = Math.max(0, y - R0); j <= Math.min(H - 1, y + R0); j += 2) for (let i = Math.max(0, x - R0); i <= Math.min(W - 1, x + R0); i += 2) { const k = j * W + i; if (d3(px, k * 4, ink) > 60) bgs.push(k); }
  if (bgs.length < 20) return null;
  const bg = median(px, bgs);
  const span = Math.hypot(ink[0] - bg[0], ink[1] - bg[1], ink[2] - bg[2]);
  if (span < 45) return null;
  // The mask: nearer the ink than halfway to the background. Each pixel's coverage too (how far
  // from the background towards the ink), for cutting the line out with soft edges.
  const N = W * H, mask = new Uint8Array(N), vx = ink[0] - bg[0], vy = ink[1] - bg[1], vz = ink[2] - bg[2], vv = vx * vx + vy * vy + vz * vz;
  const cover = (k: number) => { const i = k * 4; return Math.max(0, Math.min(1, ((px[i] - bg[0]) * vx + (px[i + 1] - bg[1]) * vy + (px[i + 2] - bg[2]) * vz) / vv)); };
  const thr = span * 0.5;
  for (let k = 0; k < N; k++) { const i = k * 4; if (Math.abs(px[i] - ink[0]) < thr && Math.abs(px[i + 1] - ink[1]) < thr && Math.abs(px[i + 2] - ink[2]) < thr && d3(px, i, ink) < thr) mask[k] = 1; }
  // Its connected pieces (8-neighbours), labelled.
  const lab = new Int32Array(N), comps: Comp[] = [], stack = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    if (!mask[s] || lab[s]) continue;
    const id = comps.length + 1, c: Comp = { id, x0: W, y0: H, x1: -1, y1: -1, n: 0, cx: 0, cy: 0 };
    let sp = 0; stack[sp++] = s; lab[s] = id;
    while (sp) {
      const k = stack[--sp], kx = k % W, ky = (k - kx) / W;
      c.n++; c.cx += kx; c.cy += ky;
      if (kx < c.x0) c.x0 = kx; if (kx > c.x1) c.x1 = kx; if (ky < c.y0) c.y0 = ky; if (ky > c.y1) c.y1 = ky;
      for (let dy = -1; dy <= 1; dy++) { const yy = ky + dy; if (yy < 0 || yy >= H) continue; for (let dx = -1; dx <= 1; dx++) { const xx = kx + dx; if (xx < 0 || xx >= W) continue; const j = yy * W + xx; if (mask[j] && !lab[j]) { lab[j] = id; stack[sp++] = j; } } }
    }
    c.cx /= c.n; c.cy /= c.n;
    comps.push(c);
  }
  const tall = (c: Comp) => c.y1 - c.y0 + 1, wide = (c: Comp) => c.x1 - c.x0 + 1;
  // Too big to be lettering (the page, a panel), too small to be any of it, or line art: a thin
  // stroke running far (a border, a rule, a ribbon's edge) fills little of its box.
  const sane = (c: Comp) => c.n >= 6 && tall(c) <= H * 0.5 && !(wide(c) > W * 0.9) && !(Math.max(tall(c), wide(c)) > 6 * Math.max(2, c.n / Math.max(tall(c), wide(c))) && c.n < 0.12 * tall(c) * wide(c));
  // The pieces under and near the point, nearest first: each is tried as the line's first letter.
  const seeds: Comp[] = [], seen = new Set<number>();
  for (let r = 0; r <= 80 && seeds.length < 5; r++) for (let j = y - r; j <= y + r; j++) for (let i = x - r; i <= x + r; i++) {
    if ((Math.abs(i - x) !== r && Math.abs(j - y) !== r) || i < 0 || j < 0 || i >= W || j >= H) continue;
    const l = lab[j * W + i];
    if (l && !seen.has(l)) { seen.add(l); if (sane(comps[l - 1])) seeds.push(comps[l - 1]); }
  }
  let best: (Picked & { score: number }) | null = null;
  for (const seed of seeds) {
    const r = fromSeed(seed);
    // (A nearer seed wins a tie: it's what was clicked.)
    if (r && (!best || r.score > best.score * 1.05)) best = r;
  }
  // A tight seal often has word-sized gaps and near-vertical glyphs at its
  // sides. A straight continuation through neighbours stops too early there.
  if (!best || best.letters < 15) {
    for (const seed of seeds.slice(0, 3)) {
      const h = tall(seed);
      if (h < 9 || h > 110) continue;
      const candidates = comps.filter((c) => sane(c) && tall(c) >= h * 0.33 && tall(c) <= h * 2.8 &&
        Math.hypot(c.cx - seed.cx, c.cy - seed.cy) <= Math.min(470, h * 17));
      const nearby = candidates.filter((c) => c !== seed)
        .sort((a, b) => Math.hypot(a.cx - seed.cx, a.cy - seed.cy) - Math.hypot(b.cx - seed.cx, b.cy - seed.cy)).slice(0, 30);
      let ring: { parts: Comp[]; arc: NonNullable<Picked["arc"]>; score: number } | null = null;
      for (let i = 0; i < nearby.length; i++) for (let j = i + 1; j < nearby.length; j++) {
        const points = [seed, nearby[i], nearby[j]];
        const c = fitCircle(points.map((p) => p.cx), points.map((p) => p.cy));
        if (!c || c.r < h * 2 || c.r > Math.min(540, h * 17)) continue;
        const lower = c.cy < seed.cy;
        // Joined words on the lower half of a ribbon form wide components.
        const joined = lower && points.every((p) => wide(p) >= 1.35 * tall(p));
        if (!joined && c.r > Math.min(240, h * 9)) continue;
        if (lower && !joined) continue;
        const sign = lower ? -1 : 1;
        const a = Math.atan2(sign * (seed.cx - c.cx), sign * (c.cy - seed.cy));
        const arc = { cx: c.cx, cy: c.cy, R: sign * c.r, a };
        const sorted = candidates.flatMap((part) => {
          const [u, v] = unbendPt(arc, part.cx, part.cy);
          if (Math.abs(v) > h * 0.4) return [];
          const a = arc.a + u / arc.R;
          const half = (Math.abs(Math.cos(a)) * wide(part) + Math.abs(Math.sin(a)) * tall(part)) / 2;
          return [{ part, u, v, half }];
        }).sort((a, b) => a.u - b.u);
        const k = sorted.findIndex(({ part }) => part === seed);
        if (k < 0) continue;
        let lo = k, hi = k;
        const gap = (left: number, right: number) =>
          sorted[right].u - sorted[right].half - sorted[left].u - sorted[left].half;
        while (lo > 0 && gap(lo - 1, lo) <= h * 0.8) lo--;
        while (hi + 1 < sorted.length && gap(hi, hi + 1) <= h * 0.8) hi++;
        const run = sorted.slice(lo, hi + 1);
        const span = (sorted[hi].u - sorted[lo].u) / c.r;
        if (joined) {
          if (run.length < 3 || span < 0.38 || span > 1.7 ||
              Math.abs(sorted[hi].part.cx - sorted[lo].part.cx) < 3 * h) continue;
        } else if (run.length < 5 || span < 1.1 || span > 3.7) continue;
        const error = run.reduce((s, p) => s + Math.abs(p.v), 0) / run.length;
        const score = run.length * (1 - error / h);
        if (!ring || score > ring.score) {
          arc.a += (sorted[hi].u + sorted[lo].u) / (2 * arc.R);
          ring = { parts: run.map(({ part }) => part), arc, score };
        }
      }
      if (ring) {
        // Level words already found stay as they are unless the ring runs through their own letters:
        // three stray letters near a short word always lie on some circle.
        const own = best && !best.arc && !best.angle ? best.parts : [];
        const kept = own.filter(([x0, y0, x1, y1]) => ring!.parts.some((c) => c.cx >= x0 - 1 && c.cx <= x1 + 1 && c.cy >= y0 - 1 && c.cy <= y1 + 1)).length;
        // And four or more letters standing on one flat baseline are a level line: on a circle the
        // outer ones would stand off it.
        const feet = own.map((q) => q[3]).sort((a, b) => a - b), foot = feet[feet.length >> 1];
        const off = feet.map((v) => Math.abs(v - foot)).sort((a, b) => a - b);
        const level = feet.length >= 4 && off[Math.floor(off.length * 0.6)] <= Math.max(1, h * 0.06);
        const candidate = !level && kept >= own.length * 0.8 ? fromSeed(seed, ring) : null;
        if (candidate && (!best || candidate.letters >= best.letters + 2 || (ring.arc.R < 0 && !best.arc && candidate.letters >= best.letters))) best = candidate;
      }
    }
  }
  return best;

  function fromSeed(seed: Comp, ring?: { parts: Comp[]; arc: NonNullable<Picked["arc"]> }): (Picked & { score: number }) | null {

  // The line through the seed, followed both ways. `h`: the letters' height so far.
  const grow = (h: number) => {
    const chain: Comp[] = [seed!], used = new Set<number>([seed!.id]);
    // Where the line runs at an end: through the last few letters' middles.
    const way = (end0: Comp[], dir: 1 | -1) => {
      const end = end0.filter((c) => tall(c) >= 0.5 * h);
      if (end.length < 2) return { ux: dir, uy: 0 };
      const a = end[0], b = end[end.length - 1], L = Math.hypot(b.cx - a.cx, b.cy - a.cy) || 1;
      return { ux: ((b.cx - a.cx) / L), uy: ((b.cy - a.cy) / L) };
    };
    const letter = (c: Comp) => sane(c) && tall(c) >= 0.3 * h && tall(c) <= 2.1 * h && c.n >= 0.04 * h * h;
    for (const dir of [1, -1] as const) {
      for (let guard = 0; guard < 400; guard++) {
        const tail = dir === 1 ? chain.slice(-6) : chain.slice(0, 6).reverse();
        const last = tail[tail.length - 1];
        const { ux, uy } = way(tail, dir);
        // Its far edge along the way, and the next letter expected past it.
        const reach = (c: Comp) => Math.max(...[[c.x0, c.y0], [c.x1, c.y0], [c.x0, c.y1], [c.x1, c.y1]].map(([px2, py2]) => (px2 - last.cx) * ux + (py2 - last.cy) * uy));
        const edge = reach(last);
        let pick: Comp | null = null, pd = Infinity;
        for (const c of comps) {
          // Letters; and small marks set within the line (a colon, a full stop, a hyphen), which
          // carry it on across the space round them.
          const small = !letter(c) && c.n >= 2 && tall(c) < 0.5 * h && wide(c) < 0.8 * h;
          if (used.has(c.id) || (!letter(c) && !small)) continue;
          const along = (c.cx - last.cx) * ux + (c.cy - last.cy) * uy, across = -(c.cx - last.cx) * uy + (c.cy - last.cy) * ux;
          if (along <= 0) continue;
          // Its near edge: how far past this letter's far edge it starts.
          const nearEdge = Math.min(...[[c.x0, c.y0], [c.x1, c.y0], [c.x0, c.y1], [c.x1, c.y1]].map(([px2, py2]) => (px2 - last.cx) * ux + (py2 - last.cy) * uy));
          const gap = nearEdge - edge;
          if (gap > (small ? 0.7 : 1.25) * h || gap < -0.6 * h) continue;
          // On the line: its middle near where the line runs, allowing for letters of other heights.
          if (Math.abs(across) > (small ? 0.5 * h : 0.45 * h + Math.abs(tall(c) - tall(last)) * 0.5)) continue;
          const score = Math.max(0, gap) + Math.abs(across) * 1.5;
          if (score < pd) { pd = score; pick = c; }
        }
        if (!pick) break;
        used.add(pick.id);
        if (dir === 1) chain.push(pick); else chain.unshift(pick);
      }
    }
    return { chain, used };
  };
  // The height from the seed, then from the letters found with it (the seed may be a small one).
  let h = tall(seed);
  let g = ring ? { chain: ring.parts, used: new Set(ring.parts.map((part) => part.id)) } : grow(h);
  for (let it = 0; !ring && it < 2; it++) {
    const hs = g.chain.map(tall).sort((a, b) => a - b), mh = hs[Math.floor(hs.length * 0.6)];
    if (Math.abs(mh - h) < 0.15 * h) break;
    h = mh; g = grow(h);
  }
  const main = g.chain.filter((c) => ring || tall(c) >= 0.5 * h || c === seed);
  if (main.length < 2) return null;
  // A box's or pill's side at an end of the line (an outline's arc taller than the letters, filling
  // little of its box): not a letter, though it's the letters' colour.
  for (;;) {
    const ends = [main[0], main[main.length - 1]].filter((c) => !ring && main.length > 2 && tall(c) > 1.25 * h && c.n < 0.3 * tall(c) * wide(c));
    if (!ends.length) break;
    for (const e of ends) { main.splice(main.indexOf(e), 1); g.used.delete(e.id); }
  }

  // The path: a straight line, or a circle when that fits clearly better and the line bends.
  const xs = main.map((c) => c.cx), ys = main.map((c) => c.cy), n = main.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n, my = ys.reduce((s, v) => s + v, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
  let ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  // Text reads left to right: the angle within ±90°.
  if (ang > Math.PI / 2) ang -= Math.PI; if (ang < -Math.PI / 2) ang += Math.PI;
  const lineErr = Math.sqrt(main.reduce((s, c) => s + (-(c.cx - mx) * Math.sin(ang) + (c.cy - my) * Math.cos(ang)) ** 2, 0) / n);
  const circ = n >= 5 ? fitCircle(xs, ys) : null;
  const sag = circ ? (() => { const L = Math.hypot(xs[n - 1] - xs[0], ys[n - 1] - ys[0]); return circ.r - Math.sqrt(Math.max(0, circ.r * circ.r - (L / 2) ** 2)); })() : 0;
  const curved = !!ring || (!!circ && circ.err < 0.6 * lineErr && sag > 0.35 * h && circ.r > 1.5 * h);
  const deg = (ang * 180) / Math.PI;
  const level = !curved && Math.abs(deg) < 2;

  // The upright frame: picture → frame and back.
  let toUp: (X: number, Y: number) => [number, number];
  let arc: Picked["arc"];
  if (curved) {
    arc = ring?.arc ?? { cx: circ!.cx, cy: circ!.cy, R: my < circ!.cy ? circ!.r : -circ!.r };
    toUp = (X, Y) => unbendPt(arc!, X, Y);
  } else if (level) toUp = (X, Y) => [X, Y];
  else {
    const c = Math.cos(-ang), s = Math.sin(-ang);
    toUp = (X, Y) => [mx + (X - mx) * c - (Y - my) * s, my + (X - mx) * s + (Y - my) * c];
  }

  // Each letter's pixels in the upright frame: its box there.
  const box = (c: Comp): [number, number, number, number] => {
    if (level) return [c.x0, c.y0, c.x1, c.y1];
    let a = Infinity, b = Infinity, p = -Infinity, q = -Infinity;
    for (let yy = c.y0; yy <= c.y1; yy++) for (let xx = c.x0; xx <= c.x1; xx++) if (lab[yy * W + xx] === c.id) {
      for (const [ox, oy] of [[0, 0], [1, 1]]) { const [u, v] = toUp(xx + ox, yy + oy); if (u < a) a = u; if (v < b) b = v; if (u > p) p = u; if (v > q) q = v; }
    }
    return [a, b, p - 1, q - 1];
  };
  let boxes = main.map(box);
  // A turned line's angle, set by its baseline: the middles it was first fitted through drift with
  // the letters' heights (an l's is higher than an o's), its letters' feet don't.
  if (!arc && !level && main.length >= 3) {
    const feet = boxes.filter((b, i) => tall(main[i]) >= 0.5 * h).map((b) => [(b[0] + b[2]) / 2, b[3]] as const);
    const fm = [...feet].map((f) => f[1]).sort((a, b) => a - b)[feet.length >> 1];
    const on = feet.filter((f) => Math.abs(f[1] - fm) < 0.15 * h);
    if (on.length >= 3) {
      const n2 = on.length, su = on.reduce((t, f) => t + f[0], 0) / n2, sv = on.reduce((t, f) => t + f[1], 0) / n2;
      let num = 0, den = 0;
      for (const [u, v] of on) { num += (u - su) * (v - sv); den += (u - su) ** 2; }
      if (den > 0) {
        ang += Math.atan(num / den);
        const c = Math.cos(-ang), s2 = Math.sin(-ang);
        toUp = (X, Y) => [mx + (X - mx) * c - (Y - my) * s2, my + (X - mx) * s2 + (Y - my) * c];
        boxes = main.map(box);
      }
    }
  }
  // Dots, accents and punctuation: small pieces of the ink inside the line's band (a little above
  // it for accents), not part of another line.
  const top0 = Math.min(...boxes.map((b) => b[1])), bot0 = Math.max(...boxes.map((b) => b[3])), left0 = Math.min(...boxes.map((b) => b[0])), right0 = Math.max(...boxes.map((b) => b[2]));
  // (The letters' baseline, roughly, from their feet: a low quantile, as descenders go below.)
  const feet0 = boxes.filter((_, i) => tall(main[i]) >= 0.5 * h).map((q) => q[3]).sort((a, b) => a - b), base0 = feet0[Math.floor((feet0.length - 1) * 0.4)] ?? bot0;
  const extra: Comp[] = [];
  for (const c of comps) {
    if ((g.used.has(c.id) && main.includes(c)) || c.n < 2 || tall(c) > 0.9 * h || wide(c) > 1.2 * h) continue;
    // (Taller than a dot, it's a narrow mark: a bold comma or semicolon reaches most of the
    // small letters' height; a letter that tall is wider.)
    if (tall(c) > 0.6 * h && wide(c) > 0.45 * h) continue;
    const [u, v] = toUp(c.cx, c.cy);
    if (!(u >= left0 && u <= right0 && v >= top0 - 0.45 * h && v <= bot0 + 0.15 * h)) continue;
    // Wholly under the baseline (in the room a heading's descenders leave): a comma's or a
    // full stop's tail only, not the small letters of a word set under the line ("on").
    if (v - tall(c) / 2 > base0 + 0.05 * h && tall(c) > 0.25 * h && wide(c) > 0.2 * h) continue;
    extra.push(c);
  }
  const all = [...main, ...extra], parts = all.map((c, i) => (i < boxes.length ? boxes[i] : box(c)));
  // The baseline (descenders reach below it: a low quantile of the bottoms), then the top of the
  // tallest letters standing on it (capitals and ascenders; not a p's or y's top, which is the
  // small letters').
  const bottoms = boxes.filter((b, i) => tall(main[i]) >= 0.5 * h).map((b) => b[3] + 1).sort((a, b) => a - b);
  const base = bottoms[Math.floor((bottoms.length - 1) * 0.4)] ?? bot0 + 1;
  const standing = boxes.filter((b) => b[3] + 1 <= base + 0.15 * h).map((b) => base - b[1]).sort((a, b) => a - b);
  const top = standing.length ? base - standing[Math.floor((standing.length - 1) * 0.85)] : top0;
  const ux0 = Math.min(...parts.map((p) => p[0])), uy0 = Math.min(...parts.map((p) => p[1])), ux1 = Math.max(...parts.map((p) => p[2])), uy1 = Math.max(...parts.map((p) => p[3]));
  const up = { x: ux0, y: uy0, w: ux1 - ux0 + 1, h: uy1 - uy0 + 1 };

  // Back to the picture: the box round the line as it lies.
  const fromUp = (u: number, v: number): [number, number] => {
    if (arc) return bendPt(arc, u, v);
    if (level) return [u, v];
    const c = Math.cos(ang), s = Math.sin(ang);
    return [mx + (u - mx) * c - (v - my) * s, my + (u - mx) * s + (v - my) * c];
  };
  let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity;
  for (let i = 0; i <= 16; i++) for (const v of [up.y, up.y + up.h]) { const [X, Y] = fromUp(up.x + (up.w * i) / 16, v); X0 = Math.min(X0, X); Y0 = Math.min(Y0, Y); X1 = Math.max(X1, X); Y1 = Math.max(Y1, Y); }

  // A turned line's frame is turned about the middle of its upright box (as the editor turns it
  // back): moved so that middle lies where the box's middle is in the picture.
  let shift = [0, 0];
  if (!arc && !level) {
    const [cx, cy] = fromUp(up.x + up.w / 2, up.y + up.h / 2);
    shift = [cx - (up.x + up.w / 2), cy - (up.y + up.h / 2)];
  }
  // For the reader: the line's letters only (soft-edged), black on white, upright, capitals ~40 px.
  const own = new Set(all.map((c) => c.id));
  const rise = Math.max(4, base - top), s = Math.max(0.5, Math.min(6, 40 / rise)), m = Math.round(0.5 * rise);
  const iw = Math.max(1, Math.round((up.w + 2 * m) * s)), ih = Math.max(1, Math.round((up.h + 2 * m) * s)), img = new Uint8Array(iw * ih).fill(255);
  for (let j = 0; j < ih; j++) for (let i = 0; i < iw; i++) {
    const [X, Y] = fromUp(up.x - m + (i + 0.5) / s, up.y - m + (j + 0.5) / s);
    const xi = Math.round(X - 0.5), yi = Math.round(Y - 0.5);
    if (xi < 0 || yi < 0 || xi >= W || yi >= H) continue;
    // A pixel of one of the line's letters, or the soft edge right beside one.
    let mine = false;
    for (let dy = -1; dy <= 1 && !mine; dy++) for (let dx = -1; dx <= 1 && !mine; dx++) { const xx = xi + dx, yy = yi + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && own.has(lab[yy * W + xx])) mine = true; }
    if (mine) img[j * iw + i] = Math.round(255 * (1 - cover(yi * W + xi)));
  }
  // How good a line: letters of one height in a row (one piece alone, or pieces scattered in
  // height, are weak).
  const hs = main.map(tall), hm = hs.reduce((a, b) => a + b, 0) / hs.length;
  const spread = Math.sqrt(hs.reduce((a, b) => a + (b - hm) ** 2, 0) / hs.length) / hm;
  // The point must be on this line: within its letters' run and between a little over its
  // capitals and a little under its baseline. (A click on a button's padding, beside its words,
  // is a click on the button.)
  const [pu, pv] = toUp(x, y), rs = Math.max(2, base - top);
  if (!(pu >= up.x - 0.12 * rs && pu <= up.x + up.w + 0.12 * rs && pv >= top - 0.25 * rs && pv <= base + 0.2 * rs)) return null;
  const score = main.length * (1 - Math.min(0.8, spread)) + (span / 255);
  // The letter under the point (with its dot or accent), as its pixels in the picture: the ink
  // and the soft edge right beside it, not the background round it.
  const at = main.reduce((b, c, i) => { const q = boxes[i], dd = pu < q[0] ? q[0] - pu : pu > q[2] ? pu - q[2] : 0; return dd < b.d ? { c, q, d: dd } : b; }, { c: main[0], q: boxes[0], d: Infinity });
  const mine = [at.c, ...extra.filter((c) => { const [u] = toUp(c.cx, c.cy); return u >= at.q[0] - 1 && u <= at.q[2] + 1; })], ids = new Set(mine.map((c) => c.id));
  const lx0 = Math.max(0, Math.min(...mine.map((c) => c.x0)) - 1), ly0 = Math.max(0, Math.min(...mine.map((c) => c.y0)) - 1);
  const lx1 = Math.min(W - 1, Math.max(...mine.map((c) => c.x1)) + 1), ly1 = Math.min(H - 1, Math.max(...mine.map((c) => c.y1)) + 1);
  const lw = lx1 - lx0 + 1, lh = ly1 - ly0 + 1, ld = new Uint8Array(lw * lh);
  for (let j = 0; j < lh; j++) for (let i = 0; i < lw; i++) {
    const X = lx0 + i, Y = ly0 + j, k = Y * W + X;
    if (ids.has(lab[k])) { ld[j * lw + i] = 1; continue; }
    if (cover(k) < 0.08) continue;
    for (let dy = -1; dy <= 1 && !ld[j * lw + i]; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = X + dx, yy = Y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && ids.has(lab[yy * W + xx])) { ld[j * lw + i] = 1; break; } }
  }
  return {
    letter: { x: lx0, y: ly0, w: lw, h: lh, d: ld },
    x: X0, y: Y0, w: X1 - X0, h: Y1 - Y0,
    ...(arc ? { arc, arcInk: { x: up.x - m, y: up.y - m, scale: s, image: { w: iw, h: ih, data: img } } } : level ? {} : { angle: (ang * 180) / Math.PI }),
    up: { ...up, x: up.x + shift[0], y: up.y + shift[1] },
    parts: parts.map(([a, b, c, d]) => [a + shift[0], b + shift[1], c + shift[0], d + shift[1]] as [number, number, number, number]),
    top: top + shift[1], base: base + shift[1], dark: lum(...ink) < lum(...bg), ink,
    image: { w: iw, h: ih, data: img }, letters: main.length, score,
  };
  }
}
