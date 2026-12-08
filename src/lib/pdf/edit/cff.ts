// CFF font programs read and written by hand, so a CFF subset (bare CFF, CID-keyed CFF, the CFF
// inside an OpenType font, and Type 1 fonts through a conversion to CFF) can gain glyphs the
// way TrueType subsets do in sfnt.ts:
//  - Type 2 charstrings run into outlines (subroutines, hint masks, flex, seac accents);
//  - outlines written back as Type 2 charstrings (no hints; the renderers of PDF don't need them);
//  - Type 1 charstrings (eexec, Subrs, flex and hint replacement through OtherSubrs) run into
//    outlines, so a Type 1 program becomes a CFF one;
//  - TrueType quadratic outlines turned into cubics (for borrowed letters);
//  - a CID-keyed CFF written out with the program's own glyphs unchanged (same numbers, same
//    charstrings, global and local subroutines kept as they are) plus new glyphs at the end. The
//    copy's CIDs are its glyph numbers (Identity), so it is embedded as CIDFontType0 / Identity-H.

import type { Outline } from "./sfnt";

export type Seg = ["M", number, number] | ["L", number, number] | ["C", number, number, number, number, number, number];
export type Path = Seg[];

type Entry = { op: number; args: number[]; raw: Uint8Array };
export type Dict = Entry[];

export type Cff = {
  name: string;
  top: Dict;
  strings: Uint8Array[];       // the String INDEX (custom strings, SID 391 on)
  gsubrs: Uint8Array[];
  charstrings: Uint8Array[];
  isCid: boolean;
  ids: number[];               // per glyph: its CID (CID-keyed) or SID (name)
  fds: { dict: Dict; priv: Dict; subrs: Uint8Array[] }[];
  fdSelect: number[];          // per glyph: its Font DICT
  names?: string[];            // glyph names (name-keyed)
};

const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];

function readIndex(b: Uint8Array, o: number): { items: Uint8Array[]; end: number } {
  const count = u16(b, o);
  if (!count) return { items: [], end: o + 2 };
  const osz = b[o + 2];
  const off = (k: number) => { let v = 0; for (let i = 0; i < osz; i++) v = v * 256 + b[o + 3 + k * osz + i]; return v; };
  const data0 = o + 3 + (count + 1) * osz - 1;
  const items: Uint8Array[] = [];
  for (let k = 0; k < count; k++) items.push(b.subarray(data0 + off(k), data0 + off(k + 1)));
  return { items, end: data0 + off(count) };
}

function readDict(d: Uint8Array): Dict {
  const out: Dict = [];
  let args: number[] = [];
  let start = 0;
  for (let i = 0; i < d.length;) {
    const b0 = d[i];
    if (b0 <= 21) {
      let op = b0;
      i++;
      if (b0 === 12) op = 1200 + d[i++];
      out.push({ op, args, raw: d.subarray(start, i) });
      args = [];
      start = i;
    } else if (b0 === 28) { args.push(((d[i + 1] << 24) >> 16) | d[i + 2]); i += 3; }
    else if (b0 === 29) { args.push((d[i + 1] << 24) | (d[i + 2] << 16) | (d[i + 3] << 8) | d[i + 4]); i += 5; }
    else if (b0 === 30) {
      let s = "";
      i++;
      const nib = "0123456789.EE?-";
      for (;;) {
        const v = d[i++];
        const a = v >> 4, c = v & 15;
        if (a === 15) break;
        s += a === 12 ? "E-" : nib[a];
        if (c === 15) break;
        s += c === 12 ? "E-" : nib[c];
      }
      args.push(parseFloat(s) || 0);
    } else if (b0 >= 32 && b0 <= 246) { args.push(b0 - 139); i++; }
    else if (b0 >= 247 && b0 <= 250) { args.push((b0 - 247) * 256 + d[i + 1] + 108); i += 2; }
    else if (b0 >= 251 && b0 <= 254) { args.push(-(b0 - 251) * 256 - d[i + 1] - 108); i += 2; }
    else i++;
  }
  return out;
}
const dget = (d: Dict, op: number) => d.find((e) => e.op === op)?.args;

export function readCffFont(b: Uint8Array): Cff {
  const hdr = b[2];
  const names = readIndex(b, hdr);
  const top = readIndex(b, names.end);
  const strings = readIndex(b, top.end);
  const gsubrs = readIndex(b, strings.end);
  const td = readDict(top.items[0] ?? new Uint8Array(0));
  const csOff = dget(td, 17)?.[0] ?? 0;
  const charstrings = csOff ? readIndex(b, csOff).items : [];
  const n = charstrings.length;
  const isCid = !!dget(td, 1230);
  const charsetOff = dget(td, 15)?.[0] ?? 0;
  const ids: number[] = [0];
  if (charsetOff > 2) {
    const fmt = b[charsetOff];
    let o = charsetOff + 1;
    if (fmt === 0) for (let g = 1; g < n; g++, o += 2) ids.push(u16(b, o));
    else while (ids.length < n && o < b.length) {
      const first = u16(b, o);
      const left = fmt === 1 ? b[o + 2] : u16(b, o + 2);
      o += fmt === 1 ? 3 : 4;
      for (let k = 0; k <= left && ids.length < n; k++) ids.push(first + k);
    }
  } else for (let g = 1; g < n; g++) ids.push(g);
  const privOf = (d: Dict) => {
    const p = dget(d, 18);
    if (!p || p.length < 2 || !p[0]) return { priv: [] as Dict, subrs: [] as Uint8Array[] };
    const priv = readDict(b.subarray(p[1], p[1] + p[0]));
    const so = dget(priv, 19)?.[0];
    return { priv, subrs: so ? readIndex(b, p[1] + so).items : [] };
  };
  const fds: Cff["fds"] = [];
  const fdSelect: number[] = new Array(n).fill(0);
  if (isCid) {
    const fa = dget(td, 1236)?.[0];
    for (const it of fa ? readIndex(b, fa).items : []) { const dict = readDict(it); fds.push({ dict, ...privOf(dict) }); }
    const fs = dget(td, 1237)?.[0];
    if (fs) {
      const fmt = b[fs];
      if (fmt === 0) for (let g = 0; g < n; g++) fdSelect[g] = b[fs + 1 + g];
      else if (fmt === 3) {
        const nr = u16(b, fs + 1);
        for (let r = 0; r < nr; r++) {
          const o = fs + 3 + r * 3, first = u16(b, o), fd = b[o + 2], next = u16(b, o + 3);
          for (let g = first; g < next && g < n; g++) fdSelect[g] = fd;
        }
      }
    }
  } else fds.push({ dict: [], ...privOf(td) });
  const cff: Cff = {
    name: String.fromCharCode(...(names.items[0] ?? [])), top: td, strings: strings.items, gsubrs: gsubrs.items, charstrings, isCid, ids, fds, fdSelect,
  };
  if (!isCid) cff.names = ids.map((sid) => sidName(cff, sid));
  return cff;
}

