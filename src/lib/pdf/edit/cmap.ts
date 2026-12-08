// CMaps: a ToUnicode map (codes to text) and an embedded encoding CMap (how many bytes each code
// takes, and code to CID).

import { Lexer, type Tok } from "./lexer";

export type Codespace = { bytes: number; lo: number; hi: number }[];
export type CMap = { codespace: Codespace; toUni: Map<number, string>; toCid: Map<number, number>; cidRanges: [number, number, number][] };

const num = (b: Uint8Array) => b.reduce((v, x) => v * 256 + x, 0);

function utf16(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]);
  if (b.length & 1) s += String.fromCharCode(b[b.length - 1]);
  return s;
}

export function parseCMap(data: Uint8Array): CMap {
  const lx = new Lexer(data);
  const out: CMap = { codespace: [], toUni: new Map(), toCid: new Map(), cidRanges: [] };
  const stack: Tok[] = [];
  for (;;) {
    const t = lx.next();
    if (t === null) break;
    if (t === "]" || t === ">>") continue;
    if ("op" in t) {
      const op = t.op;
      if (op === "endcodespacerange") {
        for (let i = 0; i + 1 < stack.length; i += 2) {
          const a = stack[i], b = stack[i + 1];
          if (a.t === "str" && b.t === "str") out.codespace.push({ bytes: a.v.length, lo: num(a.v), hi: num(b.v) });
        }
      } else if (op === "endbfchar") {
        for (let i = 0; i + 1 < stack.length; i += 2) {
          const a = stack[i], b = stack[i + 1];
          if (a.t === "str" && b.t === "str") out.toUni.set(num(a.v), utf16(b.v));
          else if (a.t === "str" && b.t === "name") out.toUni.set(num(a.v), b.v);
        }
      } else if (op === "endbfrange") {
        for (let i = 0; i + 2 < stack.length; i += 3) {
          const a = stack[i], b = stack[i + 1], c = stack[i + 2];
          if (a.t !== "str" || b.t !== "str") continue;
          const lo = num(a.v), hi = Math.min(num(b.v), lo + 0xffff);
          if (c.t === "str") {
            const base = c.v.slice();
            for (let code = lo; code <= hi; code++) {
              out.toUni.set(code, utf16(base));
              // increment the last byte (carrying)
              for (let k = base.length - 1; k >= 0; k--) { if (++base[k] <= 255) break; base[k] = 0; }
            }
          } else if (c.t === "arr") c.v.forEach((x, k) => x.t === "str" && lo + k <= hi && out.toUni.set(lo + k, utf16(x.v)));
        }
      } else if (op === "endcidchar") {
        for (let i = 0; i + 1 < stack.length; i += 2) {
          const a = stack[i], b = stack[i + 1];
          if (a.t === "str" && b.t === "num") out.toCid.set(num(a.v), b.v);
        }
      } else if (op === "endcidrange") {
        for (let i = 0; i + 2 < stack.length; i += 3) {
          const a = stack[i], b = stack[i + 1], c = stack[i + 2];
          if (a.t === "str" && b.t === "str" && c.t === "num") out.cidRanges.push([num(a.v), num(b.v), c.v]);
        }
      }
      if (op.startsWith("end") || op.startsWith("begin") || op === "def") stack.length = 0;
    } else stack.push(t);
  }
  return out;
}

// Splits a string's bytes into codes by the codespace (one byte each if there's none).
export function splitCodes(b: Uint8Array, cs: Codespace | null, fixed: number): { code: number; len: number }[] {
  const out: { code: number; len: number }[] = [];
  for (let i = 0; i < b.length;) {
    let len = fixed;
    if (cs?.length) {
      len = 0;
      for (let n = 1; n <= 4 && i + n <= b.length && !len; n++) {
        const v = num(b.subarray(i, i + n));
        if (cs.some((r) => r.bytes === n && v >= r.lo && v <= r.hi)) len = n;
      }
      if (!len) len = Math.min(cs.reduce((m, r) => Math.min(m, r.bytes), 4), b.length - i) || 1;
    }
    len = Math.min(len, b.length - i);
    out.push({ code: num(b.subarray(i, i + len)), len });
    i += len;
  }
  return out;
}

export function cidOf(cm: CMap, code: number): number {
  const d = cm.toCid.get(code);
  if (d !== undefined) return d;
  for (const [lo, hi, c] of cm.cidRanges) if (code >= lo && code <= hi) return c + code - lo;
  return 0;
}

// ---- predefined CMaps (UniGB-UCS2-H, 90ms-RKSJ-H, …): pdf.js's binary CMaps, read here ----
export type Predefined = CMap & { name: string; vertical: boolean };

