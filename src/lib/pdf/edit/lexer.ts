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

  // Containers are assembled iteratively so their nesting never consumes the
  // browser's call stack. Each token still advances the original byte cursor.
  next(): Tok | { op: string } | null | "]" | ">>" {
    type Frame = { token: Extract<Tok, { t: "arr" | "dict" }>; key?: string };
    const stack: Frame[] = [];
    const append = (token: Tok) => {
      const frame = stack[stack.length - 1];
      if (frame.token.t === "arr") frame.token.v.push(token);
      else if (frame.key !== undefined) {
        frame.token.v.set(frame.key, token);
        frame.key = undefined;
      } else if (token.t === "name") frame.key = token.v;
    };
    for (;;) {
      const token = this.atom();
      if (token === "[" || token === "<<") {
        stack.push({ token: token === "[" ? { t: "arr", v: [] } : { t: "dict", v: new Map() } });
        continue;
      }
      if (!stack.length) return token;
      if (token === null) {
        while (stack.length > 1) append(stack.pop()!.token);
        return stack[0].token;
      }
      if (token === "]" || token === ">>") {
        const frame = stack[stack.length - 1];
        if ((token === "]") !== (frame.token.t === "arr")) continue;
        stack.pop();
        if (!stack.length) return frame.token;
        append(frame.token);
      } else if ("t" in token) append(token);
      else stack[stack.length - 1].key = undefined;
    }
  }

  private atom(): Tok | { op: string } | null | "[" | "]" | "<<" | ">>" {
    const bytes = this.b;
    while (this.pos < bytes.length) {
      this.skip();
      const at = this.pos;
      const byte = bytes[at];
      if (byte === undefined) return null;
      if (byte === 40) return this.literal();
      if (byte === 47) {
        this.pos++;
        let name = "";
        while (this.pos < bytes.length && isReg(bytes[this.pos])) {
          const c = bytes[this.pos++];
          if (c === 35 && this.pos + 1 < bytes.length) {
            const pair = String.fromCharCode(bytes[this.pos], bytes[this.pos + 1]);
            if (/^[0-9a-f]{2}$/i.test(pair)) {
              name += String.fromCharCode(parseInt(pair, 16));
              this.pos += 2;
              continue;
            }
          }
          name += String.fromCharCode(c);
        }
        return { t: "name", v: name };
      }
      if (byte === 60) {
        if (bytes[at + 1] !== 60) return this.hex();
        this.pos += 2;
        return "<<";
      }
      if (byte === 62) {
        this.pos += bytes[at + 1] === 62 ? 2 : 1;
        return ">>";
      }
      if (byte === 91 || byte === 93) {
        this.pos++;
        return byte === 91 ? "[" : "]";
      }
      while (this.pos < bytes.length && isReg(bytes[this.pos])) this.pos++;
      if (this.pos === at) {
        this.pos++;
        continue;
      }
      let word = "";
      for (let i = at; i < this.pos; i++) word += String.fromCharCode(bytes[i]);
      if (/^[+\-.\d]/.test(word) && /^[+\-.\dEe]*$/.test(word)) {
        return { t: "num", v: parseFloat(word.replace(/^[+-]+(?=[+-])/, "")) || 0, raw: word };
      }
      if (word === "true" || word === "false") return { t: "bool", v: word === "true" };
      if (word === "null") return { t: "null" };
      return { op: word };
    }
    return null;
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
function readInlineImage(lx: Lexer, start: number): Op {
  const bytes = lx.b;
  const dict = new Map<string, Tok>();
  for (;;) {
    const key = lx.next();
    if (key === null || (typeof key === "object" && "op" in key && key.op === "ID")) break;
    if (typeof key !== "object" || !("t" in key) || key.t !== "name") continue;
    const value = lx.next();
    if (value && typeof value === "object" && "op" in value && value.op === "ID") break;
    if (value && typeof value === "object" && "t" in value) dict.set(key.v, value);
  }
  const delimiter = lx.pos;
  const first = Math.min(bytes.length, delimiter + (bytes[delimiter] === 13 && bytes[delimiter + 1] === 10 ? 2 : 1));
  const isEnd = (at: number) =>
    bytes[at] === 69 && bytes[at + 1] === 73 && (at === first || WS[bytes[at - 1]]) &&
      (at + 2 >= bytes.length || WS[bytes[at + 2]] || DELIM[bytes[at + 2]]);

  const field = (short: string, long: string) => dict.get(short) ?? dict.get(long);
  const number = (token?: Tok) => token?.t === "num" ? token.v : NaN;
  const mask = field("IM", "ImageMask");
  const isMask = mask?.t === "bool" && mask.v;
  const color = field("CS", "ColorSpace");
  const colors = color?.t === "name" ? color.v : "";
  const channels = isMask || ["G", "DeviceGray", "I", "Indexed"].includes(colors) ? 1
    : colors === "RGB" || colors === "DeviceRGB" ? 3
      : colors === "CMYK" || colors === "DeviceCMYK" ? 4 : 0;
  const w = number(field("W", "Width")), h = number(field("H", "Height"));
  const bits = isMask ? 1 : number(field("BPC", "BitsPerComponent"));
  const size = Math.ceil(w * channels * bits / 8) * h;
  let last = first, end = first;
  if (!field("F", "Filter") && channels && [1, 2, 4, 8, 16].includes(bits) &&
      Number.isSafeInteger(w) && Number.isSafeInteger(h) && w > 0 && h > 0 &&
      Number.isSafeInteger(size) && first + size < bytes.length) {
    last = first + size;
    end = last;
    while (end < bytes.length && WS[bytes[end]]) end++;
    if (end > last && isEnd(end)) {
      lx.pos = end + 2;
      return { op: "BI", args: [{ t: "dict", v: dict }], start, end: lx.pos, data: [first, last] };
    }
  }
  // Filtered or damaged streams may have no calculable byte length.
  end = first;
  while (end + 1 < bytes.length && !isEnd(end)) end++;
  const found = isEnd(end);
  last = found ? Math.max(first, end - 1) : bytes.length;
  lx.pos = found ? end + 2 : bytes.length;
  return { op: "BI", args: [{ t: "dict", v: dict }], start, end: lx.pos, data: [first, last] };
}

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
      if (tok.op === "BI") ops.push(readInlineImage(lx, start));
      else ops.push({ op: tok.op, args, start, end: lx.pos });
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