export function sidName(cff: Cff, sid: number): string {
  return sid < 391 ? STD_STRINGS[sid] ?? "" : String.fromCharCode(...(cff.strings[sid - 391] ?? []));
}

const bias = (n: number) => (n < 1240 ? 107 : n < 33900 ? 1131 : 32768);

// ---- Type 2 charstrings to outlines ----
export function glyphPath(cff: Cff, g: number): { path: Path; width: number } {
  const fd = cff.fds[cff.fdSelect[g] ?? 0] ?? cff.fds[0];
  const nominal = dget(fd?.priv ?? [], 21)?.[0] ?? 0, dflt = dget(fd?.priv ?? [], 20)?.[0] ?? 0;
  const path: Path = [];
  let x = 0, y = 0, stems = 0, width: number | null = null, depth = 0;
  let stack: number[] = [];
  const trans: number[] = [];
  const lsubrs = fd?.subrs ?? [];
  const takeWidth = (hasExtra: boolean) => { if (width === null) { width = hasExtra ? nominal + stack.shift()! : dflt; } };
  const line = (dx: number, dy: number) => { x += dx; y += dy; path.push(["L", x, y]); };
  const curve = (a: number, b: number, c: number, d: number, e: number, f: number) => {
    const x1 = x + a, y1 = y + b, x2 = x1 + c, y2 = y1 + d;
    x = x2 + e; y = y2 + f;
    path.push(["C", x1, y1, x2, y2, x, y]);
  };
  let done = false;
  const exec = (cs: Uint8Array) => {
    if (++depth > 12) return;
    for (let i = 0; i < cs.length && !done;) {
      const v = cs[i];
      if (v >= 32 || v === 28) {
        if (v === 28) { stack.push(((cs[i + 1] << 24) >> 16) | cs[i + 2]); i += 3; }
        else if (v <= 246) { stack.push(v - 139); i++; }
        else if (v <= 250) { stack.push((v - 247) * 256 + cs[i + 1] + 108); i += 2; }
        else if (v <= 254) { stack.push(-(v - 251) * 256 - cs[i + 1] - 108); i += 2; }
        else { stack.push(((cs[i + 1] << 24) | (cs[i + 2] << 16) | (cs[i + 3] << 8) | cs[i + 4]) / 65536); i += 5; }
        continue;
      }
      i++;
      switch (v) {
        case 1: case 3: case 18: case 23: takeWidth(stack.length % 2 === 1); stems += stack.length >> 1; stack = []; break;
        case 19: case 20: takeWidth(stack.length % 2 === 1); stems += stack.length >> 1; stack = []; i += (stems + 7) >> 3; break;
        case 21: takeWidth(stack.length > 2); x += stack[0]; y += stack[1]; path.push(["M", x, y]); stack = []; break;
        case 22: takeWidth(stack.length > 1); x += stack[0]; path.push(["M", x, y]); stack = []; break;
        case 4: takeWidth(stack.length > 1); y += stack[0]; path.push(["M", x, y]); stack = []; break;
        case 5: for (let k = 0; k + 1 < stack.length; k += 2) line(stack[k], stack[k + 1]); stack = []; break;
        case 6: case 7: { let h = v === 6; for (const a of stack) { if (h) line(a, 0); else line(0, a); h = !h; } stack = []; break; }
        case 8: for (let k = 0; k + 5 < stack.length; k += 6) curve(stack[k], stack[k + 1], stack[k + 2], stack[k + 3], stack[k + 4], stack[k + 5]); stack = []; break;
        case 24: { let k = 0; for (; k + 6 < stack.length - 1; k += 6) curve(stack[k], stack[k + 1], stack[k + 2], stack[k + 3], stack[k + 4], stack[k + 5]); line(stack[k], stack[k + 1]); stack = []; break; }
        case 25: { let k = 0; for (; k + 2 < stack.length - 5; k += 2) line(stack[k], stack[k + 1]); curve(stack[k], stack[k + 1], stack[k + 2], stack[k + 3], stack[k + 4], stack[k + 5]); stack = []; break; }
        case 26: { let k = 0, dx1 = 0; if (stack.length % 2) dx1 = stack[k++]; for (; k + 3 < stack.length; k += 4) { curve(dx1, stack[k], stack[k + 1], stack[k + 2], 0, stack[k + 3]); dx1 = 0; } stack = []; break; }
        case 27: { let k = 0, dy1 = 0; if (stack.length % 2) dy1 = stack[k++]; for (; k + 3 < stack.length; k += 4) { curve(stack[k], dy1, stack[k + 1], stack[k + 2], stack[k + 3], 0); dy1 = 0; } stack = []; break; }
        case 30: case 31: {
          let h = v === 31;
          for (let k = 0; k + 3 < stack.length;) {
            const last = stack.length - k === 5 ? stack[k + 4] : 0;
            if (h) curve(stack[k], 0, stack[k + 1], stack[k + 2], last, stack[k + 3]);
            else curve(0, stack[k], stack[k + 1], stack[k + 2], stack[k + 3], last);
            k += stack.length - k === 5 ? 5 : 4;
            h = !h;
          }
          stack = [];
          break;
        }
        case 10: case 29: {
          const subrs = v === 10 ? lsubrs : cff.gsubrs;
          const k = stack.pop()! + bias(subrs.length);
          if (subrs[k]) exec(subrs[k]);
          break;
        }
        case 11: depth--; return;
        case 14: {
          takeWidth(stack.length === 1 || stack.length === 5);
          if (stack.length === 4 && !cff.isCid) {
            // seac: base and accent by their standard-encoding names
            const [adx, ady, bc, ac] = stack;
            const byName = (code: number) => cff.names?.indexOf(STANDARD[code] ?? "") ?? -1;
            const bg = byName(bc), ag = byName(ac);
            if (bg > 0) path.push(...glyphPath(cff, bg).path);
            if (ag > 0) path.push(...translate(glyphPath(cff, ag).path, adx, ady));
          }
          done = true;
          break;
        }
        case 12: {
          const e = cs[i++];
          const s = stack;
          if (e === 35) { curve(s[0], s[1], s[2], s[3], s[4], s[5]); curve(s[6], s[7], s[8], s[9], s[10], s[11]); stack = []; }
          else if (e === 34) { const y0 = y; curve(s[0], 0, s[1], s[2], s[3], 0); curve(s[4], 0, s[5], y0 - y, s[6], 0); stack = []; }
          else if (e === 36) { const y0 = y; curve(s[0], s[1], s[2], s[3], s[4], 0); curve(s[5], 0, s[6], s[7], s[8], y0 - (y + s[7])); stack = []; }
          else if (e === 37) {
            const x0 = x, y0 = y;
            let dx = 0, dy = 0;
            for (let k = 0; k < 10; k += 2) { dx += s[k]; dy += s[k + 1]; }
            curve(s[0], s[1], s[2], s[3], s[4], s[5]);
            if (Math.abs(dx) > Math.abs(dy)) curve(s[6], s[7], s[8], s[9], s[10], y0 - (y + s[7] + s[9]));
            else curve(s[6], s[7], s[8], s[9], x0 - (x + s[6] + s[8]), s[10]);
            stack = [];
          } else if (e === 9) stack.push(Math.abs(stack.pop()!));
          else if (e === 10) { const b2 = stack.pop()!, a = stack.pop()!; stack.push(a + b2); }
          else if (e === 11) { const b2 = stack.pop()!, a = stack.pop()!; stack.push(a - b2); }
          else if (e === 12) { const b2 = stack.pop()!, a = stack.pop()!; stack.push(b2 ? a / b2 : 0); }
          else if (e === 14) stack.push(-stack.pop()!);
          else if (e === 18) stack.pop();
          else if (e === 20) { const k = stack.pop()!; trans[k] = stack.pop()!; }
          else if (e === 21) { const k = stack.pop()!; stack.push(trans[k] ?? 0); }
          else if (e === 24) { const b2 = stack.pop()!, a = stack.pop()!; stack.push(a * b2); }
          else if (e === 26) stack.push(Math.sqrt(Math.max(0, stack.pop()!)));
          else if (e === 27) stack.push(stack[stack.length - 1]);
          else if (e === 28) { const b2 = stack.pop()!, a = stack.pop()!; stack.push(b2, a); }
          else if (e === 29) { let k = stack.pop()!; if (k < 0) k = 0; stack.push(stack[stack.length - 1 - k]); }
          else if (e === 30) {
            const j = stack.pop()!, nn = stack.pop()!;
            if (nn > 0) { const part = stack.splice(stack.length - nn, nn); const sh = ((j % nn) + nn) % nn; stack.push(...part.slice(nn - sh), ...part.slice(0, nn - sh)); }
          } else stack = [];
          break;
        }
        default: stack = [];
      }
    }
    depth--;
  };
  exec(cff.charstrings[g] ?? new Uint8Array(0));
  return { path, width: width ?? dflt };
}

