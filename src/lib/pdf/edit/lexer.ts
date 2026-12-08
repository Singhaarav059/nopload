// Content streams as a list of operators, each with the exact byte span it came from, so an edit
// can rewrite one operator and leave every other byte of the stream as it was.

export type Tok =
  | { t: "num"; v: number; raw: string }
  | { t: "name"; v: string }
  | { t: "str"; v: Uint8Array; hex: boolean }
  | { t: "arr"; v: Tok[] }
  | { t: "dict"; v: Map<string, Tok> }
  | { t: "bool"; v: boolean }
  | { t: "null" };

// `start`: the first byte of the first operand (or of the operator); `end`: just past the operator.
// An inline image (BI … ID … EI) is one op "BI" whose args hold its dictionary; `data` spans its bytes.
export type Op = { op: string; args: Tok[]; start: number; end: number; data?: [number, number] };

const WS = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = 1;
const DELIM = new Uint8Array(256);
for (const c of "()<>[]{}/%") DELIM[c.charCodeAt(0)] = 1;
const isReg = (c: number) => !WS[c] && !DELIM[c];

export class Lexer {
  pos = 0;
  constructor(readonly b: Uint8Array) {}

  skip() {
    const b = this.b;
    for (;;) {
      while (this.pos < b.length && WS[b[this.pos]]) this.pos++;
      if (b[this.pos] === 0x25) { // % comment
        while (this.pos < b.length && b[this.pos] !== 10 && b[this.pos] !== 13) this.pos++;
        continue;
      }
      return;
    }
  }

  // The next token, or an operator name (returned as { op }) , or null at the end.
  next(): Tok | { op: string } | null | "]" | ">>" {
    this.skip();
    const b = this.b;
    if (this.pos >= b.length) return null;
    const c = b[this.pos];
    if (c === 0x28) return this.literal();
    if (c === 0x2f) { // name
      let s = "";
      this.pos++;
      while (this.pos < b.length && isReg(b[this.pos])) {
        if (b[this.pos] === 0x23 && this.pos + 2 < b.length) {
          const h = parseInt(String.fromCharCode(b[this.pos + 1], b[this.pos + 2]), 16);
          if (!Number.isNaN(h)) { s += String.fromCharCode(h); this.pos += 3; continue; }
        }
        s += String.fromCharCode(b[this.pos++]);
      }
      return { t: "name", v: s };
    }
    if (c === 0x3c) {
      if (b[this.pos + 1] === 0x3c) {
        this.pos += 2;
        const v = new Map<string, Tok>();
        for (;;) {
          const k = this.next();
          if (k === ">>" || k === null) break;
          if (typeof k === "object" && "t" in k && k.t === "name") {
            const val = this.next();
            if (val && typeof val === "object" && "t" in val) v.set(k.v, val);
          }
        }
        return { t: "dict", v };
      }
      return this.hex();
    }
    if (c === 0x3e) {
      this.pos += b[this.pos + 1] === 0x3e ? 2 : 1;
      return ">>";
    }
    if (c === 0x5b) {
      this.pos++;
      const v: Tok[] = [];
      for (;;) {
        const k = this.next();
        if (k === "]" || k === null) break;
        if (typeof k === "object" && "t" in k) v.push(k);
      }
      return { t: "arr", v };
    }
    if (c === 0x5d) { this.pos++; return "]"; }
    if (c === 0x7b || c === 0x7d) { this.pos++; return this.next(); } // PostScript braces (Type 4 functions): ignored
    // a number or an operator
    const s0 = this.pos;
    while (this.pos < b.length && isReg(b[this.pos])) this.pos++;
    if (this.pos === s0) { this.pos++; return this.next(); }
    let w = "";
    for (let i = s0; i < this.pos; i++) w += String.fromCharCode(b[i]);
    // Numbers, including the junk some writers make ("--1", "1.-2", ".")
    if (/^[+\-.\d]/.test(w) && /^[+\-.\dEe]*$/.test(w)) return { t: "num", v: parseFloat(w.replace(/^[+-]+(?=[+-])/, "")) || 0, raw: w };
    if (w === "true" || w === "false") return { t: "bool", v: w === "true" };
    if (w === "null") return { t: "null" };
    return { op: w };
  }

