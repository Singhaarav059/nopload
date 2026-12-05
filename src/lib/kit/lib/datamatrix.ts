// Data Matrix ECC 200 (ISO/IEC 16022), square symbols 10×10 to 132×132.
// ASCII encodation (digit pairs packed), Latin-1 as extended ASCII, other
// text as UTF-8 behind ECI 26; Reed-Solomon over GF(256) (0x12D); the
// standard's module placement ("Utah" shapes and the four corner cases).
import { km } from "../msg";

// size, data region side, regions per side, data codewords, error codewords, blocks
const SIZES: [number, number, number, number, number, number][] = [
  [10, 8, 1, 3, 5, 1], [12, 10, 1, 5, 7, 1], [14, 12, 1, 8, 10, 1], [16, 14, 1, 12, 12, 1],
  [18, 16, 1, 18, 14, 1], [20, 18, 1, 22, 18, 1], [22, 20, 1, 30, 20, 1], [24, 22, 1, 36, 24, 1],
  [26, 24, 1, 44, 28, 1], [32, 14, 2, 62, 36, 1], [36, 16, 2, 86, 42, 1], [40, 18, 2, 114, 48, 1],
  [44, 20, 2, 144, 56, 1], [48, 22, 2, 174, 68, 1], [52, 24, 2, 204, 84, 2], [64, 14, 4, 280, 112, 2],
  [72, 16, 4, 368, 144, 4], [80, 18, 4, 456, 192, 4], [88, 20, 4, 576, 224, 4], [96, 22, 4, 696, 272, 4],
  [104, 24, 4, 816, 336, 6], [120, 18, 6, 1050, 408, 6], [132, 20, 6, 1304, 496, 8],
];
export const DM_SIZES = SIZES.map((s) => s[0]);

const EXP: number[] = [], LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x12d; }
const mul = (a: number, b: number) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function ecc(data: number[], n: number) {
  // Generator with roots α^1..α^n; coefficients highest power first.
  let g = [1];
  for (let i = 1; i <= n; i++) {
    const next = new Array(g.length + 1).fill(0);
    g.forEach((c, j) => { next[j] ^= c; next[j + 1] ^= mul(c, EXP[i]); });
    g = next;
  }
  const r = new Array(n).fill(0);
  for (const d of data) {
    const f = d ^ r[0];
    r.shift(); r.push(0);
    for (let j = 0; j < n; j++) r[j] ^= mul(g[j + 1], f);
  }
  return r;
}

// GS1 element strings typed with their AIs in brackets, "(01)09506000134352(10)AB1":
// FNC1 first, the brackets dropped, and FNC1 after each field of variable length
// that has another after it (the AIs of predefined length per the GS1 spec).
const GS1_FIXED: Record<string, number> = { "00": 18, "01": 14, "02": 14, "03": 14, "04": 16, "11": 6, "12": 6, "13": 6, "14": 6, "15": 6, "16": 6, "17": 6, "18": 6, "19": 6, "20": 2, "31": 6, "32": 6, "33": 6, "34": 6, "35": 6, "36": 6, "41": 13 };
export function gs1Fields(text: string) {
  const fields = [...text.matchAll(/\((\d{2,4})\)([^(]*)/g)].map((m) => [m[1], m[2]] as const);
  if (!fields.length || fields.map(([a, v]) => `(${a})${v}`).join("") !== text) throw new Error(km("GS1: write each field as (AI)value, for example (01)09506000134352(10)AB-123."));
  return fields;
}

export function dmCodewords(text: string, gs1 = false) {
  if (gs1) {
    const fields = gs1Fields(text);
    const out = [232];
    fields.forEach(([ai, v], i) => {
      out.push(...dmCodewords(ai + v));
      if (i < fields.length - 1 && !GS1_FIXED[ai.slice(0, 2)]) out.push(232);
    });
    return out;
  }
  const out: number[] = [];
  const latin = [...text].every((c) => c.charCodeAt(0) < 256 && c.length === 1);
  const bytes = latin ? [...text].map((c) => c.charCodeAt(0)) : [...new TextEncoder().encode(text)];
  if (!latin) out.push(241, 27); // ECI 000026: UTF-8
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    const isDigit = (v: number | undefined) => v !== undefined && v >= 48 && v <= 57;
    if (isDigit(b) && isDigit(bytes[i + 1])) { out.push(130 + (b - 48) * 10 + (bytes[i + 1] - 48)); i++; }
    else if (b < 128) out.push(b + 1);
    else out.push(235, b - 127);
  }
  return out;
}

