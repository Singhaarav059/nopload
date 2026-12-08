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