const cache = new Map<string, Promise<Predefined | null>>();
async function loadFile(name: string): Promise<Uint8Array> {
  const { donorFiles } = await import("./donor");
  return donorFiles.load(`pdfjs/cmaps/${name}.bcmap`);
}

// The CMap `name` (and the CMaps it uses), or null if there's no such file.
export function predefinedCMap(name: string): Promise<Predefined | null> {
  if (!/^[A-Za-z0-9-]+$/.test(name)) return Promise.resolve(null);
  let p = cache.get(name);
  if (!p) {
    p = (async () => {
      const data = await loadFile(name).catch(() => null);
      if (!data) return null;
      const out: Predefined = { name, vertical: false, codespace: [], toUni: new Map(), toCid: new Map(), cidRanges: [] };
      const use = readBinaryCMap(data, out);
      if (use) {
        const base = await predefinedCMap(use);
        if (base) {
          if (!out.codespace.length) out.codespace = base.codespace;
          for (const [k, v] of base.toCid) if (!out.toCid.has(k)) out.toCid.set(k, v);
          out.cidRanges.push(...base.cidRanges);
          for (const [k, v] of base.toUni) if (!out.toUni.has(k)) out.toUni.set(k, v);
        }
      }
      return out;
    })();
    cache.set(name, p);
  }
  return p;
}

// pdf.js's bcmap format: a header byte (bit 0: vertical), then records of codespace, notdef,
// cid and bf (to Unicode) ranges and singles, with numbers 7 bits a byte and deltas from the
// previous record. Returns the name of a CMap this one uses, if any.
function readBinaryCMap(d: Uint8Array, out: Predefined): string | null {
  let pos = 0;
  const byte = () => (pos < d.length ? d[pos++] : -1);
  const readNumber = () => { let n = 0, b: number; do { b = byte(); if (b < 0) throw new Error("bcmap"); n = n * 128 + (b & 0x7f); } while (b & 0x80); return n; };
  const readSigned = () => { const n = readNumber(); return n & 1 ? -Math.floor(n / 2) - 1 : Math.floor(n / 2); };
  const readHex = (a: number[], size: number) => { for (let i = 0; i <= size; i++) a[i] = d[pos++]; };
  const readHexNumber = (a: number[], size: number) => {
    const st: number[] = [];
    let b: number;
    do { b = byte(); if (b < 0) throw new Error("bcmap"); st.push(b & 0x7f); } while (b & 0x80);
    let i = size, buffer = 0, bits = 0;
    while (i >= 0) {
      while (bits < 8 && st.length) { buffer |= st.pop()! << bits; bits += 7; }
      a[i] = buffer & 255; i--; buffer >>>= 8; bits -= 8;
    }
  };
  const readHexSigned = (a: number[], size: number) => {
    readHexNumber(a, size);
    const sign = a[size] & 1 ? 255 : 0;
    let c = 0;
    for (let i = 0; i <= size; i++) { c = ((c & 1) << 8) | a[i]; a[i] = (c >> 1) ^ sign; }
  };
  const readString = () => { const n = readNumber(); let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(readNumber()); return s; };
  const addHex = (a: number[], b: number[], size: number) => { let c = 0; for (let i = size; i >= 0; i--) { c += a[i] + b[i]; a[i] = c & 255; c >>= 8; } };
  const incHex = (a: number[], size: number) => { let c = 1; for (let i = size; i >= 0 && c > 0; i--) { c += a[i]; a[i] = c & 255; c >>= 8; } };
  const toInt = (a: number[], size: number) => { let n = 0; for (let i = 0; i <= size; i++) n = n * 256 + a[i]; return n; };
  const toStr = (a: number[], size: number) => { let s = ""; for (let i = 0; i + 1 <= size; i += 2) s += String.fromCharCode((a[i] << 8) | a[i + 1]); return s; };
  const header = byte();
  out.vertical = !!(header & 1);
  let use: string | null = null;
  const start: number[] = [], end: number[] = [], ch: number[] = [], code: number[] = [], tmp: number[] = [];
  let b: number;
  while ((b = byte()) >= 0) {
    const type = b >> 5;
    if (type === 7) { const k = b & 0x1f; if (k === 0) readString(); else if (k === 1) use = readString(); continue; }
    const seq = !!(b & 0x10);
    const size = b & 15;
    const count = readNumber();
    switch (type) {
      case 0: {
        readHex(start, size); readHexNumber(end, size); addHex(end, start, size);
        out.codespace.push({ bytes: size + 1, lo: toInt(start, size), hi: toInt(end, size) });
        for (let i = 1; i < count; i++) {
          incHex(end, size); readHexNumber(start, size); addHex(start, end, size); readHexNumber(end, size); addHex(end, start, size);
          out.codespace.push({ bytes: size + 1, lo: toInt(start, size), hi: toInt(end, size) });
        }
        break;
      }
      case 1: {
        readHex(start, size); readHexNumber(end, size); addHex(end, start, size); readNumber();
        for (let i = 1; i < count; i++) { incHex(end, size); readHexNumber(start, size); addHex(start, end, size); readHexNumber(end, size); addHex(end, start, size); readNumber(); }
        break;
      }
      case 2: {
        readHex(ch, size);
        let cid = readNumber();
        out.toCid.set(toInt(ch, size), cid);
        for (let i = 1; i < count; i++) {
          incHex(ch, size);
          if (!seq) { readHexNumber(tmp, size); addHex(ch, tmp, size); }
          cid = readSigned() + cid + 1;
          out.toCid.set(toInt(ch, size), cid);
        }
        break;
      }
      case 3: {
        readHex(start, size); readHexNumber(end, size); addHex(end, start, size);
        let cid = readNumber();
        out.cidRanges.push([toInt(start, size), toInt(end, size), cid]);
        for (let i = 1; i < count; i++) {
          incHex(end, size);
          if (!seq) { readHexNumber(start, size); addHex(start, end, size); } else for (let k = 0; k <= size; k++) start[k] = end[k];
          readHexNumber(end, size); addHex(end, start, size);
          cid = readNumber();
          out.cidRanges.push([toInt(start, size), toInt(end, size), cid]);
        }
        break;
      }
      case 4: {
        readHex(ch, 1); readHex(code, size);
        out.toUni.set(toInt(ch, 1), toStr(code, size));
        for (let i = 1; i < count; i++) {
          incHex(ch, 1);
          if (!seq) { readHexNumber(tmp, 1); addHex(ch, tmp, 1); }
          incHex(code, size); readHexSigned(tmp, size); addHex(code, tmp, size);
          out.toUni.set(toInt(ch, 1), toStr(code, size));
        }
        break;
      }
      case 5: {
        const bfRange = () => {
          const lo = toInt(start, 1), hi = toInt(end, 1);
          const dst = code.slice(0, size + 1);
          for (let c = lo; c <= hi; c++) { out.toUni.set(c, toStr(dst, size)); incHex(dst, size); }
        };
        readHex(start, 1); readHexNumber(end, 1); addHex(end, start, 1); readHex(code, size);
        bfRange();
        for (let i = 1; i < count; i++) {
          incHex(end, 1);
          if (!seq) { readHexNumber(start, 1); addHex(start, end, 1); } else { start[0] = end[0]; start[1] = end[1]; }
          readHexNumber(end, 1); addHex(end, start, 1); readHex(code, size);
          bfRange();
        }
        break;
      }
      default: throw new Error("bcmap record");
    }
  }
  return use;
}

