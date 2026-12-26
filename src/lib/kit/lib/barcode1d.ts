// Reads the common 1D barcodes from RGBA pixels, for browsers without
// BarcodeDetector (Firefox, Safari, Chrome on Windows and Linux) and as a
// second try when it finds nothing: EAN-13, UPC-A and EAN-8 (ean.ts), UPC-E,
// Code 128, Code 93, Code 39 and ITF (ITF-14 included).
//
// Lines across the picture are measured into bar and space widths (ean.ts's
// runsOf, edges to a fraction of a pixel) and each dark run is tried as the
// start of each symbology, both ways round. Codes with a check character
// (EAN, UPC, Code 128, Code 93) are accepted on the first line that reads;
// codes without one (Code 39, ITF) and UPC-E, whose only check is its digit
// parity, must read the same on two lines, so a stray pattern isn't reported.

import { digit, G, L, readBlurred, runsOf, scanRuns } from "./ean";

export type Format = "ean_13" | "upc_a" | "ean_8" | "upc_e" | "code_128" | "code_93" | "code_39" | "itf";
export type Barcode1d = { value: string; format: Format };
type Read = Barcode1d & { strong: boolean };

const widths = (s: string) => [...s].map(Number);
// Bit strings ("1" bar, "0" space) to run widths.
const runsOfBits = (b: string) => (b.match(/1+|0+/g) ?? []).map((r) => r.length);

// The closest pattern in `table` to `k` runs from `at`, normalised to `modules`,
// and how far off it is (summed over the runs, in modules).
function match(runs: number[], at: number, k: number, modules: number, table: number[][]) {
  let total = 0;
  for (let j = 0; j < k; j++) total += runs[at + j];
  let best = -1, err = Infinity;
  for (let t = 0; t < table.length; t++) {
    const p = table[t];
    let e = 0;
    for (let j = 0; j < k && e < err; j++) e += Math.abs((runs[at + j] * modules) / total - p[j]);
    if (e < err) { err = e; best = t; }
  }
  return { i: best, err, total };
}

const sum = (runs: number[], at: number, k: number) => { let s = 0; for (let j = 0; j < k; j++) s += runs[at + j]; return s; };
// The run after a symbol: a quiet zone if it's wide enough or the line ends.
const quietAfter = (runs: number[], at: number, min: number) => at >= runs.length || runs[at] >= min;
const near = (v: number, want: number, tol = 0.3) => v > want * (1 - tol) && v < want * (1 + tol);

// ---- Code 128 ----
// ISO/IEC 15417: 106 symbols of 6 runs (11 modules); stop is 7 runs (13).
const C128 = "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 233111".split(" ").map(widths);
const MAX_ERR_6 = 2.2;

function code128(runs: number[], i: number, quiet: number): Read | null {
  if (i + 6 + 6 + 6 + 7 > runs.length) return null;
  const start = match(runs, i, 6, 11, C128);
  if (start.err > MAX_ERR_6 || start.i < 103 || start.i > 105) return null;
  let unit = start.total / 11;
  if (quiet < unit * 5) return null;
  const codes = [start.i];
  let p = i + 6;
  for (;;) {
    if (p + 6 > runs.length) return null;
    const m = match(runs, p, 6, 11, C128);
    if (m.err > MAX_ERR_6 || !near(m.total / 11, unit)) return null;
    if (m.i === 106) {
      // Stop: its 7th run is a 2-module bar, then the quiet zone.
      if (p + 7 > runs.length || !near(runs[p + 6], 2 * unit, 0.5) || !quietAfter(runs, p + 7, unit * 5)) return null;
      break;
    }
    if (m.i > 102) return null; // a second start code
    codes.push(m.i);
    unit = m.total / 11;
    p += 6;
  }
  if (codes.length < 3) return null;
  const check = codes.pop()!;
  if (codes.reduce((a, c, k) => a + c * (k || 1), 0) % 103 !== check) return null;
  const value = text128(codes);
  return value === null ? null : { value, format: "code_128", strong: true };
}