export const translate = (p: Path, dx: number, dy: number): Path =>
  p.map((s) => (s[0] === "C" ? ["C", s[1] + dx, s[2] + dy, s[3] + dx, s[4] + dy, s[5] + dx, s[6] + dy] : [s[0], s[1] + dx, s[2] + dy]) as Seg);
export const scale = (p: Path, sx: number, sy: number): Path =>
  p.map((s) => (s[0] === "C" ? ["C", s[1] * sx, s[2] * sy, s[3] * sx, s[4] * sy, s[5] * sx, s[6] * sy] : [s[0], s[1] * sx, s[2] * sy]) as Seg);
export function pathBox(p: Path): [number, number, number, number] {
  const xs: number[] = [], ys: number[] = [];
  for (const s of p) for (let i = 1; i < s.length; i += 2) { xs.push(s[i] as number); ys.push(s[i + 1] as number); }
  return xs.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : [0, 0, 0, 0];
}

// TrueType quadratic contours as cubic paths (implied on-curve points between off-curve pairs).
export function quadToCubic(ol: Outline): Path {
  const out: Path = [];
  for (const c of ol) {
    if (c.length < 2) continue;
    // start at an on-curve point (or the implied one between the first two off-curve points)
    const s = c.findIndex((p) => p.on);
    const pts = s >= 0 ? [...c.slice(s), ...c.slice(0, s)] : [{ x: (c[0].x + c[1].x) / 2, y: (c[0].y + c[1].y) / 2, on: true }, ...c.slice(1), c[0]];
    const n = pts.length;
    let cur = pts[0];
    out.push(["M", cur.x, cur.y]);
    for (let i = 1; i <= n;) {
      const p = pts[i % n];
      if (p.on) { if (i < n) out.push(["L", p.x, p.y]); cur = p; i++; continue; }
      const nx = pts[(i + 1) % n];
      const end = nx.on ? nx : { x: (p.x + nx.x) / 2, y: (p.y + nx.y) / 2, on: true };
      out.push(["C", cur.x + (2 / 3) * (p.x - cur.x), cur.y + (2 / 3) * (p.y - cur.y), end.x + (2 / 3) * (p.x - end.x), end.y + (2 / 3) * (p.y - end.y), end.x, end.y]);
      cur = end;
      i += nx.on ? 2 : 1;
    }
  }
  return out;
}

