// Reads EAN-13, UPC-A and EAN-8 shop barcodes from RGBA pixels, for browsers
// without BarcodeDetector (Firefox, Safari, Chrome on Windows and Linux).
// Scans a few rows across the middle of the picture, either way up, and
// accepts a code only when every digit fits its bar pattern and the check
// digit is right.

// Widths (space, bar, space, bar) of the left-hand odd-parity ("L") digits.
// The right-hand digits use the same widths starting with a bar; the
// even-parity ("G") digits are the L widths reversed.
export const L = ["3211", "2221", "2122", "1411", "1132", "1231", "1114", "1312", "1213", "3112"].map((s) => [...s].map(Number));
export const G = L.map((p) => [...p].reverse());
// The parity of EAN-13's six left digits gives its first digit.
const FIRST = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

export type Barcode = { value: string; format: "ean_13" | "upc_a" | "ean_8" };

// The closest digit to four runs, and how far off it is (in modules).
export function digit(runs: number[], set: number[][][]): { d: number; set: number; err: number } {
  const total = runs[0] + runs[1] + runs[2] + runs[3];
  let best = { d: -1, set: 0, err: Infinity };
  set.forEach((patterns, s) => patterns.forEach((p, d) => {
    let err = 0;
    for (let i = 0; i < 4; i++) err += Math.abs((runs[i] * 7) / total - p[i]);
    if (err < best.err) best = { d, set: s, err };
  }));
  return best;
}

// Each guard bar is about one module wide.
const guardOk = (runs: number[], unit: number) => runs.every((r) => r > unit * 0.4 && r < unit * 1.9);

const checksumOk = (digits: number[]) => {
  const body = digits.slice(0, -1).reverse();
  const sum = body.reduce((a, d, i) => a + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === digits[digits.length - 1];
};

const MAX_DIGIT_ERR = 1.6;

// `runs` alternate bar and space, starting with the first bar of the start
// guard; `quiet` is the width of the space before it.
function tryAt(runs: number[], quiet: number, half: 6 | 4): Barcode | null {
  const count = 3 + half * 4 + 5 + half * 4 + 3;
  if (runs.length < count) return null;
  const modules = half === 6 ? 95 : 67;
  const width = runs.slice(0, count).reduce((a, b) => a + b, 0);
  const unit = width / modules;
  if (quiet < unit * 3) return null;
  if (!guardOk(runs.slice(0, 3), unit)) return null;
  const mid = 3 + half * 4;
  if (!guardOk(runs.slice(mid, mid + 5), unit) || !guardOk(runs.slice(count - 3, count), unit)) return null;
  // Both halves are read against L and G: read backwards (an upside-down
  // code), right-hand digits look like G and left-hand L digits like G too.
  const read = (from: number) => {
    const ds: number[] = [], ps: string[] = [];
    for (let i = 0; i < half; i++) {
      const r = digit(runs.slice(from + i * 4, from + 4 + i * 4), [L, G]);
      if (r.err > MAX_DIGIT_ERR) return null;
      ds.push(r.d);
      ps.push(r.set ? "G" : "L");
    }
    return { ds, ps };
  };
  const a = read(3), b = read(mid + 5);
  if (!a || !b) return null;
  let left = a.ds, leftParity = a.ps.join(""), right = b.ds;
  // Forwards, EAN-13 always starts with an L digit and EAN-8 is all L, so a
  // first half of only G digits means the code was read backwards.
  if (a.ps.every((x) => x === "G")) {
    // Backwards: the right half came first. Reversing a digit's widths swaps L and G.
    left = [...b.ds].reverse();
    leftParity = [...b.ps].reverse().map((x) => (x === "G" ? "L" : "G")).join("");
    right = [...a.ds].reverse();
  } else if (!b.ps.every((x) => x === "L")) return null;
  if (half === 4) {
    const digits = [...left, ...right];
    return leftParity === "LLLL" && checksumOk(digits) ? { value: digits.join(""), format: "ean_8" } : null;
  }
  const first = FIRST.indexOf(leftParity);
  if (first < 0) return null;
  const digits = [first, ...left, ...right];
  if (!checksumOk(digits)) return null;
  return first === 0 ? { value: digits.slice(1).join(""), format: "upc_a" } : { value: digits.join(""), format: "ean_13" };
}

// Bars and spaces along one row of grey levels, measured between edges
// found to a fraction of a pixel (where the level crosses the threshold), so
// a module 2.6 pixels wide isn't read as 2 or 3. The threshold follows the
// local light, so shading across a photo doesn't merge bars. `startDark`
// tells whether the first run is a bar.
export function runsOf(row: Float32Array): { runs: number[]; startDark: boolean } {
  const w = row.length;
  let lo = 255, hi = 0;
  for (const v of row) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (hi - lo < 40) return { runs: [], startDark: false };
  const half = Math.max(8, Math.round(w / 16));
  const t = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    let a = 255, b = 0;
    for (let k = Math.max(0, x - half); k <= Math.min(w - 1, x + half); k++) { const v = row[k]; if (v < a) a = v; if (v > b) b = v; }
    t[x] = b - a < (hi - lo) / 3 ? (lo + hi) / 2 : (a + b) / 2;
  }
  const runs: number[] = [];
  const startDark = row[0] < t[0];
  let dark = startDark, edge = 0;
  for (let x = 1; x < w; x++) {
    if (row[x] < t[x] === dark) continue;
    const d0 = row[x - 1] - t[x - 1], d1 = row[x] - t[x];
    const at = x - 1 + (d0 === d1 ? 0.5 : d0 / (d0 - d1));
    runs.push(at - edge);
    edge = at;
    dark = !dark;
  }
  runs.push(w - edge);
  return { runs, startDark };
}