// Code sets A, B and C, with Shift, FNC1 (GS1: leading one dropped, later
// ones as the GS separator) and FNC4 (the next character + 128).
function text128(codes: number[]): string | null {
  let set = codes[0] === 103 ? "A" : codes[0] === 104 ? "B" : "C";
  let out = "", shift = false, high = false;
  const put = (c: number) => { out += String.fromCharCode(c + (high ? 128 : 0)); high = false; };
  for (let k = 1; k < codes.length; k++) {
    const c = codes[k], cur = shift ? (set === "A" ? "B" : "A") : set;
    shift = false;
    if (c === 102) { if (out) out += "\x1d"; continue; }
    if (cur === "C") {
      if (c < 100) out += String(c).padStart(2, "0");
      else if (c === 100) set = "B";
      else if (c === 101) set = "A";
      continue;
    }
    if (c < 64) put(c + 32);
    else if (c < 96) put(cur === "A" ? c - 64 : c + 32);
    else if (c === 98) shift = true;
    else if (c === 99) set = "C";
    else if (c === 100) { if (cur === "A") set = "B"; else high = true; }
    else if (c === 101) { if (cur === "B") set = "A"; else high = true; }
    // 96 and 97 (FNC3, FNC2) carry no text.
  }
  return out;
}

// ---- Code 93 ----
// 47 symbols of 6 runs (9 modules); start and stop share one pattern, the
// stop followed by a one-module bar. Two check characters, C and K.
const C93 = "100010100 101001000 101000100 101000010 100101000 100100100 100100010 101010000 100010010 100001010 110101000 110100100 110100010 110010100 110010010 110001010 101101000 101100100 101100010 100110100 100011010 101011000 101001100 101000110 100101100 100010110 110110100 110110010 110101100 110100110 110010110 110011010 101101100 101100110 100110110 100111010 100101110 111010100 111010010 111001010 101101110 101110110 110101110 100100110 111011010 111010110 100110010 101011110".split(" ").map(runsOfBits);
const C93_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%";
const C93_START = 47;

function code93(runs: number[], i: number, quiet: number): Read | null {
  if (i + 6 * 5 + 1 > runs.length) return null;
  const start = match(runs, i, 6, 9, C93);
  if (start.err > MAX_ERR_6 || start.i !== C93_START) return null;
  let unit = start.total / 9;
  if (quiet < unit * 5) return null;
  const vals: number[] = [];
  let p = i + 6;
  for (;;) {
    if (p + 6 > runs.length) return null;
    const m = match(runs, p, 6, 9, C93);
    if (m.err > MAX_ERR_6 || !near(m.total / 9, unit)) return null;
    if (m.i === C93_START) {
      if (p + 7 > runs.length || !near(runs[p + 6], unit, 0.6) || !quietAfter(runs, p + 7, unit * 5)) return null;
      break;
    }
    vals.push(m.i);
    unit = m.total / 9;
    p += 6;
  }
  if (vals.length < 3) return null;
  const check = (v: number[], max: number) => v.reduceRight((a, x, k) => a + x * (((v.length - 1 - k) % max) + 1), 0) % 47;
  const k = vals.pop()!, c = vals.pop()!;
  if (check(vals, 20) !== c || check([...vals, c], 15) !== k) return null;
  const value = text93(vals);
  return value === null ? null : { value, format: "code_93", strong: true };
}

// Full ASCII through the four shift symbols: ($) 43, (%) 44, (/) 45, (+) 46.
function text93(vals: number[]): string | null {
  let out = "";
  for (let k = 0; k < vals.length; k++) {
    const v = vals[k];
    if (v < 43) { out += C93_CHARS[v]; continue; }
    const n = vals[++k];
    if (n === undefined || n < 10 || n > 35) return null;
    const x = n - 10; // A = 0 … Z = 25
    if (v === 46) out += String.fromCharCode(97 + x);
    else if (v === 43) out += String.fromCharCode(1 + x);
    else if (v === 45) out += x < 15 ? String.fromCharCode(33 + x) : x === 25 ? ":" : "";
    else out += x < 5 ? String.fromCharCode(27 + x) : x < 10 ? ";<=>?"[x - 5] : x < 15 ? "[\\]^_"[x - 10] : x < 20 ? "{|}~\x7f"[x - 15] : x === 20 ? "\0" : x === 21 ? "@" : x === 22 ? "`" : "\x7f";
  }
  return out;
}

// ---- Wide and narrow (Code 39, ITF) ----
// `n` runs from `at`, `step` apart, of which `wides` are wide: "w"/"n" for
// each, or null when the wide and narrow ones aren't clearly apart.
function wideNarrow(runs: number[], at: number, n: number, step: number, wides: number) {
  const v: number[] = [];
  for (let j = 0; j < n; j++) v.push(runs[at + j * step]);
  const s = [...v].sort((a, b) => b - a);
  const wMin = s[wides - 1], nMax = s[wides], nMin = s[n - 1];
  // Ink spread makes narrow bars wider than narrow spaces, so narrow runs may differ by 2×.
  if (wMin < nMax * 1.5 || s[0] > nMin * 5 || nMax > nMin * 2.2) return null;
  let narrow = 0;
  for (let j = wides; j < n; j++) narrow += s[j];
  return { pattern: v.map((x) => (x >= wMin ? "w" : "n")).join(""), narrow: narrow / (n - wides) };
}