  literal(): Tok {
    const b = this.b;
    this.pos++;
    const out: number[] = [];
    let depth = 1;
    while (this.pos < b.length) {
      const c = b[this.pos++];
      if (c === 0x5c) {
        const n = b[this.pos++];
        if (n === 0x6e) out.push(10);
        else if (n === 0x72) out.push(13);
        else if (n === 0x74) out.push(9);
        else if (n === 0x62) out.push(8);
        else if (n === 0x66) out.push(12);
        else if (n === 0x0d) { if (b[this.pos] === 0x0a) this.pos++; }
        else if (n === 0x0a) { /* line continuation */ }
        else if (n >= 0x30 && n <= 0x37) {
          let v = n - 0x30;
          for (let k = 0; k < 2 && b[this.pos] >= 0x30 && b[this.pos] <= 0x37; k++) v = v * 8 + (b[this.pos++] - 0x30);
          out.push(v & 0xff);
        } else if (n !== undefined) out.push(n);
        continue;
      }
      if (c === 0x28) depth++;
      else if (c === 0x29 && --depth === 0) break;
      out.push(c);
    }
    return { t: "str", v: Uint8Array.from(out), hex: false };
  }

  hex(): Tok {
    const b = this.b;
    this.pos++;
    const out: number[] = [];
    let hi = -1;
    while (this.pos < b.length && b[this.pos] !== 0x3e) {
      const c = b[this.pos++];
      const d = c >= 0x30 && c <= 0x39 ? c - 0x30 : c >= 0x41 && c <= 0x46 ? c - 55 : c >= 0x61 && c <= 0x66 ? c - 87 : -1;
      if (d < 0) continue;
      if (hi < 0) hi = d;
      else { out.push(hi * 16 + d); hi = -1; }
    }
    if (hi >= 0) out.push(hi * 16);
    this.pos++;
    return { t: "str", v: Uint8Array.from(out), hex: true };
  }
}

// Every operator of a content stream, in order.
export function parseOps(b: Uint8Array): Op[] {
  const lx = new Lexer(b);
  const ops: Op[] = [];
  let args: Tok[] = [];
  let start = -1;
  for (;;) {
    lx.skip();
    const at = lx.pos;
    const tok = lx.next();
    if (tok === null) break;
    if (tok === "]" || tok === ">>") continue;
    if (start < 0) start = at;
    if ("op" in tok) {
      if (tok.op === "BI") {
        // dictionary pairs up to ID, then binary data up to EI
        const dict = new Map<string, Tok>();
        for (;;) {
          const k = lx.next();
          if (k === null) break;
          if (typeof k === "object" && "op" in k && k.op === "ID") break;
          if (typeof k === "object" && "t" in k && k.t === "name") {
            const v = lx.next();
            if (v && typeof v === "object" && "t" in v) dict.set(k.v, v);
          }
        }
        const d0 = lx.pos + 1; // one white-space byte after ID
        let e = d0;
        // EI preceded by white space and followed by white space or the end
        for (; e < b.length - 1; e++) {
          if (b[e] === 0x45 && b[e + 1] === 0x49 && (e === d0 || WS[b[e - 1]]) && (e + 2 >= b.length || WS[b[e + 2]] || DELIM[b[e + 2]])) break;
        }
        lx.pos = Math.min(b.length, e + 2);
        ops.push({ op: "BI", args: [{ t: "dict", v: dict }], start, end: lx.pos, data: [d0, Math.max(d0, e - 1)] });
      } else ops.push({ op: tok.op, args, start, end: lx.pos });
      args = [];
      start = -1;
    } else args.push(tok);
  }
  return ops;
}

// Writing operands back.
export function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const r = Math.round(n * 10000) / 10000;
  if (Number.isInteger(r)) return String(r);
  let s = r.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
  if (s.startsWith("0.")) s = s.slice(1);
  else if (s.startsWith("-0.")) s = "-" + s.slice(2);
  return s === "-0" ? "0" : s;
}

export function fmtStr(bytes: Uint8Array | number[]): string {
  let s = "<";
  for (const x of bytes) s += (x < 16 ? "0" : "") + x.toString(16);
  return s + ">";
}

export function fmtName(n: string): string {
  let s = "/";
  for (const ch of n) {
    const c = ch.charCodeAt(0);
    s += c < 33 || c > 126 || "()<>[]{}/%#".includes(ch) ? "#" + c.toString(16).padStart(2, "0") : ch;
  }
  return s;
}

export function fmtTok(t: Tok): string {
  switch (t.t) {
    case "num": return t.raw ?? fmtNum(t.v);
    case "name": return fmtName(t.v);
    case "str": return fmtStr(t.v);
    case "arr": return "[" + t.v.map(fmtTok).join(" ") + "]";
    case "dict": return "<<" + [...t.v].map(([k, v]) => fmtName(k) + " " + fmtTok(v)).join(" ") + ">>";
    case "bool": return String(t.v);
    case "null": return "null";
  }
}

export const latin1 = (s: string) => {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
};