// ---- outlines to Type 2 charstrings ----
function num2(v: number, out: number[]) {
  if (Number.isInteger(v) && v >= -107 && v <= 107) out.push(v + 139);
  else if (Number.isInteger(v) && v >= 108 && v <= 1131) { v -= 108; out.push((v >> 8) + 247, v & 255); }
  else if (Number.isInteger(v) && v >= -1131 && v <= -108) { v = -v - 108; out.push((v >> 8) + 251, v & 255); }
  else if (Number.isInteger(v) && v >= -32768 && v <= 32767) out.push(28, (v >> 8) & 255, v & 255);
  else { const f = Math.round(v * 65536) | 0; out.push(255, (f >>> 24) & 255, (f >>> 16) & 255, (f >>> 8) & 255, f & 255); }
}
// width: the glyph's advance minus the Private DICT's nominalWidthX (null: the default width)
// Stem hints: groups of horizontal and vertical stems ([edge, width], absolute, font units),
// each from the path segment where it takes over (Type 1 hint replacement).
export type Stem = [number, number];
export type HintGroup = { at: number; h: Stem[]; v: Stem[] };

export function encodeCharstring(p: Path, width: number | null, hints: HintGroup[] = []): Uint8Array {
  const out: number[] = [];
  let first = true;
  const args = (...a: number[]) => { if (first && width !== null) num2(Math.round(width), out); first = false; for (const v of a) num2(v, out); };
  // every stem once (sorted), declared up front; with replacement, a hintmask picks each group's
  const key = (s: Stem) => `${Math.round(s[0])},${Math.round(s[1])}`;
  const uniq = (list: Stem[]) => [...new Map(list.map((s) => [key(s), [Math.round(s[0]), Math.round(s[1])] as Stem])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const hs = uniq(hints.flatMap((g) => g.h)), vs = uniq(hints.flatMap((g) => g.v));
  const masked = hints.length > 1;
  const stemArgs = (list: Stem[]) => { const a: number[] = []; let edge = 0; for (const [e, w] of list) { a.push(e - edge, w); edge = e + w; } return a; };
  if (hs.length) { args(...stemArgs(hs)); out.push(masked ? 18 : 1); }
  if (vs.length) { args(...stemArgs(vs)); out.push(masked ? 23 : 3); }
  const mask = (g: HintGroup) => {
    const on = new Set([...g.h.map((s) => "h" + key(s)), ...g.v.map((s) => "v" + key(s))]);
    const bits = [...hs.map((s) => on.has("h" + key(s))), ...vs.map((s) => on.has("v" + key(s)))];
    if (first && width !== null) { num2(Math.round(width), out); first = false; }
    out.push(19);
    for (let i = 0; i < bits.length; i += 8) { let b = 0; for (let k = 0; k < 8; k++) if (bits[i + k]) b |= 0x80 >> k; out.push(b); }
  };
  let x = 0, y = 0;
  for (let si = 0; si < p.length; si++) {
    const s = p[si];
    if (masked) for (const g of hints) if (g.at === si) mask(g);
    // integer coordinates (font units), deltas from the rounded previous point: no drift
    if (s[0] === "M") { const nx = Math.round(s[1]), ny = Math.round(s[2]); args(nx - x, ny - y); out.push(21); x = nx; y = ny; }
    else if (s[0] === "L") { const nx = Math.round(s[1]), ny = Math.round(s[2]); args(nx - x, ny - y); out.push(5); x = nx; y = ny; }
    else {
      const r = s.slice(1).map((v) => Math.round(v as number));
      args(r[0] - x, r[1] - y, r[2] - r[0], r[3] - r[1], r[4] - r[2], r[5] - r[3]); out.push(8);
      x = r[4]; y = r[5];
    }
  }
  if (first && width !== null) num2(Math.round(width), out);
  out.push(14);
  return Uint8Array.from(out);
}

// ---- writing ----
function encDictNum(v: number, out: number[], fixed = false) {
  if (fixed) { out.push(29, (v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); return; }
  if (Number.isInteger(v)) {
    if (v >= -107 && v <= 107) out.push(v + 139);
    else if (v >= 108 && v <= 1131) { v -= 108; out.push((v >> 8) + 247, v & 255); }
    else if (v >= -1131 && v <= -108) { v = -v - 108; out.push((v >> 8) + 251, v & 255); }
    else if (v >= -32768 && v <= 32767) out.push(28, (v >> 8) & 255, v & 255);
    else encDictNum(v, out, true);
    return;
  }
  const s = String(+v.toPrecision(10)).replace("e-", "c").replace("e+", "e").replace("e", "b");
  const nib: number[] = [];
  for (const ch of s) nib.push(ch === "." ? 10 : ch === "b" ? 11 : ch === "c" ? 12 : ch === "-" ? 14 : +ch);
  nib.push(15);
  if (nib.length % 2) nib.push(15);
  out.push(30);
  for (let i = 0; i < nib.length; i += 2) out.push((nib[i] << 4) | nib[i + 1]);
}
const opBytes = (op: number) => (op >= 1200 ? [12, op - 1200] : [op]);
function dictBytes(entries: { op: number; args: number[]; fixed?: boolean }[], raw: Entry[] = []): number[] {
  // the new entries first (a CID font's ROS must open its Top DICT), then the kept ones as they were
  const out: number[] = [];
  for (const e of entries) { for (const a of e.args) encDictNum(a, out, e.fixed); out.push(...opBytes(e.op)); }
  for (const e of raw) out.push(...e.raw);
  return out;
}
function indexBytes(items: ArrayLike<number>[]): number[] {
  const out: number[] = [];
  out.push((items.length >> 8) & 255, items.length & 255);
  if (!items.length) return out;
  let total = 1;
  for (const it of items) total += it.length;
  const osz = total < 0x100 ? 1 : total < 0x10000 ? 2 : total < 0x1000000 ? 3 : 4;
  out.push(osz);
  let off = 1;
  const put = (v: number) => { for (let k = osz - 1; k >= 0; k--) out.push((v >>> (k * 8)) & 255); };
  put(off);
  for (const it of items) { off += it.length; put(off); }
  for (const it of items) for (let i = 0; i < it.length; i++) out.push(it[i]);
  return out;
}

// Top DICT keys kept in the copy (geometry and painting); names, charset, encoding and the
// CID keys are written anew.
const KEEP_TOP = new Set([5, 1202, 1203, 1204, 1205, 1206, 1207, 1208]);

export type NewCffGlyph = { charstring: Uint8Array; fd: number };

// The program as a CID-keyed CFF whose CIDs are its glyph numbers, with `added` glyphs after its own.
export function writeCidCff(cff: Cff, added: NewCffGlyph[]): Uint8Array {
  const charstrings = [...cff.charstrings, ...added.map((a) => a.charstring)];
  const n = charstrings.length;
  const fdSel = [...cff.fdSelect.slice(0, cff.charstrings.length), ...added.map((a) => a.fd)];
  const strings = [...cff.strings, ascii("Adobe"), ascii("Identity")];
  const sidAdobe = 391 + cff.strings.length;
  // FD dicts: the program's own (CID-keyed), or one holding its Private DICT
  const fdDicts = cff.fds.map((fd) => (cff.isCid ? fd.dict.filter((e) => e.op !== 18) : []));
  const charset = [2, 0, 1, ((n - 2) >> 8) & 255, (n - 2) & 255];
  const fdSelect: number[] = [3];
  const ranges: [number, number][] = [];
  fdSel.forEach((fd, g) => { if (!ranges.length || ranges[ranges.length - 1][1] !== fd) ranges.push([g, fd]); });
  fdSelect.push((ranges.length >> 8) & 255, ranges.length & 255);
  for (const [g, fd] of ranges) fdSelect.push((g >> 8) & 255, g & 255, fd);
  fdSelect.push((n >> 8) & 255, n & 255);

  const header = [1, 0, 4, 4];
  const nameIdx = indexBytes([ascii(cff.name || "AllKit")]);
  const strIdx = indexBytes(strings);
  const gsubrIdx = indexBytes(cff.gsubrs);
  const csIdx = indexBytes(charstrings);
  const keep = cff.top.filter((e) => KEEP_TOP.has(e.op));
  const topFor = (o: { charset: number; cs: number; fdArray: number; fdSel: number }) => dictBytes([
    { op: 1230, args: [sidAdobe, sidAdobe + 1, 0] },
    { op: 1234, args: [n] },
    { op: 15, args: [o.charset], fixed: true },
    { op: 17, args: [o.cs], fixed: true },
    { op: 1236, args: [o.fdArray], fixed: true },
    { op: 1237, args: [o.fdSel], fixed: true },
  ], keep);
  const topLen = indexBytes([topFor({ charset: 0, cs: 0, fdArray: 0, fdSel: 0 })]).length;
  let at = header.length + nameIdx.length + topLen + strIdx.length + gsubrIdx.length;
  const charsetAt = at; at += charset.length;
  const fdSelAt = at; at += fdSelect.length;
  const csAt = at; at += csIdx.length;
  // the FD array, then each Private DICT followed by its local subroutines
  const privs = cff.fds.map((fd) => {
    const body = (subrsOff: number) => dictBytes(fd.subrs.length ? [{ op: 19, args: [subrsOff], fixed: true }] : [], fd.priv.filter((e) => e.op !== 19));
    const len = body(0).length;
    return { bytes: body(len), subrs: fd.subrs.length ? indexBytes(fd.subrs) : [] };
  });
  const fdArrFor = (offs: number[]) => indexBytes(fdDicts.map((d, i) => dictBytes([{ op: 18, args: [privs[i].bytes.length, offs[i]], fixed: true }], d)));
  const fdArrAt = at; at += fdArrFor(privs.map(() => 0)).length;
  const privOffs: number[] = [];
  for (const p of privs) { privOffs.push(at); at += p.bytes.length + p.subrs.length; }
  const out = [
    ...header, ...nameIdx, ...indexBytes([topFor({ charset: charsetAt, cs: csAt, fdArray: fdArrAt, fdSel: fdSelAt })]), ...strIdx, ...gsubrIdx,
    ...charset, ...fdSelect, ...csIdx, ...fdArrFor(privOffs),
  ];
  for (const p of privs) out.push(...p.bytes, ...p.subrs);
  return Uint8Array.from(out);
}

const ascii = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0) & 0xff));