// ---- Code 39 ----
// 9 runs per character (5 bars, 4 spaces), 3 of them wide, then a narrow gap.
const C39: Record<string, string> = { nnnwwnwnn: "0", wnnwnnnnw: "1", nnwwnnnnw: "2", wnwwnnnnn: "3", nnnwwnnnw: "4", wnnwwnnnn: "5", nnwwwnnnn: "6", nnnwnnwnw: "7", wnnwnnwnn: "8", nnwwnnwnn: "9", wnnnnwnnw: "A", nnwnnwnnw: "B", wnwnnwnnn: "C", nnnnwwnnw: "D", wnnnwwnnn: "E", nnwnwwnnn: "F", nnnnnwwnw: "G", wnnnnwwnn: "H", nnwnnwwnn: "I", nnnnwwwnn: "J", wnnnnnnww: "K", nnwnnnnww: "L", wnwnnnnwn: "M", nnnnwnnww: "N", wnnnwnnwn: "O", nnwnwnnwn: "P", nnnnnnwww: "Q", wnnnnnwwn: "R", nnwnnnwwn: "S", nnnnwnwwn: "T", wwnnnnnnw: "U", nwwnnnnnw: "V", wwwnnnnnn: "W", nwnnwnnnw: "X", wwnnwnnnn: "Y", nwwnwnnnn: "Z", nwnnnnwnw: "-", wwnnnnwnn: ".", nwwnnnwnn: " ", nwnwnwnnn: "$", nwnwnnnwn: "/", nwnnnwnwn: "+", nnnwnwnwn: "%", nwnnwnwnn: "*" };

function code39(runs: number[], i: number, quiet: number): Read | null {
  if (i + 10 * 3 > runs.length) return null;
  const first = wideNarrow(runs, i, 9, 1, 3);
  if (!first || C39[first.pattern] !== "*") return null;
  let narrow = first.narrow;
  if (quiet < narrow * 5) return null;
  let out = "", p = i + 10;
  for (;;) {
    if (p + 9 > runs.length || runs[p - 1] > narrow * 5) return null; // the gap before
    const c = wideNarrow(runs, p, 9, 1, 3);
    if (!c || !near(c.narrow, narrow, 0.4)) return null;
    const ch = C39[c.pattern];
    if (!ch) return null;
    if (ch === "*") {
      if (!quietAfter(runs, p + 9, narrow * 5)) return null;
      break;
    }
    out += ch;
    narrow = c.narrow;
    p += 10;
  }
  return out ? { value: out, format: "code_39", strong: false } : null;
}

// ---- ITF (Interleaved 2 of 5) ----
// Start: four narrow runs. Then pairs of digits, the first in the 5 bars and
// the second in the 5 spaces between them, 2 of 5 wide. Stop: wide bar,
// narrow space, narrow bar.
const ITF: Record<string, number> = { nnwwn: 0, wnnnw: 1, nwnnw: 2, wwnnn: 3, nnwnw: 4, wnwnn: 5, nwwnn: 6, nnnww: 7, wnnwn: 8, nwnwn: 9 };

function itf(runs: number[], i: number, quiet: number): Read | null {
  if (i + 4 + 10 * 2 + 3 > runs.length) return null;
  let narrow = sum(runs, i, 4) / 4;
  for (let j = 0; j < 4; j++) if (!near(runs[i + j], narrow, 0.45)) return null;
  if (quiet < narrow * 5) return null;
  let out = "", p = i + 4;
  for (;;) {
    if (p + 3 > runs.length) return null;
    // The stop, if a quiet zone follows it.
    if (out.length >= 4 && runs[p] > narrow * 1.6 && near(runs[p + 1], narrow, 0.5) && near(runs[p + 2], narrow, 0.5) && quietAfter(runs, p + 3, narrow * 5)) break;
    if (p + 10 > runs.length) return null;
    const bars = wideNarrow(runs, p, 5, 2, 2), spaces = wideNarrow(runs, p + 1, 5, 2, 2);
    if (!bars || !spaces || !near(bars.narrow, narrow, 0.45) || !near(spaces.narrow, narrow, 0.45)) return null;
    const a = ITF[bars.pattern], b = ITF[spaces.pattern];
    if (a === undefined || b === undefined) return null;
    out += `${a}${b}`;
    narrow = (bars.narrow + spaces.narrow) / 2;
    p += 10;
  }
  return { value: out, format: "itf", strong: false };
}