export function scanRuns(runs: number[], startDark: boolean): Barcode | null {
  // Every dark run is a possible start guard.
  for (let i = startDark ? 0 : 1; i < runs.length; i += 2) {
    const quiet = i === 0 ? Infinity : runs[i - 1];
    const rest = runs.slice(i);
    const hit = tryAt(rest, quiet, 6) ?? tryAt(rest, quiet, 4);
    if (hit) return hit;
  }
  return null;
}

// ---- Out-of-focus codes ----
// Blurred until the thin bars run together there are no edges to measure, but each digit is one
// of a few known shapes: blurred the same way, the right ones still fit the line best. Every
// digit starts and ends with a known bar or space, so its neighbours don't have to be guessed.
const S = 4; // samples per module
const BLURS = [0.35, 0.5, 0.65, 0.8, 1]; // sigma, in modules
const bitsOf = (widths: number[], first: 0 | 1) => widths.flatMap((n, i) => Array<number>(n).fill((first + i) % 2));
function smear(bits: number[], sigma: number, before: number[], after: number[]): Float32Array {
  const all = [...before, ...bits, ...after], out = new Float32Array(bits.length * S);
  for (let i = 0; i < out.length; i++) {
    const at = before.length + (i + 0.5) / S;
    let v = 0, n = 0;
    for (let k = 0; k < all.length; k++) { const d = (k + 0.5 - at) / sigma, g = Math.exp(-0.5 * d * d); v += g * all[k]; n += g; }
    out[i] = v / n;
  }
  return out;
}
type Shapes = { left: Float32Array[]; right: Float32Array[]; start: Float32Array; middle: Float32Array; end: Float32Array };
let shapes: Shapes[] | null = null;
const shapesOf = () => (shapes ??= BLURS.map((b) => ({
  // 0–9 as L, then 0–9 as G; the right half as R.
  left: [...L, ...G].map((w) => smear(bitsOf(w, 0), b, [0.5, 1], [0, 0.5])),
  right: L.map((w) => smear(bitsOf(w, 1), b, [0.5, 0], [1, 0.5])),
  start: smear([1, 0, 1], b, [0, 0, 0], [0, 0.5]),
  middle: smear([0, 1, 0, 1, 0], b, [0.5, 1], [1, 0.5]),
  end: smear([1, 0, 1], b, [0.5, 0], [0, 0, 0]),
})));

type Soft = { sse: number; left: number[]; right: number[] };
// One placing of the code on the line (its first bar at x0, its last ending at x1).
function fitAt(ink: Float32Array, x0: number, x1: number, half: 6 | 4, sh: Shapes, obs: Float32Array, limit: number): Soft | null {
  const step = (x1 - x0) / obs.length;
  for (let i = 0; i < obs.length; i++) {
    const x = x0 + (i + 0.5) * step - 0.5, k = Math.floor(x), f = x - k;
    obs[i] = (ink[k] ?? 0) * (1 - f) + (ink[k + 1] ?? 0) * f;
  }
  let sse = 0, at = 0;
  const off = (t: Float32Array) => { let e = 0; for (let i = 0; i < t.length; i++) { const d = obs[at + i] - t[i]; e += d * d; } return e; };
  const pick = (set: Float32Array[]) => {
    let best = -1, err = Infinity;
    for (let k = 0; k < set.length; k++) { const e = off(set[k]); if (e < err) { err = e; best = k; } }
    sse += err; at += 7 * S;
    return best;
  };
  const left: number[] = [], right: number[] = [];
  sse += off(sh.start); at += 3 * S;
  for (let k = 0; k < half; k++) { left.push(pick(sh.left)); if (sse > limit) return null; }
  sse += off(sh.middle); at += 5 * S;
  for (let k = 0; k < half; k++) { right.push(pick(sh.right)); if (sse > limit) return null; }
  sse += off(sh.end);
  return sse > limit ? null : { sse, left, right };
}