// ---- Type 1 programs ----
function t1decrypt(b: Uint8Array, r: number, skip: number): Uint8Array {
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) { const c = b[i]; out[i] = c ^ (r >> 8); r = ((c + r) * 52845 + 22719) & 0xffff; }
  return out.subarray(skip);
}
const latin = (b: Uint8Array) => new TextDecoder("latin1").decode(b);

export type Type1 = { names: string[]; charstrings: Uint8Array[]; subrs: Uint8Array[]; fontMatrix: number[]; name: string };

// The glyphs of a Type 1 program (PFA or PFB, as PDF embeds it with Length1).
export function readType1Font(data: Uint8Array, length1: number): Type1 {
  if (data[0] === 0x80 && data[1] === 1) {
    const parts: Uint8Array[] = [];
    let o = 0;
    while (data[o] === 0x80 && data[o + 1] !== 3) {
      const len = data[o + 2] | (data[o + 3] << 8) | (data[o + 4] << 16) | (data[o + 5] << 24);
      parts.push(data.subarray(o + 6, o + 6 + len));
      o += 6 + len;
    }
    length1 = parts[0].length;
    const all = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let k = 0;
    for (const p of parts) { all.set(p, k); k += p.length; }
    data = all;
  }
  let clearLen = length1;
  if (!clearLen || clearLen > data.length) { const e = latin(data).indexOf("eexec"); clearLen = e >= 0 ? e + 6 : data.length; }
  const clear = latin(data.subarray(0, clearLen));
  const fm = /\/FontMatrix\s*\[([^\]]*)\]/.exec(clear)?.[1].trim().split(/\s+/).map(Number);
  const name = /\/FontName\s*\/(\S+)/.exec(clear)?.[1] ?? "Type1";
  let enc = data.subarray(clearLen);
  while (enc.length && /\s/.test(String.fromCharCode(enc[0]))) enc = enc.subarray(1);
  if (enc.length >= 4 && [...enc.subarray(0, 4)].every((c) => /[0-9A-Fa-f]/.test(String.fromCharCode(c)))) {
    const hex = latin(enc).replace(/[^0-9A-Fa-f]/g, "");
    enc = Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
  }
  const priv = t1decrypt(enc, 55665, 4);
  const text = latin(priv);
  const lenIV = +(/\/lenIV\s+(-?\d+)/.exec(text)?.[1] ?? 4);
  const dec = (b: Uint8Array) => (lenIV < 0 ? b : t1decrypt(b, 4330, lenIV));
  // binary entries: <number> <len> RD <bytes>   or   /<name> <len> RD <bytes>
  const readBin = (from: number) => {
    const m = /^\s*(\d+)\s+(\S+)\s/.exec(text.slice(from, from + 40));
    if (!m) return null;
    const start = from + m[0].length;
    return { bytes: priv.subarray(start, start + +m[1]), end: start + +m[1] };
  };
  const subrs: Uint8Array[] = [];
  const sIdx = text.indexOf("/Subrs");
  if (sIdx >= 0) {
    const re = /dup\s+(\d+)\s+/y;
    let i = text.indexOf("array", sIdx);
    while (i >= 0) {
      const d = text.indexOf("dup", i);
      const cs = text.indexOf("/CharStrings", i);
      if (d < 0 || (cs >= 0 && d > cs)) break;
      re.lastIndex = d;
      const m = re.exec(text);
      if (!m) { i = d + 3; continue; }
      const b = readBin(d + m[0].length - 1);
      if (!b) break;
      subrs[+m[1]] = dec(b.bytes);
      i = b.end;
    }
  }
  const names: string[] = [], charstrings: Uint8Array[] = [];
  let i = text.indexOf("/CharStrings");
  if (i >= 0) {
    i = text.indexOf("begin", i) + 5;
    const re = /\/([^\s/[\]{}()<>]+)\s+/y;
    for (;;) {
      const slash = text.indexOf("/", i);
      const endAt = text.indexOf("end", i);
      if (slash < 0 || (endAt >= 0 && endAt < slash && !/\S/.test(text.slice(i, endAt)))) break;
      re.lastIndex = slash;
      const m = re.exec(text);
      if (!m) break;
      const b = readBin(slash + m[0].length - 1);
      if (!b) break;
      names.push(m[1]);
      charstrings.push(dec(b.bytes));
      i = b.end;
    }
  }
  return { names, charstrings, subrs, fontMatrix: fm && fm.length === 6 ? fm : [0.001, 0, 0, 0.001, 0, 0], name };
}

