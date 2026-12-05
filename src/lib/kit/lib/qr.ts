// QR Code encoder (ISO/IEC 18004), byte mode, versions 1–40, all four error
// correction levels, automatic mask choice. Follows the structure of Project
// Nayuki's reference implementation (MIT), written fresh and trimmed.
import { km } from "../msg";

export type Ecc = "L" | "M" | "Q" | "H";
const ECC_ORD: Record<Ecc, number> = { L: 0, M: 1, Q: 2, H: 3 };
const ECC_BITS: Record<Ecc, number> = { L: 1, M: 0, Q: 3, H: 2 };
// [ecc][version] codewords per block and number of blocks.
const ECW = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];
const NBLK = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];

const rawModules = (v: number) => {
  let r = (16 * v + 128) * v + 64;
  if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; }
  return r;
};
const dataCodewords = (v: number, e: Ecc) => Math.floor(rawModules(v) / 8) - ECW[ECC_ORD[e]][v] * NBLK[ECC_ORD[e]][v];

function rsDivisor(deg: number) {
  const r = new Array(deg).fill(0);
  r[deg - 1] = 1;
  let root = 1;
  for (let i = 0; i < deg; i++) {
    for (let j = 0; j < r.length; j++) { r[j] = mul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
    root = mul(root, 2);
  }
  return r;
}
function rsRemainder(data: number[], div: number[]) {
  const r = div.map(() => 0);
  for (const b of data) { const f = b ^ r.shift()!; r.push(0); div.forEach((c, i) => (r[i] ^= mul(c, f))); }
  return r;
}
function mul(x: number, y: number) {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
  return z & 0xff;
}

// `fn` marks the function modules (finders, timing, alignment, format, version): the ones a scanner needs untouched.
export function qrBuild(text: string, ecc: Ecc = "M"): { m: boolean[][]; fn: boolean[][] } {
  const bytes = Array.from(new TextEncoder().encode(text));
  let ver = 1;
  for (; ver <= 40; ver++) {
    const cap = dataCodewords(ver, ecc) * 8;
    if (4 + (ver < 10 ? 8 : 16) + bytes.length * 8 <= cap) break;
  }
  if (ver > 40) throw new Error(km("Too much data for a QR code (about 2,900 bytes at most)."));
  // Upgrade ECC when it still fits.
  for (const e of ["M", "Q", "H"] as Ecc[]) if (ECC_ORD[e] > ECC_ORD[ecc] && 4 + (ver < 10 ? 8 : 16) + bytes.length * 8 <= dataCodewords(ver, e) * 8) ecc = e;
  const bits: number[] = [];
  const put = (v: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(4, 4);
  put(bytes.length, ver < 10 ? 8 : 16);
  bytes.forEach((b) => put(b, 8));
  const cap = dataCodewords(ver, ecc) * 8;
  put(0, Math.min(4, cap - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));

  // Interleave blocks with their error correction.
  const nb = NBLK[ECC_ORD[ecc]][ver], ecl = ECW[ECC_ORD[ecc]][ver];
  const raw = Math.floor(rawModules(ver) / 8);
  const nShort = nb - (raw % nb), shortLen = Math.floor(raw / nb);
  const div = rsDivisor(ecl);
  const blocks: number[][] = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const dat = data.slice(k, k + shortLen - ecl + (i < nShort ? 0 : 1));
    k += dat.length;
    const ec = rsRemainder(dat, div);
    if (i < nShort) dat.push(0);
    blocks.push(dat.concat(ec));
  }
  const all: number[] = [];
  for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== shortLen - ecl || j >= nShort) all.push(b[i]); });

  const size = ver * 4 + 17;
  const m: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const fn: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const set = (x: number, y: number, v: boolean) => { m[y][x] = v; fn[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (x: number, y: number) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)), xx = x + dx, yy = y + dy; if (xx >= 0 && xx < size && yy >= 0 && yy < size) set(xx, yy, d !== 2 && d !== 4); } };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  const align: number[] = ver === 1 ? [] : (() => { const n = Math.floor(ver / 7) + 2; const step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2; const r = [6]; for (let p = size - 7; r.length < n; p -= step) r.splice(1, 0, p); return r; })();
  align.forEach((ax, i) => align.forEach((ay, j) => { if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  const format = (mask: number) => {
    const d = (ECC_BITS[ecc] << 3) | mask;
    let r = d;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((d << 10) | r) ^ 0x5412;
    const bit = (i: number) => ((b >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);
  if (ver >= 7) {
    let r = ver;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const b = (ver << 12) | r;
    for (let i = 0; i < 18; i++) { const v = ((b >>> i) & 1) === 1, a = size - 11 + (i % 3), c = Math.floor(i / 3); set(a, c, v); set(c, a, v); }
  }
  // Data in the zig-zag.
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert;
      if (!fn[y][x] && i < all.length * 8) { m[y][x] = ((all[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
    }
  }
  const MASKS = [(x: number, y: number) => (x + y) % 2 === 0, (_: number, y: number) => y % 2 === 0, (x: number) => x % 3 === 0, (x: number, y: number) => (x + y) % 3 === 0, (x: number, y: number) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0, (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
  const apply = (k: number) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && MASKS[k](x, y)) m[y][x] = !m[y][x]; };
  const penalty = () => {
    let p = 0;
    const runs = (get: (a: number, b: number) => boolean) => { for (let a = 0; a < size; a++) { let run = 1; for (let b = 1; b < size; b++) { if (get(a, b) === get(a, b - 1)) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1; } } };
    runs((a, b) => m[a][b]); runs((a, b) => m[b][a]);
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) { const c = m[y][x]; if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3; }
    const pat = [true, false, true, true, true, false, true];
    for (let y = 0; y < size; y++) for (let x = 0; x + 7 <= size; x++) {
      if (pat.every((v, k) => m[y][x + k] === v) && ((x >= 4 && [1, 2, 3, 4].every((k) => !m[y][x - k])) || (x + 11 <= size && [7, 8, 9, 10].every((k) => !m[y][x + k])))) p += 40;
      if (pat.every((v, k) => m[x + k][y] === v) && ((x >= 4 && [1, 2, 3, 4].every((k) => !m[x - k][y])) || (x + 11 <= size && [7, 8, 9, 10].every((k) => !m[x + k][y])))) p += 40;
    }
    const dark = m.flat().filter(Boolean).length;
    p += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
    return p;
  };
  let best = 0, bestP = Infinity;
  for (let k = 0; k < 8; k++) { apply(k); format(k); const p = penalty(); if (p < bestP) { bestP = p; best = k; } apply(k); }
  apply(best);
  format(best);
  return { m, fn };
}
export const qrMatrix = (text: string, ecc: Ecc = "M"): boolean[][] => qrBuild(text, ecc).m;

// `eyes`: the three finder squares drawn square, rounded or round (data dots
// stay as `round` says). `logo`: a picture (data URL) over the middle, `logoSize`
// of the code's width (0.1–0.3), on a pad of the background; the modules under
// it are left out, and error correction has to cover them. `bg` "none": no background.
export type QrStyle = { ecc?: Ecc; fg?: string; bg?: string; margin?: number; scale?: number; round?: boolean; eyes?: "square" | "rounded" | "dot"; logo?: string; logoSize?: number };
export function qrSvg(text: string, o: QrStyle = {}) {
  const m = qrMatrix(text, o.ecc ?? "M");
  const size = m.length, mg = o.margin ?? 4, n = size + mg * 2, s = o.scale ?? 10;
  const fg = o.fg ?? "#000", bg = o.bg ?? "#fff";
  const finder = (x: number, y: number) => (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);
  const shaped = !!o.round || (o.eyes ?? "square") !== "square";
  // The logo's pad, in modules from the code's top left, kept to whole modules.
  const pad = o.logo ? Math.min(Math.round(size * 0.3), Math.max(3, Math.round(size * Math.min(0.3, Math.max(0.1, o.logoSize ?? 0.2))))) + 2 : 0;
  const p0 = Math.floor((size - pad) / 2);
  const under = (x: number, y: number) => pad > 0 && x >= p0 && x < p0 + pad && y >= p0 && y < p0 + pad;
  let path = "";
  m.forEach((row, y) => row.forEach((on, x) => {
    if (!on || under(x, y) || (shaped && finder(x, y))) return;
    path += o.round ? `M${x + mg + 0.5} ${y + mg}a.5 .5 0 1 1 0 1a.5 .5 0 1 1 0-1z` : `M${x + mg} ${y + mg}h1v1h-1z`;
  }));
  let eyes = "";
  if (shaped) {
    for (const [ex, ey] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
      const x = ex + mg, y = ey + mg;
      eyes += o.eyes === "dot"
        ? `<circle cx="${x + 3.5}" cy="${y + 3.5}" r="3" fill="none" stroke="${fg}" stroke-width="1"/><circle cx="${x + 3.5}" cy="${y + 3.5}" r="1.5" fill="${fg}"/>`
        : o.eyes === "rounded"
          ? `<rect x="${x + 0.5}" y="${y + 0.5}" width="6" height="6" rx="1.6" fill="none" stroke="${fg}" stroke-width="1"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="0.9" fill="${fg}"/>`
          : `<path d="M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z" fill="${fg}" fill-rule="evenodd"/>`;
    }
  }
  let logo = "";
  if (o.logo) {
    const x = p0 + mg, inset = 0.6;
    logo = `<rect x="${x}" y="${x}" width="${pad}" height="${pad}" rx="${pad * 0.12}" fill="${bg === "none" ? "#fff" : bg}"/><image href="${o.logo}" x="${x + inset}" y="${x + inset}" width="${pad - 2 * inset}" height="${pad - 2 * inset}" preserveAspectRatio="xMidYMid meet"/>`;
  }
  const back = bg === "none" ? "" : `<rect width="100%" height="100%" fill="${bg}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${n * s}" height="${n * s}" shape-rendering="${shaped ? "geometricPrecision" : "crispEdges"}">${back}<path d="${path}" fill="${fg}"/>${eyes}${logo}</svg>`;
}

// Art QR, halftone style: every module is a 4 by 4 block of cells. The middle four cells
// carries the module's value, so a scanner sampling module centres reads the code;
// the twelve cells around them, and every cell of modules that don't need to be read
// exactly, are the photo's dithered tones. Finders, timing, alignment and format
// modules stay solid. `lum(u, v)` is the photo's brightness (0 dark to 255 light)
// at a point of the code, u and v from 0 to 1.
export type ArtStyle = { ecc?: Ecc; fg?: string; bg?: string; margin?: number; scale?: number; lum: (u: number, v: number) => number; contrast?: number };
export function qrArtCells(text: string, o: Pick<ArtStyle, "ecc" | "lum" | "contrast">) {
  const { m, fn } = qrBuild(text, o.ecc ?? "H");
  const n = m.length, G = n * 4;
  // Sample the photo on the cell grid, then stretch its tones to the full range.
  const v = new Float32Array(G * G);
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) v[y * G + x] = o.lum((x + 0.5) / G, (y + 0.5) / G);
  const sorted = Float32Array.from(v).sort();
  const lo = sorted[Math.floor(G * G * 0.03)], hi = sorted[Math.floor(G * G * 0.97)], span = hi - lo, k = o.contrast ?? 1;
  // A photo with one tone (all white, all black) is left as it is.
  if (span >= 24) for (let i = 0; i < v.length; i++) v[i] =Math.min(255, Math.max(0, ((v[i] - lo) / span - 0.5) * k * 255 + 127.5));
  const cells = Array.from({ length: G }, () => new Uint8Array(G));
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const mx = Math.floor(x / 4), my = Math.floor(y / 4), fixed = fn[my][mx] || ((x % 4 === 1 || x % 4 === 2) && (y % 4 === 1 || y % 4 === 2));
    if (fixed) { cells[y][x] = m[my][mx] ? 1 : 0; continue; }
    const old = v[y * G + x], dark = old < 128 ? 1 : 0, err = old - (dark ? 0 : 255);
    cells[y][x] = dark;
    // Floyd-Steinberg, kept to cells that may take the photo.
    const put = (xx: number, yy: number, f: number) => { if (xx >= 0 && xx < G && yy < G) v[yy * G + xx] += err * f; };
    put(x + 1, y, 7 / 16); put(x - 1, y + 1, 3 / 16); put(x, y + 1, 5 / 16); put(x + 1, y + 1, 1 / 16);
  }
  return { cells, modules: n, fn };
}
export function qrArtSvg(text: string, o: ArtStyle) {
  const { cells, modules } = qrArtCells(text, o);
  const G = modules * 4, mg = o.margin ?? 4, s = o.scale ?? 10, fg = o.fg ?? "#000", bg = o.bg ?? "#fff";
  const w = modules + mg * 2, c = 1 / 4, off = mg;
  let path = "";
  for (let y = 0; y < G; y++) for (let x = 0; x < G;) {
    if (!cells[y][x]) { x++; continue; }
    let e = x; while (e < G && cells[y][e]) e++;
    path += `M${+(off + x * c).toFixed(3)} ${+(off + y * c).toFixed(3)}h${+((e - x) * c).toFixed(3)}v${+c.toFixed(3)}h${-+((e - x) * c).toFixed(3)}z`;
    x = e;
  }
  const back = bg === "none" ? "" : `<rect width="100%" height="100%" fill="${bg}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${w}" width="${w * s}" height="${w * s}" shape-rendering="crispEdges">${back}<path d="${path}" fill="${fg}"/></svg>`;
}