function place(nrow: number, ncol: number) {
  const a = new Int32Array(nrow * ncol);
  const mod = (row: number, col: number, chr: number, bit: number) => {
    if (row < 0) { row += nrow; col += 4 - ((nrow + 4) % 8); }
    if (col < 0) { col += ncol; row += 4 - ((ncol + 4) % 8); }
    a[row * ncol + col] = 10 * chr + bit;
  };
  const utah = (r: number, c: number, chr: number) => {
    mod(r - 2, c - 2, chr, 1); mod(r - 2, c - 1, chr, 2); mod(r - 1, c - 2, chr, 3); mod(r - 1, c - 1, chr, 4);
    mod(r - 1, c, chr, 5); mod(r, c - 2, chr, 6); mod(r, c - 1, chr, 7); mod(r, c, chr, 8);
  };
  const corner = (chr: number, cells: [number, number][]) => cells.forEach(([r, c], i) => mod(r, c, chr, i + 1));
  let chr = 1, row = 4, col = 0;
  do {
    if (row === nrow && col === 0) corner(chr++, [[nrow - 1, 0], [nrow - 1, 1], [nrow - 1, 2], [0, ncol - 2], [0, ncol - 1], [1, ncol - 1], [2, ncol - 1], [3, ncol - 1]]);
    if (row === nrow - 2 && col === 0 && ncol % 4) corner(chr++, [[nrow - 3, 0], [nrow - 2, 0], [nrow - 1, 0], [0, ncol - 4], [0, ncol - 3], [0, ncol - 2], [0, ncol - 1], [1, ncol - 1]]);
    if (row === nrow - 2 && col === 0 && ncol % 8 === 4) corner(chr++, [[nrow - 3, 0], [nrow - 2, 0], [nrow - 1, 0], [0, ncol - 2], [0, ncol - 1], [1, ncol - 1], [2, ncol - 1], [3, ncol - 1]]);
    if (row === nrow + 4 && col === 2 && !(ncol % 8)) corner(chr++, [[nrow - 1, 0], [nrow - 1, ncol - 1], [0, ncol - 3], [0, ncol - 2], [0, ncol - 1], [1, ncol - 3], [1, ncol - 2], [1, ncol - 1]]);
    do { if (row < nrow && col >= 0 && !a[row * ncol + col]) utah(row, col, chr++); row -= 2; col += 2; } while (row >= 0 && col < ncol);
    row += 1; col += 3;
    do { if (row >= 0 && col < ncol && !a[row * ncol + col]) utah(row, col, chr++); row += 2; col -= 2; } while (row < nrow && col >= 0);
    row += 3; col += 1;
  } while (row < nrow || col < ncol);
  // An untouched bottom-right corner gets the fixed pattern.
  if (!a[nrow * ncol - 1]) { a[nrow * ncol - 1] = 1; a[nrow * ncol - ncol - 2] = 1; }
  return a;
}

// The symbol's modules (true = dark), row by row, and its size. `size` 0 = the smallest that fits.
export function dmMatrix(text: string, size = 0, gs1 = false) {
  const data = dmCodewords(text, gs1);
  const spec = SIZES.find((s) => s[3] >= data.length && (!size || s[0] === size));
  if (!spec) throw new Error(size && SIZES.some((s) => s[3] >= data.length) ? km("That doesn't fit in {n}×{n}; pick a bigger size.", { n: size }) : km("Too much for a Data Matrix code (up to about 2,600 digits or 1,300 letters)."));
  const [n, region, per, dataCap, eccN, blocks] = spec;
  // Pad: 129 first, then the 253-state randomised pad.
  for (let pos = data.length + 1, first = true; data.length < dataCap; pos++, first = false) {
    if (first) { data.push(129); continue; }
    let v = 129 + ((149 * pos) % 253) + 1;
    if (v > 254) v -= 254;
    data.push(v);
  }
  // Interleaved blocks: block i holds codewords i, i + blocks, …
  const eccPer = eccN / blocks;
  const all = data.slice();
  for (let b = 0; b < blocks; b++) {
    const e = ecc(data.filter((_, k) => k % blocks === b), eccPer);
    e.forEach((v, k) => { all[dataCap + k * blocks + b] = v; });
  }
  const side = region * per;
  const map = place(side, side);
  const m: boolean[][] = Array.from({ length: n }, () => new Array(n).fill(false));
  for (let r = 0; r < side; r++) for (let c = 0; c < side; c++) {
    const v = map[r * side + c];
    const on = v === 1 ? true : v >= 10 ? ((all[Math.floor(v / 10) - 1] >> (8 - (v % 10))) & 1) === 1 : false;
    // Into its region, past the finder (left, bottom) and timing (top, right) edges.
    const R = Math.floor(r / region), C = Math.floor(c / region);
    m[R * (region + 2) + 1 + (r % region)][C * (region + 2) + 1 + (c % region)] = on;
  }
  for (let R = 0; R < per; R++) for (let C = 0; C < per; C++) {
    const top = R * (region + 2), left = C * (region + 2), last = region + 1;
    for (let k = 0; k <= last; k++) {
      m[top + last][left + k] = true; // bottom row: solid
      m[top + k][left] = true; // left column: solid
      m[top][left + k] = k % 2 === 0; // top row: dark on even columns
      m[top + k][left + last] = k % 2 === 1; // right column: dark on odd rows
    }
  }
  return { modules: m, size: n };
}

export function dmSvg(text: string, o: { size?: number; scale?: number; margin?: number; fg?: string; bg?: string; gs1?: boolean } = {}) {
  const { modules, size } = dmMatrix(text, o.size ?? 0, !!o.gs1);
  const mg = o.margin ?? 2, s = o.scale ?? 8, n = size + mg * 2;
  let path = "";
  modules.forEach((row, y) => row.forEach((on, x) => { if (on) path += `M${x + mg} ${y + mg}h1v1h-1z`; }));
  const bg = o.bg === "none" ? "" : `<rect width="100%" height="100%" fill="${o.bg ?? "#fff"}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${n * s}" height="${n * s}" shape-rendering="crispEdges">${bg}<path d="${path}" fill="${o.fg ?? "#000"}"/></svg>`;
}