// A Type 1 charstring run into an outline (absolute font units) and its advance.
export function type1Path(t1: Type1, g: number, depth = 0): { path: Path; width: number; sbx: number; hints: HintGroup[] } {
  const path: Path = [];
  // stem hints, by group: a hint replacement (OtherSubrs 3) starts a new group at the next stem
  const hints: HintGroup[] = [];
  let newGroup = true;
  const stem = (dir: "h" | "v", e: number, w: number) => {
    if (newGroup) { hints.push({ at: path.length, h: [], v: [] }); newGroup = false; }
    hints[hints.length - 1][dir].push([e, w]);
  };
  let x = 0, y = 0, width = 0, sbx = 0, sby = 0;
  let stack: number[] = [];
  const ps: number[] = [];
  let flex: [number, number][] | null = null;
  let done = false;
  const exec = (cs: Uint8Array, lvl: number) => {
    if (lvl > 10) return;
    for (let i = 0; i < cs.length && !done;) {
      const v = cs[i];
      if (v >= 32) {
        if (v <= 246) { stack.push(v - 139); i++; }
        else if (v <= 250) { stack.push((v - 247) * 256 + cs[i + 1] + 108); i += 2; }
        else if (v <= 254) { stack.push(-(v - 251) * 256 - cs[i + 1] - 108); i += 2; }
        else { stack.push((cs[i + 1] << 24) | (cs[i + 2] << 16) | (cs[i + 3] << 8) | cs[i + 4]); i += 5; }
        continue;
      }
      i++;
      const s = stack;
      switch (v) {
        case 13: sbx = s[0]; width = s[1]; x = s[0]; y = 0; stack = []; break;
        case 21: if (flex) { x += s[0]; y += s[1]; flex.push([x, y]); } else { x += s[0]; y += s[1]; path.push(["M", x, y]); } stack = []; break;
        case 22: if (flex) { x += s[0]; flex.push([x, y]); } else { x += s[0]; path.push(["M", x, y]); } stack = []; break;
        case 4: if (flex) { y += s[0]; flex.push([x, y]); } else { y += s[0]; path.push(["M", x, y]); } stack = []; break;
        case 5: x += s[0]; y += s[1]; path.push(["L", x, y]); stack = []; break;
        case 6: x += s[0]; path.push(["L", x, y]); stack = []; break;
        case 7: y += s[0]; path.push(["L", x, y]); stack = []; break;
        case 8: { const x1 = x + s[0], y1 = y + s[1], x2 = x1 + s[2], y2 = y1 + s[3]; x = x2 + s[4]; y = y2 + s[5]; path.push(["C", x1, y1, x2, y2, x, y]); stack = []; break; }
        case 30: { const x1 = x, y1 = y + s[0], x2 = x1 + s[1], y2 = y1 + s[2]; x = x2 + s[3]; y = y2; path.push(["C", x1, y1, x2, y2, x, y]); stack = []; break; }
        case 31: { const x1 = x + s[0], y1 = y, x2 = x1 + s[1], y2 = y1 + s[2]; x = x2; y = y2 + s[3]; path.push(["C", x1, y1, x2, y2, x, y]); stack = []; break; }
        case 9: stack = []; break; // closepath: contours close themselves
        case 10: { const k = stack.pop()!; if (t1.subrs[k]) exec(t1.subrs[k], lvl + 1); break; }
        case 11: return;
        case 14: done = true; break;
        case 1: stem("h", sby + s[0], s[1]); stack = []; break;
        case 3: stem("v", sbx + s[0], s[1]); stack = []; break;
        case 12: {
          const e = cs[i++];
          if (e === 7) { sbx = s[0]; sby = s[1]; x = s[0]; y = s[1]; width = s[2]; stack = []; }
          else if (e === 2) { for (let k = 0; k + 1 < s.length && k < 6; k += 2) stem("h", sby + s[k], s[k + 1]); stack = []; }
          else if (e === 1) { for (let k = 0; k + 1 < s.length && k < 6; k += 2) stem("v", sbx + s[k], s[k + 1]); stack = []; }
          else if (e === 6) {
            const [asb, adx, ady, bc, ac] = s;
            const bg = t1.names.indexOf(STANDARD[bc] ?? ""), ag = t1.names.indexOf(STANDARD[ac] ?? "");
            if (bg >= 0 && depth < 2) { const b = type1Path(t1, bg, depth + 1); path.push(...b.path); }
            if (ag >= 0 && depth < 2) path.push(...translate(type1Path(t1, ag, depth + 1).path, adx - asb, ady));
            hints.length = 0; // (an accented letter built by seac: no hints of its own)
            done = true;
          } else if (e === 12) { const b2 = stack.pop()!, a = stack.pop()!; stack.push(b2 ? a / b2 : 0); }
          else if (e === 16) {
            const no = stack.pop()!, n = stack.pop()!;
            const args = stack.splice(stack.length - n, n);
            if (no === 1) flex = [];
            else if (no === 0 && flex) {
              const p = flex.slice(1);
              if (p.length >= 6) { path.push(["C", ...p[0], ...p[1], ...p[2]]); path.push(["C", ...p[3], ...p[4], ...p[5]]); x = p[5][0]; y = p[5][1]; }
              flex = null;
              ps.push(y, x);
            } else if (no === 3) { ps.push(args[0] ?? 3); newGroup = true; } // hint replacement: the next stems are a new group
            else if (no !== 2) ps.push(...args.reverse());
          } else if (e === 17) stack.push(ps.pop() ?? 0);
          else if (e === 33) { x = s[0]; y = s[1]; stack = []; }
          else stack = [];
          break;
        }
        default: stack = [];
      }
    }
  };
  exec(t1.charstrings[g] ?? new Uint8Array(0), 0);
  return { path, width, sbx, hints };
}