// ---- UPC-E ----
// Guard 101, six digits (L or G widths, as EAN's left half), guard 010101:
// 33 runs, 51 modules. The digits' parity gives the number system (0 or 1)
// and the check digit.
const UPCE_PARITY = ["GGGLLL", "GGLGLL", "GGLLGL", "GGLLLG", "GLGGLL", "GLLGGL", "GLLLGG", "GLGLGL", "GLGLLG", "GLLGLG"];

function upce(runs: number[], i: number, quiet: number): Read | null {
  if (i + 33 > runs.length) return null;
  const unit = sum(runs, i, 33) / 51;
  if (quiet < unit * 5) return null;
  const guard = (from: number, k: number) => { for (let j = 0; j < k; j++) if (!near(runs[from + j], unit, 0.6)) return false; return true; };
  if (!guard(i, 3) || !guard(i + 27, 6) || !quietAfter(runs, i + 33, unit * 5)) return null;
  const ds: number[] = [];
  let parity = "";
  for (let k = 0; k < 6; k++) {
    const r = digit(runs.slice(i + 3 + k * 4, i + 7 + k * 4), [L, G]);
    if (r.err > 1.6) return null;
    ds.push(r.d);
    parity += r.set ? "G" : "L";
  }
  let ns = UPCE_PARITY.indexOf(parity), sys = 0;
  if (ns < 0) { ns = UPCE_PARITY.indexOf(parity.replace(/[LG]/g, (x) => (x === "L" ? "G" : "L"))); sys = 1; }
  if (ns < 0) return null;
  return { value: `${sys}${ds.join("")}${ns}`, format: "upc_e", strong: false };
}

const DECODERS = [code128, code93, upce, code39, itf];

// Every dark run of a line as a possible start, both ways round.
function scanLine(runs: number[], startDark: boolean): Read | null {
  const shop = scanRuns(runs, startDark);
  if (shop) return { ...shop, strong: true };
  const lastDark = startDark === ((runs.length - 1) % 2 === 0);
  for (const [rs, dark0] of [[runs, startDark], [[...runs].reverse(), lastDark]] as const) {
    for (let i = dark0 ? 0 : 1; i < rs.length; i += 2) {
      const quiet = i === 0 ? Infinity : rs[i - 1];
      for (const dec of DECODERS) {
        const hit = dec(rs, i, quiet);
        if (hit) return hit;
      }
    }
  }
  return null;
}

// Lines across the picture, rows then columns (a code held sideways), the
// middle first, each three neighbouring lines averaged.
export function decodeBarcode1d(data: Uint8ClampedArray, w: number, h: number): Barcode1d | null {
  const grey = (x: number, y: number) => { const p = (y * w + x) * 4; return 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]; };
  const order = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.1, 0.9];
  const seen = new Map<string, number>();
  for (const vertical of [false, true]) {
    const len = vertical ? h : w, across = vertical ? w : h;
    const line = new Float32Array(len);
    for (const f of order) {
      const at = Math.min(across - 1, Math.round(f * across));
      const rows = [at - 1, at, at + 1].filter((k) => k >= 0 && k < across);
      line.fill(0);
      for (const k of rows) for (let i = 0; i < len; i++) line[i] += (vertical ? grey(k, i) : grey(i, k)) / rows.length;
      const { runs, startDark } = runsOf(line);
      if (runs.length < 20) continue;
      const hit = scanLine(runs, startDark);
      if (!hit) continue;
      const { strong, ...code } = hit;
      if (strong) return code;
      const key = `${code.format}:${code.value}`, n = (seen.get(key) ?? 0) + 1;
      if (n >= 2) return code;
      seen.set(key, n);
    }
  }
  // Nothing with clear edges: a shop code out of focus, read by its digits' shapes. Two lines must agree.
  const blurred = new Map<string, number>();
  for (const vertical of [false, true]) {
    const len = vertical ? h : w, across = vertical ? w : h, line = new Float32Array(len);
    for (const f of [0.5, 0.42, 0.58, 0.34, 0.66]) {
      const at = Math.min(across - 1, Math.round(f * across));
      const rows = [at - 2, at - 1, at, at + 1, at + 2].filter((k) => k >= 0 && k < across);
      line.fill(0);
      for (const k of rows) for (let i = 0; i < len; i++) line[i] += (vertical ? grey(k, i) : grey(i, k)) / rows.length;
      const hit = readBlurred(line);
      if (!hit) continue;
      const n = (blurred.get(hit.value) ?? 0) + 1;
      if (n >= 2) return hit;
      blurred.set(hit.value, n);
    }
  }
  return null;
}