// CID -> Unicode for a character collection (Adobe-Japan1, -GB1, -CNS1, -Korea1).
export async function collectionUnicode(ordering: string): Promise<Map<number, string> | null> {
  const m = await predefinedCMap(`Adobe-${ordering}-UCS2`);
  return m ? m.toUni : null;
}

// Every code a CMap maps to `cid` (the first found), worked out once per CMap.
const inverses = new WeakMap<CMap, Map<number, number>>();
export function codeOfCid(cm: CMap, cid: number): number {
  let inv = inverses.get(cm);
  if (!inv) {
    inv = new Map();
    for (const [lo, hi, c] of cm.cidRanges) for (let code = lo; code <= hi && code - lo < 0x10000; code++) if (!inv.has(c + code - lo)) inv.set(c + code - lo, code);
    for (const [code, c] of cm.toCid) if (!inv.has(c)) inv.set(c, code);
    inverses.set(cm, inv);
  }
  return inv.get(cid) ?? -1;
}

// How many bytes a code takes in a CMap's codespace.
export function codeLength(cm: CMap, code: number): number {
  for (const r of cm.codespace) if (code >= r.lo && code <= r.hi && (r.bytes >= 2 || code < 256)) {
    // the shortest range that holds it as a code of that many bytes
    const fits = cm.codespace.filter((q) => code >= q.lo && code <= q.hi).map((q) => q.bytes);
    return Math.min(...fits);
  }
  return code > 0xffffff ? 4 : code > 0xffff ? 3 : code > 0xff ? 2 : 1;
}