// A Type 1 program as a name-keyed CFF (outlines converted, .notdef first), to extend like any CFF.
export function cffFromType1(t1: Type1): Cff {
  const order = t1.names.map((_, i) => i);
  const nd = t1.names.indexOf(".notdef");
  if (nd > 0) { order.splice(nd, 1); order.unshift(nd); }
  const strings: Uint8Array[] = [];
  const sids: number[] = [];
  const charstrings = order.map((g) => { const r = type1Path(t1, g); return encodeCharstring(r.path, r.width, r.hints); });
  for (const g of order) {
    const name = t1.names[g];
    let sid = STD_STRINGS.indexOf(name);
    if (sid < 0) { sid = 391 + strings.length; strings.push(ascii(name)); }
    sids.push(sid);
  }
  sids[0] = 0;
  const fm = t1.fontMatrix;
  const top: Dict = fm[0] !== 0.001 || fm[3] !== 0.001 ? readDict(Uint8Array.from(dictBytes([{ op: 1207, args: fm }]))) : [];
  const cff: Cff = { name: t1.name, top, strings, gsubrs: [], charstrings, isCid: false, ids: sids, fds: [{ dict: [], priv: [], subrs: [] }], fdSelect: order.map(() => 0) };
  cff.names = order.map((g) => t1.names[g]);
  return cff;
}