// The dark stretches of a line that could be a whole code: quiet either side, no wide gap within.
function stretches(row: Float32Array): [number, number][] {
  const w = row.length, reach = Math.max(8, Math.round(w / 8));
  let lo = 255, hi = 0;
  for (const v of row) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (hi - lo < 60) return [];
  const bars: [number, number][] = [];
  for (let x = 0; x < w; x++) {
    let top = 0;
    for (let k = Math.max(0, x - reach); k <= Math.min(w - 1, x + reach); k += 2) if (row[k] > top) top = row[k];
    if (row[x] >= top - 0.2 * (hi - lo)) continue;
    const last = bars[bars.length - 1];
    if (last && last[1] === x) last[1] = x + 1; else bars.push([x, x + 1]);
  }
  const out = new Map<string, [number, number]>();
  const gaps = [...new Set(bars.slice(1).map((b, i) => b[0] - bars[i][1]))].sort((a, b) => b - a).slice(0, 8);
  for (const wide of [Infinity, ...gaps]) {
    let from = 0;
    for (let i = 1; i <= bars.length; i++) {
      if (i < bars.length && bars[i][0] - bars[i - 1][1] < wide) continue;
      const a = bars[from][0], b = bars[i - 1][1], quiet = (4.5 * (b - a)) / 95;
      if (i - from >= 8 && b - a >= 95 * 1.2 && (from === 0 || a - bars[from - 1][1] >= quiet) && (i === bars.length || bars[i][0] - b >= quiet)) out.set(`${a}-${b}`, [a, b]);
      from = i;
    }
  }
  return [...out.values()].slice(0, 4);
}

// The shop code on one line of grey levels, by its digits' blurred shapes; both ways round.
export function readBlurred(row: Float32Array): Barcode | null {
  for (const [a, b] of stretches(row)) {
    // Ink from 0 (the paper, lit evenly from one quiet zone to the other) to 1 (the darkest bar).
    const w = row.length, pad = Math.max(3, Math.round((b - a) / 30));
    const paper = (from: number, to: number) => { let v = 0; for (let x = Math.max(0, from); x < Math.min(w, to); x++) v = Math.max(v, row[x]); return v; };
    const wa = paper(a - pad, a) || paper(a, b), wb = paper(b, b + pad) || paper(a, b);
    let dark = 255;
    for (let x = a; x < b; x++) dark = Math.min(dark, row[x]);
    const ink = new Float32Array(w);
    for (let x = 0; x < w; x++) { const p = wa + (wb - wa) * Math.min(1, Math.max(0, (x - a) / (b - a))); ink[x] = Math.min(1, Math.max(0, (p - row[x]) / Math.max(1, p - dark))); }
    for (const flip of [false, true]) {
      const line = flip ? Float32Array.from(ink).reverse() : ink, from = flip ? w - b : a, to = flip ? w - a : b;
      for (const half of [6, 4] as const) {
        const modules = half === 6 ? 95 : 67, unit = (to - from) / modules, obs = new Float32Array(modules * S);
        let best: Soft & { x0: number; x1: number; sh: Shapes } | null = null;
        const look = (x0: number, x1: number, sh: Shapes) => {
          // (0.02 a sample: a fit worse than that isn't this kind of code.)
          const r = fitAt(line, x0, x1, half, sh, obs, Math.min(best?.sse ?? Infinity, obs.length * 0.02));
          if (r) best = { ...r, x0, x1, sh };
        };
        for (const sh of shapesOf()) for (let i = -1; i <= 3; i++) for (let j = -1; j <= 3; j++) look(from + i * unit * 0.5, to - j * unit * 0.5, sh);
        const near = best as (Soft & { x0: number; x1: number; sh: Shapes }) | null;
        if (!near) continue;
        for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) look(near.x0 + i * unit * 0.12, near.x1 + j * unit * 0.12, near.sh);
        const hit = best as unknown as Soft;
        // The best fit alone is checked, so a wrong one isn't rescued by trying others until a check digit agrees.
        const left = hit.left.map((k) => k % 10), parity = hit.left.map((k) => (k < 10 ? "L" : "G")).join("");
        if (half === 4) {
          const digits = [...left, ...hit.right];
          if (parity === "LLLL" && checksumOk(digits)) return { value: digits.join(""), format: "ean_8" };
          continue;
        }
        const first = FIRST.indexOf(parity), digits = [first, ...left, ...hit.right];
        if (first < 0 || !checksumOk(digits)) continue;
        return first === 0 ? { value: digits.slice(1).join(""), format: "upc_a" } : { value: digits.join(""), format: "ean_13" };
      }
    }
  }
  return null;
}

// Lines across the picture, rows then columns (a code held sideways), the
// middle first. Each is three neighbouring lines averaged, which halves the noise.
export function decodeShopBarcode(data: Uint8ClampedArray, w: number, h: number): Barcode | null {
  const grey = (x: number, y: number) => { const p = (y * w + x) * 4; return 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]; };
  const order = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.1, 0.9];
  for (const vertical of [false, true]) {
    const len = vertical ? h : w, across = vertical ? w : h;
    const line = new Float32Array(len);
    for (const f of order) {
      const at = Math.min(across - 1, Math.round(f * across));
      const near = [at - 1, at, at + 1].filter((k) => k >= 0 && k < across);
      line.fill(0);
      for (const k of near) for (let i = 0; i < len; i++) line[i] += (vertical ? grey(k, i) : grey(i, k)) / near.length;
      const { runs, startDark } = runsOf(line);
      if (runs.length < 43) continue;
      const hit = scanRuns(runs, startDark);
      if (hit) return hit;
    }
  }
  return null;
}
