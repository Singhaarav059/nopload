// What glyphs an embedded font program holds, for each kind PDF embeds: TrueType (FontFile2),
// CFF (FontFile3 Type1C / CIDFontType0C / OpenType) and Type 1 (FontFile, eexec-encrypted).
// A subset font lists only the glyphs its document used; typing a letter it lacks must be
// caught here, before the letter silently draws as nothing.

import { Sfnt } from "./sfnt";
import { CFF_STRINGS, ENCODINGS } from "./glyphnames";

export type Program = {
  kind: "truetype" | "cff" | "type1";
  sfnt?: Sfnt;              // TrueType, or OpenType wrapping CFF
  names?: string[];         // glyph names by glyph number (CFF, Type 1, TrueType post table)
  cids?: Map<number, number>; // CID-keyed CFF: CID to glyph number
  builtin?: Map<number, string>; // the program's own encoding: code to glyph name
  numGlyphs: number;
  raw?: Uint8Array;         // the program's bytes (CFF and Type 1: to extend them, cff.ts)
  length1?: number;
};

export function readProgram(kind: "FontFile" | "FontFile2" | "FontFile3", sub: string | null, data: Uint8Array, length1 = 0): Program | null {
  const p = readProgramOnly(kind, sub, data, length1);
  if (p && p.kind !== "truetype") { p.raw = p.sfnt?.tables.get("CFF ") ?? data; p.length1 = length1; }
  return p;
}

function readProgramOnly(kind: "FontFile" | "FontFile2" | "FontFile3", sub: string | null, data: Uint8Array, length1 = 0): Program | null {
  try {
    if (kind === "FontFile2" || (kind === "FontFile3" && sub === "OpenType")) {
      const sfnt = new Sfnt(data);
      if (sfnt.isCff) {
        const cff = readCff(sfnt.tables.get("CFF ")!);
        return { ...cff, sfnt, kind: "cff" };
      }
      return { kind: "truetype", sfnt, names: sfnt.names ?? undefined, numGlyphs: sfnt.numGlyphs };
    }
    if (kind === "FontFile3") return readCff(data);
    if (kind === "FontFile") return readType1(data, length1);
  } catch {
    return null;
  }
  return null;
}

// ---- CFF ----
function index(b: Uint8Array, o: number): { items: Uint8Array[]; end: number } {
  const count = (b[o] << 8) | b[o + 1];
  if (!count) return { items: [], end: o + 2 };
  const osz = b[o + 2];
  const off = (k: number) => { let v = 0; for (let i = 0; i < osz; i++) v = v * 256 + b[o + 3 + k * osz + i]; return v; };
  const data0 = o + 3 + (count + 1) * osz - 1;
  const items: Uint8Array[] = [];
  for (let k = 0; k < count; k++) items.push(b.subarray(data0 + off(k), data0 + off(k + 1)));
  return { items, end: data0 + off(count) };
}

function dict(d: Uint8Array): Map<number, number[]> {
  const out = new Map<number, number[]>();
  let ops: number[] = [];
  for (let i = 0; i < d.length;) {
    const b0 = d[i];
    if (b0 <= 21) {
      let key = b0;
      i++;
      if (b0 === 12) key = 1200 + d[i++];
      out.set(key, ops);
      ops = [];
    } else if (b0 === 28) { ops.push(((d[i + 1] << 24) >> 16) | d[i + 2]); i += 3; }
    else if (b0 === 29) { ops.push((d[i + 1] << 24) | (d[i + 2] << 16) | (d[i + 3] << 8) | d[i + 4]); i += 5; }
    else if (b0 === 30) { // real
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
      ops.push(parseFloat(s) || 0);
    } else if (b0 >= 32 && b0 <= 246) { ops.push(b0 - 139); i++; }
    else if (b0 >= 247 && b0 <= 250) { ops.push((b0 - 247) * 256 + d[i + 1] + 108); i += 2; }
    else if (b0 >= 251 && b0 <= 254) { ops.push(-(b0 - 251) * 256 - d[i + 1] - 108); i += 2; }
    else i++;
  }
  return out;
}