// Private DICT nominal width of a Font DICT (charstring widths are stored relative to it).
export const nominalWidth = (cff: Cff, fd: number) => dget(cff.fds[fd]?.priv ?? [], 21)?.[0] ?? 0;
// Font units per em (1 / FontMatrix scale).
export function unitsPerEm(cff: Cff): number {
  const m = dget(cff.top, 1207);
  return m && m[0] ? Math.round(1 / m[0]) : 1000;
}

const STD_STRINGS = (".notdef space exclam quotedbl numbersign dollar percent ampersand quoteright parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore quoteleft a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde exclamdown cent sterling fraction yen florin section currency quotesingle quotedblleft guillemotleft guilsinglleft guilsinglright fi fl endash dagger daggerdbl periodcentered paragraph bullet quotesinglbase quotedblbase quotedblright guillemotright ellipsis perthousand questiondown grave acute circumflex tilde macron breve dotaccent dieresis ring cedilla hungarumlaut ogonek caron emdash AE ordfeminine Lslash Oslash OE ordmasculine ae dotlessi lslash oslash oe germandbls onesuperior logicalnot mu trademark Eth onehalf plusminus Thorn onequarter divide brokenbar degree thorn threequarters twosuperior registered minus eth multiply threesuperior copyright Aacute Acircumflex Adieresis Agrave Aring Atilde Ccedilla Eacute Ecircumflex Edieresis Egrave Iacute Icircumflex Idieresis Igrave Ntilde Oacute Ocircumflex Odieresis Ograve Otilde Scaron Uacute Ucircumflex Udieresis Ugrave Yacute Ydieresis Zcaron aacute acircumflex adieresis agrave aring atilde ccedilla eacute ecircumflex edieresis egrave iacute icircumflex idieresis igrave ntilde oacute ocircumflex odieresis ograve otilde scaron uacute ucircumflex udieresis ugrave yacute ydieresis zcaron exclamsmall Hungarumlautsmall dollaroldstyle dollarsuperior ampersandsmall Acutesmall parenleftsuperior parenrightsuperior twodotenleader onedotenleader zerooldstyle oneoldstyle twooldstyle threeoldstyle fouroldstyle fiveoldstyle sixoldstyle sevenoldstyle eightoldstyle nineoldstyle commasuperior threequartersemdash periodsuperior questionsmall asuperior bsuperior centsuperior dsuperior esuperior isuperior lsuperior msuperior nsuperior osuperior rsuperior ssuperior tsuperior ff ffi ffl parenleftinferior parenrightinferior Circumflexsmall hyphensuperior Gravesmall Asmall Bsmall Csmall Dsmall Esmall Fsmall Gsmall Hsmall Ismall Jsmall Ksmall Lsmall Msmall Nsmall Osmall Psmall Qsmall Rsmall Ssmall Tsmall Usmall Vsmall Wsmall Xsmall Ysmall Zsmall colonmonetary onefitted rupiah Tildesmall exclamdownsmall centoldstyle Lslashsmall Scaronsmall Zcaronsmall Dieresissmall Brevesmall Caronsmall Gravesmall Macronsmall figuredash hypheninferior Ogoneksmall Ringsmall Cedillasmall questiondownsmall oneeighth threeeighths fiveeighths seveneighths onethird twothirds zerosuperior foursuperior fivesuperior sixsuperior sevensuperior eightsuperior ninesuperior zeroinferior oneinferior twoinferior threeinferior fourinferior fiveinferior sixinferior seveninferior eightinferior nineinferior centinferior dollarinferior periodinferior commainferior Agravesmall Aacutesmall Acircumflexsmall Atildesmall Adieresissmall Aringsmall AEsmall Ccedillasmall Egravesmall Eacutesmall Ecircumflexsmall Edieresissmall Igravesmall Iacutesmall Icircumflexsmall Idieresissmall Ethsmall Ntildesmall Ogravesmall Oacutesmall Ocircumflexsmall Otildesmall Odieresissmall OEsmall Oslashsmall Ugravesmall Uacutesmall Ucircumflexsmall Udieresissmall Yacutesmall Thornsmall Ydieresissmall 001.000 001.001 001.002 001.003 Black Bold Book Light Medium Regular Roman Semibold").split(" ");

// Standard encoding (seac's codes), by code.
const STANDARD: string[] = (() => {
  const a: string[] = [];
  const put = (from: number, names: string) => names.split(" ").forEach((n, i) => (a[from + i] = n));
  put(32, "space exclam quotedbl numbersign dollar percent ampersand quoteright parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore quoteleft a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde");
  put(161, "exclamdown cent sterling fraction yen florin section currency quotesingle quotedblleft guillemotleft guilsinglleft guilsinglright fi fl");
  put(177, "endash dagger daggerdbl periodcentered");
  put(182, "paragraph bullet quotesinglbase quotedblbase quotedblright guillemotright ellipsis perthousand");
  put(191, "questiondown");
  put(193, "grave acute circumflex tilde macron breve dotaccent dieresis");
  put(202, "ring cedilla");
  put(205, "hungarumlaut ogonek caron emdash");
  a[225] = "AE"; a[227] = "ordfeminine"; a[232] = "Lslash"; a[233] = "Oslash"; a[234] = "OE"; a[235] = "ordmasculine";
  a[241] = "ae"; a[245] = "dotlessi"; a[248] = "lslash"; a[249] = "oslash"; a[250] = "oe"; a[251] = "germandbls";
  return a;
})();