export function readCff(b: Uint8Array): Program {
  const hdr = b[2];
  const names = index(b, hdr);
  const top = index(b, names.end);
  const strings = index(b, top.end);
  const str = (sid: number) => (sid < 391 ? CFF_STRINGS[sid] : String.fromCharCode(...(strings.items[sid - 391] ?? [])));
  const td = dict(top.items[0] ?? new Uint8Array(0));
  const csOff = td.get(17)?.[0] ?? 0;
  const nGlyphs = csOff ? index(b, csOff).items.length : 0;
  const isCid = td.has(1230);
  const charsetOff = td.get(15)?.[0] ?? 0;
  const ids: number[] = [0];
  if (charsetOff > 2) {
    const fmt = b[charsetOff];
    let o = charsetOff + 1;
    if (fmt === 0) for (let g = 1; g < nGlyphs; g++, o += 2) ids.push((b[o] << 8) | b[o + 1]);
    else {
      while (ids.length < nGlyphs && o < b.length) {
        const first = (b[o] << 8) | b[o + 1];
        const left = fmt === 1 ? b[o + 2] : (b[o + 2] << 8) | b[o + 3];
        o += fmt === 1 ? 3 : 4;
        for (let k = 0; k <= left && ids.length < nGlyphs; k++) ids.push(first + k);
      }
    }
  } else {
    // predefined charsets: ISOAdobe (0) is SIDs 0.. in order; Expert ones are rare
    for (let g = 1; g < nGlyphs; g++) ids.push(g);
  }
  if (isCid) {
    const cids = new Map<number, number>();
    ids.forEach((cid, g) => cids.set(cid, g));
    return { kind: "cff", cids, numGlyphs: nGlyphs };
  }
  const glyphNames = ids.map(str);
  // the font's own encoding
  const builtin = new Map<number, string>();
  const encOff = td.get(16)?.[0] ?? 0;
  if (encOff === 0 || encOff === 1) {
    const std = ENCODINGS[encOff ? "ExpertEncoding" : "StandardEncoding"];
    const have = new Set(glyphNames);
    std.forEach((n, c) => n && have.has(n) && builtin.set(c, n));
  } else {
    const fmt = b[encOff] & 0x7f;
    let o = encOff + 1;
    if (fmt === 0) { const n = b[o++]; for (let k = 1; k <= n; k++) builtin.set(b[o++], glyphNames[k]); }
    else if (fmt === 1) {
      const n = b[o++];
      let g = 1;
      for (let k = 0; k < n; k++) { const first = b[o], left = b[o + 1]; o += 2; for (let c = first; c <= first + left; c++) builtin.set(c, glyphNames[g++]); }
    }
    if (b[encOff] & 0x80) { const n = b[o++]; for (let k = 0; k < n; k++, o += 3) builtin.set(b[o], str((b[o + 1] << 8) | b[o + 2])); }
  }
  return { kind: "cff", names: glyphNames, builtin, numGlyphs: nGlyphs };
}

// ---- Type 1 ----
function decrypt(b: Uint8Array, r: number, skip: number): Uint8Array {
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    out[i] = c ^ (r >> 8);
    r = ((c + r) * 52845 + 22719) & 0xffff;
  }
  return out.subarray(skip);
}

export function readType1(data: Uint8Array, length1: number): Program {
  // PFB segments, if any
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
  let clearLen = length1 || data.length;
  const text = asc(data.subarray(0, Math.min(data.length, clearLen)));
  if (!length1) { const e = text.indexOf("eexec"); clearLen = e >= 0 ? e + 6 : data.length; }
  const clear = asc(data.subarray(0, clearLen));
  const builtin = new Map<number, string>();
  for (const m of clear.matchAll(/dup\s+(\d+)\s*\/([^\s/[\]{}()<>]+)\s+put/g)) builtin.set(+m[1], m[2]);
  if (/\/Encoding\s+StandardEncoding/.test(clear)) ENCODINGS.StandardEncoding.forEach((n, c) => n && builtin.set(c, n));
  let enc = data.subarray(clearLen);
  // hex form of the encrypted part
  if (enc.length >= 4 && [...enc.subarray(0, 4)].every((c) => /[0-9A-Fa-f\s]/.test(String.fromCharCode(c)))) {
    const hex = asc(enc).replace(/[^0-9A-Fa-f]/g, "");
    enc = Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
  } else while (enc.length && /\s/.test(String.fromCharCode(enc[0]))) enc = enc.subarray(1);
  const priv = decrypt(enc, 55665, 4);
  const names: string[] = [];
  let i = indexOfAscii(priv, "/CharStrings");
  if (i >= 0) {
    i += 12;
    const n = priv.length;
    while (i < n) {
      // /name len RD <len bytes>
      while (i < n && priv[i] !== 0x2f && !(priv[i] === 0x65 && priv[i + 1] === 0x6e && priv[i + 2] === 0x64)) i++; // "end"
      if (i >= n || priv[i] !== 0x2f) break;
      let j = i + 1;
      while (j < n && priv[j] > 32 && priv[j] !== 0x2f) j++;
      const name = String.fromCharCode(...priv.subarray(i + 1, j));
      while (j < n && priv[j] <= 32) j++;
      let len = 0;
      while (j < n && priv[j] >= 0x30 && priv[j] <= 0x39) len = len * 10 + priv[j++] - 0x30;
      while (j < n && priv[j] <= 32) j++;
      while (j < n && priv[j] > 32) j++; // RD or -|
      j++;
      names.push(name);
      i = j + len;
    }
  }
  return { kind: "type1", names, builtin, numGlyphs: names.length };
}

function indexOfAscii(b: Uint8Array, s: string) {
  outer: for (let i = 0; i + s.length <= b.length; i++) {
    for (let k = 0; k < s.length; k++) if (b[i + k] !== s.charCodeAt(k)) continue outer;
    return i;
  }
  return -1;
}

const asc = (b: Uint8Array) => new TextDecoder("latin1").decode(b);
