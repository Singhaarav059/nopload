// The Spreadsheet Editor's model and formula engine: cells hold what was typed; values
// are worked out on demand with Excel's rules (operators, precedence, ranges, other
// sheets, 100+ functions, errors like #DIV/0!), and formulas move with copy, fill,
// sort and inserted or deleted rows and columns the way Excel moves them.

export type Fmt = "general" | "number" | "thousands" | "int" | "currency" | "percent" | "date" | "time" | "text";
export type Style = { b?: 1; i?: 1; u?: 1; s?: 1; color?: string; fill?: string; align?: "left" | "center" | "right"; fmt?: Fmt; dp?: number; cur?: string; size?: number; font?: string; wrap?: 1; border?: 1 };
export type Cell = { v: string; s?: Style };
// A chart on a sheet: its kind, the cells it draws (labels in the first column, a series per
// column after) and where it sits, in px from the top-left of the cells.
export type SheetChart = { id: string; kind: string; range: string; x: number; y: number; w: number; h: number };
export type Sheet = { name: string; cells: Record<string, Cell>; widths: Record<number, number>; heights: Record<number, number>; freeze?: 1; merges?: string[]; charts?: SheetChart[] };
export type Book = { sheets: Sheet[] };

export class FErr { code: string; constructor(code: string) { this.code = code; } toString() { return this.code; } }
export type Val = number | string | boolean | null | FErr;
type Grid = Val[][];
type Arg = Val | Grid;

const E = { div: new FErr("#DIV/0!"), value: new FErr("#VALUE!"), ref: new FErr("#REF!"), name: new FErr("#NAME?"), na: new FErr("#N/A"), num: new FErr("#NUM!"), circ: new FErr("#CIRC!") };
export const isErr = (v: unknown): v is FErr => v instanceof FErr;

// ---------- addresses ----------
export const colName = (c: number) => { let s = ""; for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
export const colIndex = (s: string) => [...s.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
export const addr = (c: number, r: number) => `${colName(c)}${r + 1}`;
export const parseAddr = (a: string): { c: number; r: number } | null => { const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(a.trim()); return m ? { c: colIndex(m[1]), r: +m[2] - 1 } : null; };
export const MAX_C = 16384, MAX_R = 1048576;

// ---------- what a typed entry means ----------
export const EPOCH = Date.UTC(1899, 11, 30);
export const toSerial = (y: number, m: number, d: number) => (Date.UTC(y, m - 1, d) - EPOCH) / 864e5;
export const fromSerial = (n: number) => new Date(EPOCH + Math.round(n * 864e5));

// A literal: number (with 1,200 / 12% / $5 / 2026-12-05 understood), TRUE/FALSE, or text.
export function literal(v: string): { val: Val; fmt?: Fmt; cur?: string } {
  const t = v.trim();
  if (v === "") return { val: null };
  if (v.startsWith("'")) return { val: v.slice(1) };
  if (/^(true|false)$/i.test(t)) return { val: /^t/i.test(t) };
  let m = /^([-+]?)([$€£₹¥]?)\s*(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?\s*(%?)$/.exec(t);
  if (m && (m[3] || m[5])) {
    let n = Number(`${m[3] ?? "0"}${m[5] ?? ""}`.replace(/,/g, ""));
    if (m[1] === "-") n = -n;
    if (m[6]) return { val: n / 100, fmt: "percent" };
    if (m[2]) return { val: n, fmt: "currency", cur: m[2] };
    return { val: n, fmt: m[4] ? "thousands" : undefined };
  }
  if (/^[-+]?\d*\.?\d+e[-+]?\d+$/i.test(t)) return { val: Number(t) };
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) return { val: toSerial(+m[1], +m[2], +m[3]), fmt: "date" };
  m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(t);
  if (m && +m[1] < 24 && +m[2] < 60) return { val: (+m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0)) / 86400, fmt: "time" };
  return { val: v };
}

// ---------- formulas: tokens → tree ----------
type Node =
  | { t: "n"; v: number } | { t: "s"; v: string } | { t: "b"; v: boolean } | { t: "e"; v: FErr }
  | { t: "ref"; sh?: string; c: number; r: number }
  | { t: "rng"; sh?: string; c1: number; r1: number; c2: number; r2: number }
  | { t: "fn"; name: string; args: Node[] }
  | { t: "op"; op: string; a: Node; b: Node } | { t: "neg"; a: Node } | { t: "pct"; a: Node };

type Tok = { k: "num" | "str" | "ref" | "name" | "op" | "(" | ")" | "," | "err"; v: string; sh?: string };
const REF = String.raw`\$?[A-Za-z]{1,3}\$?\d{1,7}`;
const COLR = String.raw`\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}`;
const ROWR = String.raw`\$?\d{1,7}:\$?\d{1,7}`;

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const sheetRe = /^(?:'((?:[^']|'')+)'|([A-Za-z_][\w.]*))!/;
  while (i < src.length) {
    const rest = src.slice(i), ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '"') { let j = i + 1, s = ""; for (; j < src.length; j++) { if (src[j] === '"') { if (src[j + 1] === '"') { s += '"'; j++; } else break; } else s += src[j]; } out.push({ k: "str", v: s }); i = j + 1; continue; }
    let m = /^#(DIV\/0!|VALUE!|REF!|NAME\?|N\/A|NUM!|NULL!|CIRC!)/i.exec(rest);
    if (m) { out.push({ k: "err", v: m[0].toUpperCase() }); i += m[0].length; continue; }
    let sh: string | undefined;
    const sm = sheetRe.exec(rest);
    let body = rest;
    if (sm && new RegExp(`^(${REF}|${COLR}|${ROWR})`).test(rest.slice(sm[0].length))) { sh = (sm[1] ?? sm[2]).replace(/''/g, "'"); body = rest.slice(sm[0].length); }
    m = new RegExp(`^(${REF}(?::${REF})?|${COLR}|${ROWR})(?![\\w(])`).exec(body);
    if (m && !(/^\d/.test(m[0]) && !m[0].includes(":"))) { out.push({ k: "ref", v: m[0], sh }); i += (sm && sh !== undefined ? sm[0].length : 0) + m[0].length; continue; }
    m = /^(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i.exec(rest);
    if (m) { out.push({ k: "num", v: m[0] }); i += m[0].length; continue; }
    m = /^[A-Za-z_][\w.]*/.exec(rest);
    if (m) { out.push({ k: "name", v: m[0].toUpperCase() }); i += m[0].length; continue; }
    m = /^(<>|<=|>=|[-+*/^&=<>%])/.exec(rest);
    if (m) { out.push({ k: "op", v: m[0] }); i += m[0].length; continue; }
    if (ch === "(" || ch === ")") { out.push({ k: ch, v: ch }); i++; continue; }
    if (ch === "," || ch === ";") { out.push({ k: ",", v: "," }); i++; continue; }
    throw E.name;
  }
  return out;
}

const PREC: Record<string, number> = { "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 5 };

export function parse(src: string): Node {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p], next = () => toks[p++];
  const expr = (min: number): Node => {
    let a = unary();
    for (;;) {
      const t = peek();
      if (t?.k === "op" && t.v === "%") { p++; a = { t: "pct", a }; continue; }
      if (t?.k !== "op" || !(t.v in PREC) || PREC[t.v] < min) return a;
      p++;
      const b = expr(t.v === "^" ? PREC[t.v] + 1 : PREC[t.v] + 1);
      a = { t: "op", op: t.v, a, b };
    }
  };
  const unary = (): Node => {
    const t = peek();
    if (t?.k === "op" && (t.v === "-" || t.v === "+")) { p++; const a = unary(); return t.v === "-" ? { t: "neg", a } : a; }
    return atom();
  };
  const atom = (): Node => {
    const t = next();
    if (!t) throw E.value;
    if (t.k === "num") return { t: "n", v: Number(t.v) };
    if (t.k === "str") return { t: "s", v: t.v };
    if (t.k === "err") return { t: "e", v: new FErr(t.v) };
    if (t.k === "(") { const e = expr(1); if (next()?.k !== ")") throw E.value; return e; }
    if (t.k === "ref") {
      const [a, b] = t.v.split(":");
      if (!b) { const x = parseAddr(a)!; return { t: "ref", sh: t.sh, ...x }; }
      const pa = parseAddr(a), pb = parseAddr(b);
      if (pa && pb) return { t: "rng", sh: t.sh, c1: Math.min(pa.c, pb.c), r1: Math.min(pa.r, pb.r), c2: Math.max(pa.c, pb.c), r2: Math.max(pa.r, pb.r) };
      if (/\d/.test(a)) { const r1 = +a.replace("$", "") - 1, r2 = +b.replace("$", "") - 1; return { t: "rng", sh: t.sh, c1: 0, r1: Math.min(r1, r2), c2: MAX_C - 1, r2: Math.max(r1, r2) }; }
      const c1 = colIndex(a.replace("$", "")), c2 = colIndex(b.replace("$", ""));
      return { t: "rng", sh: t.sh, c1: Math.min(c1, c2), r1: 0, c2: Math.max(c1, c2), r2: MAX_R - 1 };
    }
    if (t.k === "name") {
      if (peek()?.k === "(") {
        p++;
        const args: Node[] = [];
        if (peek()?.k !== ")") for (;;) {
          if (peek()?.k === "," || peek()?.k === ")") args.push({ t: "s", v: "" });
          else args.push(expr(1));
          const n = next();
          if (n?.k === ")") break;
          if (n?.k !== ",") throw E.value;
        } else p++;
        return { t: "fn", name: t.v.replace(/^_XLFN\./, ""), args };
      }
      if (t.v === "TRUE" || t.v === "FALSE") return { t: "b", v: t.v === "TRUE" };
      return { t: "e", v: E.name };
    }
    throw E.value;
  };
  const e = expr(1);
  if (p < toks.length) throw E.value;
  return e;
}

// ---------- coercion ----------
const num = (v: Val): number | FErr => {
  if (isErr(v)) return v;
  if (v === null || v === "") return 0;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  const l = literal(v).val;
  return typeof l === "number" ? l : E.value;
};
const str = (v: Val): string | FErr => isErr(v) ? v : v === null ? "" : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : typeof v === "number" ? fmtGeneral(v) : v;
const bool = (v: Val): boolean | FErr => { if (isErr(v)) return v; if (typeof v === "string") { if (/^true$/i.test(v)) return true; if (/^false$/i.test(v)) return false; return E.value; } return !!v; };
export function fmtGeneral(n: number): string {
  if (!isFinite(n)) return "#NUM!";
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  const a = Math.abs(n);
  if (a !== 0 && (a < 1e-9 || a >= 1e15)) return n.toExponential(5).replace(/\.?0+e/, "e");
  return String(parseFloat(n.toPrecision(11)));
}

// ---------- the engine ----------
export class Engine {
  book: Book;
  memo = new Map<string, Val>();
  busy = new Set<string>();
  trees = new Map<string, Node | FErr>();
  depth = 0;
  warming = false;
  constructor(book: Book) { this.book = book; }
  reset() { this.memo.clear(); }
  sheetIndex(name?: string, from = 0) { if (name === undefined) return from; const i = this.book.sheets.findIndex((s) => s.name.toLowerCase() === name.toLowerCase()); return i; }
  tree(src: string): Node | FErr {
    let t = this.trees.get(src);
    if (!t) { try { t = parse(src); } catch (e) { if (e instanceof RangeError) throw e; t = isErr(e) ? e : E.value; } this.trees.set(src, t); }
    return t;
  }
  // Walk the parsed formulas, including references on other sheets. Use
  // explicit enter/exit frames to avoid recursive calls on long chains.
  dependencies(si: number, c: number, r: number, limit = 12000) {
    type Step = { si: number; c: number; r: number; depth: number; exit?: boolean };
    const stack: Step[] = [{ si, c, r, depth: 0 }];
    const active = new Set<string>(), done = new Set<string>();
    const rows: (Step & { address: string; formula: string; cycle: boolean })[] = [];
    let clipped = false;
    while (stack.length && rows.length < limit) {
      const step = stack.pop()!, sheet = this.book.sheets[step.si];
      if (!sheet) continue;
      const address = addr(step.c, step.r), key = step.si + "!" + address;
      if (step.exit) { active.delete(key); done.add(key); continue; }
      if (done.has(key)) continue;
      const cell = sheet.cells[address], formula = cell?.v ?? "";
      const cycle = active.has(key);
      rows.push({ ...step, address, formula, cycle });
      if (cycle) continue;
      active.add(key); stack.push({ ...step, exit: true });
      if (!formula.startsWith("=") || cell?.s?.fmt === "text") continue;
      const tree = this.tree(formula.slice(1));
      if (isErr(tree)) continue;
      const nodes = [tree];
      while (nodes.length) {
        const n = nodes.pop()!;
        if (n.t === "ref" || n.t === "rng") {
          const target = this.sheetIndex(n.sh, step.si);
          if (target < 0) continue;
          const [x,y,x2,y2] = n.t === "ref" ? [n.c,n.r,n.c,n.r] : [n.c1,n.r1,n.c2,n.r2];
          const push = (c:number,r:number) => stack.push({si:target,c,r,depth:step.depth+1});
          if (stack.length > limit*2 || (x2-x+1)*(y2-y+1)>limit) {clipped=true;continue}
          for (let row=y2;row>=y;row--) for(let col=x2;col>=x;col--) push(col,row);
        } else if (n.t === "fn") nodes.push(...n.args);
        else if (n.t === "op") nodes.push(n.a,n.b);
        else if (n.t === "neg" || n.t === "pct") nodes.push(n.a);
      }
    }
    return { rows, clipped: clipped || !!stack.length };
  }
  // The value of one cell.
  value(si: number, c: number, r: number): Val {
    const sh = this.book.sheets[si];
    if (!sh) return E.ref;
    const key = `${si}!${c},${r}`;
    if (this.memo.has(key)) return this.memo.get(key)!;
    const cell = sh.cells[addr(c, r)];
    if (!cell || cell.v === "") return null;
    if (!cell.v.startsWith("=") || cell.v.length < 2 || cell.s?.fmt === "text") { const v = cell.s?.fmt === "text" ? cell.v : literal(cell.v).val; this.memo.set(key, v); return v; }
    if (this.busy.has(key)) return E.circ;
    // Switch to the dependency pass below long before reaching a particular
    // browser's native stack limit.
    if (this.depth >= 192) throw new RangeError("deep cell references");
    this.busy.add(key);
    this.depth++;
    let v: Val = null;
    let deep = false;
    try { const t = this.tree(cell.v.slice(1)); v = isErr(t) ? t : this.scalar(this.ev(t, si, { c, r }), { c, r }); }
    catch (e) { if (e instanceof RangeError) deep = true; else v = isErr(e) ? e : E.value; }
    finally { this.depth--; this.busy.delete(key); }
    // A chain longer than the stack (a running total 2,000 rows down) isn't an error in the
    // sheet: unwind, then compute prerequisites before dependents regardless
    // of physical row order or which sheet holds the source values.
    if (deep) {
      if (this.depth > 0) throw new RangeError("deep");
      if (this.warming) return E.value;
      this.warm();
      return this.memo.has(key) ? this.memo.get(key)! : E.value;
    }
    if (typeof v === "number" && !isFinite(v)) v = E.num;
    this.memo.set(key, v);
    return v;
  }
  // Order explicit cell references across the workbook. A path in the
  // syntax tree is not necessarily read at runtime (e.g. an unused IF arm),
  // so only the evaluator itself can report circular references. Ranges
  // remain lazy rather than growing the dependency graph cell by cell.
  private warm() {
    type Job = { key: string; si: number; c: number; r: number; src: string; needs: number; users: Job[] };
    const jobs = new Map<string, Job>();
    for (const [si, sheet] of this.book.sheets.entries()) {
      for (const [address, cell] of Object.entries(sheet.cells)) {
        if (!cell.v.startsWith("=") || cell.v.length < 2 || cell.s?.fmt === "text") continue;
        const p = parseAddr(address);
        if (!p) continue;
        const key = `${si}!${p.c},${p.r}`;
        if (!this.memo.has(key)) jobs.set(key, { ...p, key, si, src: cell.v.slice(1), needs: 0, users: [] });
      }
    }
    for (const job of jobs.values()) {
      let tree: Node | FErr;
      try { tree = this.tree(job.src); }
      catch { continue; } // The evaluator reports an expression it cannot parse.
      if (isErr(tree)) continue;
      const nodes = [tree], dependencies = new Set<Job>();
      while (nodes.length) {
        const n = nodes.pop()!;
        if (n.t === "ref") {
          const s = this.sheetIndex(n.sh, job.si);
          const dependency = jobs.get(`${s}!${n.c},${n.r}`);
          if (dependency) dependencies.add(dependency);
        } else if (n.t === "op") nodes.push(n.a, n.b);
        else if (n.t === "neg" || n.t === "pct") nodes.push(n.a);
        else if (n.t === "fn") for (const arg of n.args) nodes.push(arg);
      }
      job.needs = dependencies.size;
      for (const dependency of dependencies) dependency.users.push(job);
    }
    this.warming = true;
    try {
      const ready = [...jobs.values()].filter((job) => job.needs === 0);
      for (let i = 0; i < ready.length; i++) {
        const job = ready[i];
        this.value(job.si, job.c, job.r);
        for (const user of job.users) if (--user.needs === 0) ready.push(user);
      }
      // Let the usual lazy and circular semantics resolve the remainder,
      // and retry ranges whose cell values became available in the first pass.
      for (const job of jobs.values()) if (!this.memo.has(job.key)) this.value(job.si, job.c, job.r);
      for (const job of ready) if (!this.memo.has(job.key)) this.value(job.si, job.c, job.r);
    } finally { this.warming = false; }
  }
  grid(si: number, c1: number, r1: number, c2: number, r2: number): Grid {
    const sh = this.book.sheets[si];
    if (!sh) throw E.ref;
    // Whole columns or rows stop at the last used cell.
    if (r2 - r1 > 5000 || c2 - c1 > 500) { const u = used(sh); r2 = Math.min(r2, Math.max(r1, u.r)); c2 = Math.min(c2, Math.max(c1, u.c)); }
    const out: Grid = [];
    for (let r = r1; r <= r2; r++) { const row: Val[] = []; for (let c = c1; c <= c2; c++) row.push(this.value(si, c, r)); out.push(row); }
    // Where it starts, for a range used as one value (scalar).
    return Object.assign(out, { from: { c: c1, r: r1 } });
  }
  // A range used where one value is wanted: the cell in the same row or column, as Excel does
  // (=A1:A3*2 in row 2 is A2*2); elsewhere, or for a worked-out array, #VALUE!.
  scalar(a: Arg, at: { c: number; r: number }): Val {
    if (!Array.isArray(a)) return a;
    if (a.length === 1 && a[0].length === 1) return a[0][0];
    const from = (a as Grid & { from?: { c: number; r: number } }).from;
    if (from && a[0]?.length === 1) { const i = at.r - from.r; if (i >= 0 && i < a.length) return a[i][0]; }
    if (from && a.length === 1) { const i = at.c - from.c; if (i >= 0 && i < a[0].length) return a[0][i]; }
    return E.value;
  }
  ev(n: Node, si: number, at: { c: number; r: number }): Arg {
    switch (n.t) {
      case "n": case "s": case "b": return n.v;
      case "e": return n.v;
      case "ref": { const s = this.sheetIndex(n.sh, si); if (s < 0) return E.ref; return this.value(s, n.c, n.r); }
      case "rng": { const s = this.sheetIndex(n.sh, si); if (s < 0) return E.ref; return this.grid(s, n.c1, n.r1, n.c2, n.r2); }
      case "neg": { const v = num(this.scalar(this.ev(n.a, si, at), at)); return isErr(v) ? v : -v; }
      case "pct": { const v = num(this.scalar(this.ev(n.a, si, at), at)); return isErr(v) ? v : v / 100; }
      case "op": {
        const a = this.scalar(this.ev(n.a, si, at), at), b = this.scalar(this.ev(n.b, si, at), at);
        if (isErr(a)) return a;
        if (isErr(b)) return b;
        if (n.op === "&") return (str(a) as string) + (str(b) as string);
        if (["=", "<>", "<", ">", "<=", ">="].includes(n.op)) { const k = cmp(a, b); return n.op === "=" ? k === 0 : n.op === "<>" ? k !== 0 : n.op === "<" ? k < 0 : n.op === ">" ? k > 0 : n.op === "<=" ? k <= 0 : k >= 0; }
        const x = num(a), y = num(b);
        if (isErr(x)) return x;
        if (isErr(y)) return y;
        switch (n.op) { case "+": return x + y; case "-": return x - y; case "*": return x * y; case "/": return y === 0 ? E.div : x / y; case "^": return x === 0 && y < 0 ? E.div : Math.pow(x, y); }
        return E.value;
      }
      case "fn": {
        const f = FNS[n.name];
        if (!f) return E.name;
        if (LAZY.has(n.name)) return f(n.args.map((a) => () => this.ev(a, si, at)) as unknown as Arg[], { at, si, e: this, nodes: n.args });
        const args = n.args.map((a) => this.ev(a, si, at));
        return f(args, { at, si, e: this, nodes: n.args });
      }
    }
  }
}

export function used(sh: Sheet): { c: number; r: number } {
  let c = 0, r = 0;
  for (const k of Object.keys(sh.cells)) { if (sh.cells[k].v === "") continue; const p = parseAddr(k)!; if (p.c > c) c = p.c; if (p.r > r) r = p.r; }
  return { c, r };
}

// Excel's comparison: numbers < text < booleans; text without case.
function cmp(a: Val, b: Val): number {
  const rank = (v: Val) => (v === null ? -1 : typeof v === "number" ? 0 : typeof v === "string" ? 1 : 2);
  if (a === null) a = typeof b === "string" ? "" : typeof b === "boolean" ? false : 0;
  if (b === null) b = typeof a === "string" ? "" : typeof a === "boolean" ? false : 0;
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (typeof a === "string") { const x = a.toLowerCase(), y = (b as string).toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; }
  return (a as number) - (b as number) || 0;
}

// ---------- functions ----------
type Ctx = { at: { c: number; r: number }; si: number; e: Engine; nodes: Node[] };
type Fn = (a: Arg[], ctx: Ctx) => Arg;
const LAZY = new Set(["IF", "IFERROR", "IFNA", "IFS", "CHOOSE", "SWITCH", "ROW", "COLUMN", "ISREF"]);

const flat = (args: Arg[]): Val[] => args.flatMap((a) => (Array.isArray(a) ? a.flat() : [a]));
// SUM-like: numbers in ranges count, text in ranges is skipped; typed-in arguments are converted.
function nums(args: Arg[]): number[] {
  const out: number[] = [];
  for (const a of args) {
    if (Array.isArray(a)) { for (const v of a.flat()) { if (isErr(v)) throw v; if (typeof v === "number") out.push(v); } }
    else { if (a === null) continue; const n = num(a); if (isErr(n)) throw n; out.push(n); }
  }
  return out;
}
const one = (a: Arg): Val => (Array.isArray(a) ? (a.length === 1 && a[0].length === 1 ? a[0][0] : E.value) : a);
const N = (a: Arg): number => { const v = num(one(a)); if (isErr(v)) throw v; return v; };
const S = (a: Arg): string => { const v = str(one(a)); if (isErr(v)) throw v; return v; };
const B = (a: Arg): boolean => { const v = bool(one(a)); if (isErr(v)) throw v; return v; };
const G = (a: Arg): Grid => (Array.isArray(a) ? a : [[a]]);
const round = (n: number, d: number) => { const f = Math.pow(10, d); return Math.round((n + Math.sign(n) * Number.EPSILON * Math.abs(n)) * f) / f; };

// "criteria" in COUNTIF/SUMIF: ">5", "<>x", "a*", 3.
function matcher(crit: Val): (v: Val) => boolean {
  if (typeof crit === "number" || typeof crit === "boolean") return (v) => v === crit || (typeof v === "string" && literal(v).val === crit);
  const s = crit === null ? "" : isErr(crit) ? crit.code : crit;
  const m = /^(<=|>=|<>|<|>|=)?([\s\S]*)$/.exec(s)!;
  const op = m[1] ?? "=", rhs = m[2], rn = literal(rhs).val;
  if (typeof rn === "number" && rhs.trim() !== "") return (v) => { const x = typeof v === "number" ? v : typeof v === "string" ? literal(v).val : null; if (typeof x !== "number") return op === "<>"; return op === "=" ? x === rn : op === "<>" ? x !== rn : op === "<" ? x < rn : op === ">" ? x > rn : op === "<=" ? x <= rn : x >= rn; };
  if (op === "=" || op === "<>") {
    const re = new RegExp(`^${rhs.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/~\*/g, "\u0001").replace(/~\?/g, "\u0002").replace(/\*/g, ".*").replace(/\?/g, ".").replace(/\u0001/g, "\\*").replace(/\u0002/g, "\\?")}$`, "is");
    const hit = (v: Val) => (rhs === "" ? v === null || v === "" : v !== null && re.test(String(isErr(v) ? v.code : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : v)));
    return op === "=" ? hit : (v) => !hit(v);
  }
  return (v) => { if (typeof v !== "string") return false; const k = v.toLowerCase() < rhs.toLowerCase() ? -1 : v.toLowerCase() > rhs.toLowerCase() ? 1 : 0; return op === "<" ? k < 0 : op === ">" ? k > 0 : op === "<=" ? k <= 0 : k >= 0; };
}
function ifs(args: Arg[], sumAt: number | null): number[] {
  // [sum_range?, range1, crit1, range2, crit2…] → the numbers to add (or 1s to count).
  const pairs: [Val[], (v: Val) => boolean][] = [];
  for (let i = sumAt === null ? 0 : 1; i + 1 < args.length; i += 2) pairs.push([G(args[i]).flat(), matcher(one(args[i + 1]))]);
  const len = pairs[0]?.[0].length ?? 0;
  if (pairs.some(([r]) => r.length !== len)) throw E.value;
  const sum = sumAt === null ? null : G(args[sumAt]).flat();
  const out: number[] = [];
  for (let k = 0; k < len; k++) if (pairs.every(([r, m]) => m(r[k]))) { if (!sum) out.push(1); else if (typeof sum[k] === "number") out.push(sum[k] as number); }
  return out;
}
const mean = (a: number[]) => { if (!a.length) throw E.div; return a.reduce((x, y) => x + y, 0) / a.length; };
const variance = (a: number[], sample: boolean) => { if (a.length < (sample ? 2 : 1)) throw E.div; const m = mean(a); return a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - (sample ? 1 : 0)); };
const median = (a: number[]) => { if (!a.length) throw E.num; const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const ymd = (n: number) => { const d = fromSerial(n); return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()]; };
const today = () => { const d = new Date(); return toSerial(d.getFullYear(), d.getMonth() + 1, d.getDate()); };

function lookupIndex(needle: Val, hay: Val[], mode: number): number {
  // mode 0 exact (wildcards for text), 1 largest ≤ (sorted), -1 smallest ≥ (sorted)
  if (mode === 0) { const m = typeof needle === "string" && /[*?]/.test(needle) ? matcher(needle) : (v: Val) => cmp(v, needle) === 0 && v !== null; return hay.findIndex((v) => m(v)); }
  let best = -1;
  for (let i = 0; i < hay.length; i++) { if (hay[i] === null) continue; const k = cmp(hay[i], needle); if (mode === 1 ? k <= 0 : k >= 0) best = i; else if (mode === 1) break; }
  return best;
}

export function textFormat(v: Val, f: string): string {
  const n = typeof v === "number" ? v : num(v);
  if (isErr(n)) return str(v) as string;
  if (/[ymdhs]/i.test(f) && !/[0#]/.test(f)) {
    const d = fromSerial(n), p = (x: number, w = 2) => String(x).padStart(w, "0");
    const M = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], D = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    return f.replace(/yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s/gi, (t) => {
      const T = t.toLowerCase();
      return T === "yyyy" ? String(d.getUTCFullYear()) : T === "yy" ? p(d.getUTCFullYear() % 100) : T === "mmmm" ? M[d.getUTCMonth()] : T === "mmm" ? M[d.getUTCMonth()].slice(0, 3) : T === "mm" ? (/h/i.test(f) ? p(d.getUTCMinutes()) : p(d.getUTCMonth() + 1)) : T === "m" ? String(d.getUTCMonth() + 1)
        : T === "dddd" ? D[d.getUTCDay()] : T === "ddd" ? D[d.getUTCDay()].slice(0, 3) : T === "dd" ? p(d.getUTCDate()) : T === "d" ? String(d.getUTCDate()) : T === "hh" ? p(d.getUTCHours()) : T === "h" ? String(d.getUTCHours()) : T === "ss" ? p(d.getUTCSeconds()) : String(d.getUTCSeconds());
    });
  }
  const pct = f.includes("%"), x = pct ? n * 100 : n;
  const dec = (f.split(".")[1] ?? "").replace(/[^0#]/g, "").length;
  const body = Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: f.includes(",") });
  const pre = (/^[^0#.,]*/.exec(f)?.[0] ?? "").replace(/"/g, "");
  return `${x < 0 ? "-" : ""}${pre}${body}${pct ? "%" : ""}`;
}

const FNS: Record<string, Fn> = {
  SUM: (a) => nums(a).reduce((x, y) => x + y, 0),
  AVERAGE: (a) => mean(nums(a)),
  MIN: (a) => { const n = nums(a); return n.length ? Math.min(...n) : 0; },
  MAX: (a) => { const n = nums(a); return n.length ? Math.max(...n) : 0; },
  COUNT: (a) => flat(a).filter((v) => typeof v === "number").length,
  COUNTA: (a) => flat(a).filter((v) => v !== null && v !== "").length,
  COUNTBLANK: (a) => flat(a).filter((v) => v === null || v === "").length,
  COUNTIF: (a) => ifs(a, null).length,
  COUNTIFS: (a) => ifs(a, null).length,
  SUMIF: (a) => { const [r, c, s] = a; return ifs([s ?? r, r, c], 0).reduce((x, y) => x + y, 0); },
  SUMIFS: (a) => ifs(a, 0).reduce((x, y) => x + y, 0),
  AVERAGEIF: (a) => { const [r, c, s] = a; return mean(ifs([s ?? r, r, c], 0)); },
  AVERAGEIFS: (a) => mean(ifs(a, 0)),
  MAXIFS: (a) => { const n = ifs(a, 0); return n.length ? Math.max(...n) : 0; },
  MINIFS: (a) => { const n = ifs(a, 0); return n.length ? Math.min(...n) : 0; },
  PRODUCT: (a) => nums(a).reduce((x, y) => x * y, 1),
  MEDIAN: (a) => median(nums(a)),
  MODE: (a) => { const n = nums(a), c = new Map<number, number>(); let best: number | null = null, k = 1; for (const x of n) { const v = (c.get(x) ?? 0) + 1; c.set(x, v); if (v > k) { k = v; best = x; } } if (best === null) throw E.na; return best; },
  STDEV: (a) => Math.sqrt(variance(nums(a), true)), "STDEV.S": (a) => Math.sqrt(variance(nums(a), true)), STDEVP: (a) => Math.sqrt(variance(nums(a), false)), "STDEV.P": (a) => Math.sqrt(variance(nums(a), false)),
  VAR: (a) => variance(nums(a), true), "VAR.S": (a) => variance(nums(a), true), VARP: (a) => variance(nums(a), false), "VAR.P": (a) => variance(nums(a), false),
  LARGE: (a) => { const n = nums([a[0]]).sort((x, y) => y - x), k = N(a[1]); if (k < 1 || k > n.length) throw E.num; return n[k - 1]; },
  SMALL: (a) => { const n = nums([a[0]]).sort((x, y) => x - y), k = N(a[1]); if (k < 1 || k > n.length) throw E.num; return n[k - 1]; },
  RANK: (a) => { const x = N(a[0]), n = nums([a[1]]), asc = a[2] !== undefined && N(a[2]) !== 0; if (!n.includes(x)) throw E.na; return 1 + n.filter((v) => (asc ? v < x : v > x)).length; },
  // Each range flattened once (flattening inside the loop made 5,000 rows take over a second).
  SUMPRODUCT: (a) => { const g = a.map(G).map((x) => x.flat()); const len = g[0].length; if (g.some((x) => x.length !== len)) throw E.value; let s = 0; for (let i = 0; i < len; i++) s += g.reduce((p, x) => { const v = x[i]; return p * (typeof v === "number" ? v : 0); }, 1); return s; },
  SUMSQ: (a) => nums(a).reduce((x, y) => x + y * y, 0),
  ROUND: (a) => round(N(a[0]), a[1] === undefined ? 0 : N(a[1])),
  ROUNDUP: (a) => { const f = Math.pow(10, a[1] === undefined ? 0 : N(a[1])), x = N(a[0]); return (Math.sign(x) * Math.ceil(Math.abs(x) * f - 1e-9)) / f; },
  ROUNDDOWN: (a) => { const f = Math.pow(10, a[1] === undefined ? 0 : N(a[1])), x = N(a[0]); return (Math.sign(x) * Math.floor(Math.abs(x) * f + 1e-9)) / f; },
  INT: (a) => Math.floor(N(a[0])), TRUNC: (a) => { const f = Math.pow(10, a[1] === undefined ? 0 : N(a[1])); return Math.trunc(N(a[0]) * f) / f; },
  CEILING: (a) => { const s = a[1] === undefined ? 1 : N(a[1]); return s === 0 ? 0 : Math.ceil(N(a[0]) / s - 1e-12) * s; },
  FLOOR: (a) => { const s = a[1] === undefined ? 1 : N(a[1]); if (s === 0) throw E.div; return Math.floor(N(a[0]) / s + 1e-12) * s; },
  MROUND: (a) => { const s = N(a[1]); return s === 0 ? 0 : Math.round(N(a[0]) / s) * s; },
  ABS: (a) => Math.abs(N(a[0])), SIGN: (a) => Math.sign(N(a[0])),
  SQRT: (a) => { const x = N(a[0]); if (x < 0) throw E.num; return Math.sqrt(x); },
  POWER: (a) => Math.pow(N(a[0]), N(a[1])), EXP: (a) => Math.exp(N(a[0])),
  LN: (a) => { const x = N(a[0]); if (x <= 0) throw E.num; return Math.log(x); },
  LOG: (a) => { const x = N(a[0]), b = a[1] === undefined ? 10 : N(a[1]); if (x <= 0 || b <= 0) throw E.num; return Math.log(x) / Math.log(b); },
  LOG10: (a) => { const x = N(a[0]); if (x <= 0) throw E.num; return Math.log10(x); },
  MOD: (a) => { const x = N(a[0]), d = N(a[1]); if (d === 0) throw E.div; return x - d * Math.floor(x / d); },
  QUOTIENT: (a) => { const d = N(a[1]); if (d === 0) throw E.div; return Math.trunc(N(a[0]) / d); },
  PI: () => Math.PI, RAND: () => Math.random(),
  RANDBETWEEN: (a) => { const lo = Math.ceil(N(a[0])), hi = Math.floor(N(a[1])); return lo + Math.floor(Math.random() * (hi - lo + 1)); },
  SIN: (a) => Math.sin(N(a[0])), COS: (a) => Math.cos(N(a[0])), TAN: (a) => Math.tan(N(a[0])), RADIANS: (a) => (N(a[0]) * Math.PI) / 180, DEGREES: (a) => (N(a[0]) * 180) / Math.PI,
  GCD: (a) => nums(a).map((x) => Math.trunc(Math.abs(x))).reduce((x, y) => { while (y) [x, y] = [y, x % y]; return x; }, 0),
  FACT: (a) => { const n = Math.trunc(N(a[0])); if (n < 0) throw E.num; let f = 1; for (let i = 2; i <= n; i++) f *= i; return f; },
  // logic (IF & co. get thunks so the branch not taken isn't worked out)
  IF: (a, ctx) => { const t = a as unknown as (() => Arg)[]; const c = B(t[0]()); return c ? (t[1] ? ctx.e.scalar(t[1](), ctx.at) ?? 0 : true) : t[2] ? ctx.e.scalar(t[2](), ctx.at) ?? 0 : false; },
  IFERROR: (a, ctx) => { const t = a as unknown as (() => Arg)[]; let v: Val; try { v = ctx.e.scalar(t[0](), ctx.at); } catch (e) { if (e instanceof RangeError) throw e; v = isErr(e) ? e : E.value; } return isErr(v) ? ctx.e.scalar(t[1](), ctx.at) : v; },
  IFNA: (a, ctx) => { const t = a as unknown as (() => Arg)[]; let v: Val; try { v = ctx.e.scalar(t[0](), ctx.at); } catch (e) { if (e instanceof RangeError) throw e; v = isErr(e) ? e : E.value; } return isErr(v) && v.code === "#N/A" ? ctx.e.scalar(t[1](), ctx.at) : v; },
  IFS: (a, ctx) => { const t = a as unknown as (() => Arg)[]; for (let i = 0; i + 1 < t.length; i += 2) if (B(t[i]())) return ctx.e.scalar(t[i + 1](), ctx.at); throw E.na; },
  SWITCH: (a, ctx) => { const t = a as unknown as (() => Arg)[]; const x = one(t[0]()); let i = 1; for (; i + 1 < t.length; i += 2) if (cmp(x, one(t[i]())) === 0) return ctx.e.scalar(t[i + 1](), ctx.at); if (i < t.length) return ctx.e.scalar(t[i](), ctx.at); throw E.na; },
  CHOOSE: (a) => { const t = a as unknown as (() => Arg)[]; const i = Math.trunc(N(t[0]())); if (i < 1 || i >= t.length) throw E.value; return t[i](); },
  AND: (a) => flat(a).filter((v) => v !== null && v !== "").every((v) => { const b = bool(v); if (isErr(b)) throw b; return b; }),
  OR: (a) => flat(a).filter((v) => v !== null && v !== "").some((v) => { const b = bool(v); if (isErr(b)) throw b; return b; }),
  XOR: (a) => flat(a).filter((v) => v !== null && v !== "" && bool(v) === true).length % 2 === 1,
  NOT: (a) => !B(a[0]), TRUE: () => true, FALSE: () => false,
  ISBLANK: (a) => one(a[0]) === null, ISNUMBER: (a) => typeof one(a[0]) === "number", ISTEXT: (a) => typeof one(a[0]) === "string", ISLOGICAL: (a) => typeof one(a[0]) === "boolean",
  ISERROR: (a) => isErr(one(a[0])), ISERR: (a) => { const v = one(a[0]); return isErr(v) && v.code !== "#N/A"; }, ISNA: (a) => { const v = one(a[0]); return isErr(v) && v.code === "#N/A"; },
  ISEVEN: (a) => Math.trunc(N(a[0])) % 2 === 0, ISODD: (a) => Math.abs(Math.trunc(N(a[0])) % 2) === 1,
  NA: () => E.na,
  // text
  LEN: (a) => S(a[0]).length, UPPER: (a) => S(a[0]).toUpperCase(), LOWER: (a) => S(a[0]).toLowerCase(),
  PROPER: (a) => S(a[0]).toLowerCase().replace(/(^|[^\p{L}'])(\p{L})/gu, (_, p, c) => p + c.toUpperCase()),
  TRIM: (a) => S(a[0]).replace(/ +/g, " ").trim(), CLEAN: (a) => S(a[0]).replace(/[\x00-\x1f]/g, ""),
  LEFT: (a) => S(a[0]).slice(0, a[1] === undefined ? 1 : N(a[1])),
  RIGHT: (a) => { const s = S(a[0]), n = a[1] === undefined ? 1 : N(a[1]); return n <= 0 ? "" : s.slice(-n); },
  MID: (a) => { const st = N(a[1]); if (st < 1) throw E.value; return S(a[0]).substr(st - 1, N(a[2])); },
  CONCAT: (a) => flat(a).map((v) => { const s = str(v); if (isErr(s)) throw s; return s; }).join(""),
  CONCATENATE: (a) => a.map(S).join(""),
  TEXTJOIN: (a) => { const d = S(a[0]), skip = B(a[1]); return flat(a.slice(2)).map((v) => { const s = str(v); if (isErr(s)) throw s; return s; }).filter((s) => !skip || s !== "").join(d); },
  SUBSTITUTE: (a) => { const s = S(a[0]), o = S(a[1]), n = S(a[2]); if (!o) return s; if (a[3] === undefined) return s.split(o).join(n); let k = N(a[3]), i = -1; while (k-- > 0) { i = s.indexOf(o, i + 1); if (i < 0) return s; } return s.slice(0, i) + n + s.slice(i + o.length); },
  REPLACE: (a) => { const s = S(a[0]), st = N(a[1]) - 1; return s.slice(0, st) + S(a[3]) + s.slice(st + N(a[2])); },
  FIND: (a) => { const i = S(a[1]).indexOf(S(a[0]), (a[2] === undefined ? 1 : N(a[2])) - 1); if (i < 0) throw E.value; return i + 1; },
  SEARCH: (a) => { const st = (a[2] === undefined ? 1 : N(a[2])) - 1, hay = S(a[1]).slice(st), m = matcher(`${S(a[0])}*`); for (let i = 0; i < hay.length; i++) if (m(hay.slice(i))) return st + i + 1; throw E.value; },
  REPT: (a) => S(a[0]).repeat(Math.max(0, Math.trunc(N(a[1])))),
  EXACT: (a) => S(a[0]) === S(a[1]),
  VALUE: (a) => { const v = one(a[0]); if (typeof v === "number") return v; const l = literal(S(a[0])).val; if (typeof l !== "number") throw E.value; return l; },
  TEXT: (a) => textFormat(one(a[0]), S(a[1])),
  CHAR: (a) => String.fromCharCode(N(a[0])), CODE: (a) => { const s = S(a[0]); if (!s) throw E.value; return s.charCodeAt(0); },
  T: (a) => { const v = one(a[0]); return typeof v === "string" ? v : ""; }, N: (a) => { const v = one(a[0]); return typeof v === "number" ? v : typeof v === "boolean" ? +v : 0; },
  // dates
  TODAY: () => today(), NOW: () => { const d = new Date(); return today() + (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400; },
  DATE: (a) => { const y = N(a[0]), m = N(a[1]), d = N(a[2]); return (Date.UTC(y < 1900 ? y + 1900 : y, m - 1, d) - EPOCH) / 864e5; },
  TIME: (a) => (N(a[0]) * 3600 + N(a[1]) * 60 + N(a[2])) / 86400,
  YEAR: (a) => ymd(N(a[0]))[0], MONTH: (a) => ymd(N(a[0]))[1], DAY: (a) => ymd(N(a[0]))[2],
  HOUR: (a) => Math.floor((N(a[0]) % 1) * 24 + 1e-9), MINUTE: (a) => Math.floor(((N(a[0]) * 1440) % 60) + 1e-9),
  WEEKDAY: (a) => { const d = fromSerial(N(a[0])).getUTCDay(), t = a[1] === undefined ? 1 : N(a[1]); return t === 2 ? ((d + 6) % 7) + 1 : t === 3 ? (d + 6) % 7 : d + 1; },
  DAYS: (a) => Math.floor(N(a[0])) - Math.floor(N(a[1])),
  EDATE: (a) => { const [y, m, d] = ymd(N(a[0])), k = N(a[1]); const last = new Date(Date.UTC(y, m - 1 + k + 1, 0)).getUTCDate(); return toSerial(y, m + k, Math.min(d, last)); },
  EOMONTH: (a) => { const [y, m] = ymd(N(a[0])); return (Date.UTC(y, m + N(a[1]), 0) - EPOCH) / 864e5; },
  DATEDIF: (a) => { const s = N(a[0]), e = N(a[1]), u = S(a[2]).toUpperCase(); if (e < s) throw E.num; const [y1, m1, d1] = ymd(s), [y2, m2, d2] = ymd(e); const months = (y2 - y1) * 12 + m2 - m1 - (d2 < d1 ? 1 : 0); return u === "D" ? Math.floor(e) - Math.floor(s) : u === "M" ? months : u === "Y" ? Math.floor(months / 12) : (() => { throw E.num; })(); },
  NETWORKDAYS: (a) => { let s = Math.floor(N(a[0])), e = Math.floor(N(a[1])), sign = 1; if (e < s) { [s, e] = [e, s]; sign = -1; } const hol = new Set(a[2] === undefined ? [] : nums([a[2]]).map(Math.floor)); let n = 0; for (let d = s; d <= e; d++) { const w = fromSerial(d).getUTCDay(); if (w !== 0 && w !== 6 && !hol.has(d)) n++; } return n * sign; },
  // lookup
  VLOOKUP: (a) => { const g = G(a[1]), col = N(a[2]), approx = a[3] === undefined ? true : B(a[3]); if (col < 1 || col > (g[0]?.length ?? 0)) throw E.ref; const i = lookupIndex(one(a[0]), g.map((r) => r[0]), approx ? 1 : 0); if (i < 0) throw E.na; return g[i][col - 1]; },
  HLOOKUP: (a) => { const g = G(a[1]), row = N(a[2]), approx = a[3] === undefined ? true : B(a[3]); if (row < 1 || row > g.length) throw E.ref; const i = lookupIndex(one(a[0]), g[0], approx ? 1 : 0); if (i < 0) throw E.na; return g[row - 1][i]; },
  XLOOKUP: (a) => { const hay = G(a[1]).flat(), back = G(a[2]), mode = a[4] === undefined ? 0 : N(a[4]); const i = lookupIndex(one(a[0]), hay, mode === -1 ? -1 : mode === 1 ? -1 : mode === 0 ? 0 : 1); if (i < 0) { if (a[3] !== undefined && one(a[3]) !== "") return one(a[3]); throw E.na; } return back.length === 1 ? back[0][i] : back[i][0]; },
  MATCH: (a) => { const hay = G(a[1]).flat(), t = a[2] === undefined ? 1 : N(a[2]); const i = lookupIndex(one(a[0]), hay, t === 0 ? 0 : t > 0 ? 1 : -1); if (i < 0) throw E.na; return i + 1; },
  INDEX: (a) => { const g = G(a[0]); let r = a[1] === undefined ? 1 : N(a[1]), c = a[2] === undefined ? 1 : N(a[2]); if (g.length === 1 && a[2] === undefined) { c = r; r = 1; } if (r < 1 || c < 1 || r > g.length || c > g[0].length) throw E.ref; return g[r - 1][c - 1]; },
  ROW: (a, ctx) => { const n = ctx.nodes[0]; return n ? (n.t === "ref" ? n.r : n.t === "rng" ? n.r1 : (() => { throw E.value; })()) + 1 : ctx.at.r + 1; },
  COLUMN: (a, ctx) => { const n = ctx.nodes[0]; return n ? (n.t === "ref" ? n.c : n.t === "rng" ? n.c1 : (() => { throw E.value; })()) + 1 : ctx.at.c + 1; },
  ROWS: (a) => G(a[0]).length, COLUMNS: (a) => G(a[0])[0]?.length ?? 0,
  // money
  PMT: (a) => { const r = N(a[0]), n = N(a[1]), pv = N(a[2]), fv = a[3] === undefined ? 0 : N(a[3]), t = a[4] === undefined ? 0 : N(a[4]); if (r === 0) return -(pv + fv) / n; const k = Math.pow(1 + r, n); return (-(pv * k + fv) * r) / ((1 + r * t) * (k - 1)); },
  FV: (a) => { const r = N(a[0]), n = N(a[1]), p = N(a[2]), pv = a[3] === undefined ? 0 : N(a[3]), t = a[4] === undefined ? 0 : N(a[4]); if (r === 0) return -(pv + p * n); const k = Math.pow(1 + r, n); return -(pv * k + (p * (1 + r * t) * (k - 1)) / r); },
  PV: (a) => { const r = N(a[0]), n = N(a[1]), p = N(a[2]), fv = a[3] === undefined ? 0 : N(a[3]), t = a[4] === undefined ? 0 : N(a[4]); if (r === 0) return -(fv + p * n); const k = Math.pow(1 + r, n); return -(fv + (p * (1 + r * t) * (k - 1)) / r) / k; },
  NPV: (a) => { const r = N(a[0]); return nums(a.slice(1)).reduce((s, v, i) => s + v / Math.pow(1 + r, i + 1), 0); },
  ISREF: (a, ctx) => ctx.nodes[0]?.t === "ref" || ctx.nodes[0]?.t === "rng",
};
export const FUNCTIONS = Object.keys(FNS).sort();

// ---------- moving formulas ----------
// Each reference outside quotes, as [whole match, sheet prefix, $, col, $, row].
const REF_IN = new RegExp(String.raw`((?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?![\w(!])`, "g");
function mapOutsideStrings(f: string, fn: (part: string) => string) { return f.split(/("(?:[^"]|"")*")/).map((p, i) => (i % 2 ? p : fn(p))).join(""); }
const before = (s: string, i: number) => (i > 0 ? s[i - 1] : "");

// Copy/fill: relative parts move by (dc, dr); off the sheet becomes #REF!.
export function shift(formula: string, dc: number, dr: number): string {
  if (!formula.startsWith("=")) return formula;
  return "=" + mapOutsideStrings(formula.slice(1), (p) => p.replace(REF_IN, (m, sh, d1, col, d2, row, off) => {
    if (/[\w.$]/.test(before(p, off))) return m;
    const c = d1 ? colIndex(col) : colIndex(col) + dc, r = d2 ? +row - 1 : +row - 1 + dr;
    if (c < 0 || r < 0 || c >= MAX_C || r >= MAX_R) return "#REF!";
    return `${sh ?? ""}${d1}${colName(c)}${d2}${r + 1}`;
  }));
}

// Rows or columns inserted (n > 0) or deleted (n < 0) at index `at` of sheet `name`:
// every reference to that sheet past `at` moves, references into deleted cells become #REF!.
export function adjust(formula: string, axis: "r" | "c", at: number, n: number, onSheet: string, fromSheet: string): string {
  if (!formula.startsWith("=")) return formula;
  const re = new RegExp(String.raw`((?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?(\$?[A-Za-z]{1,3}\$?\d{1,7})(?::(\$?[A-Za-z]{1,3}\$?\d{1,7}))?(?![\w(!])`, "g");
  const move = (ref: string, end: "a" | "b" | "one"): string | null => {
    const m = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/.exec(ref)!;
    let c = colIndex(m[2]), r = +m[4] - 1;
    let v = axis === "r" ? r : c;
    if (n > 0) { if (v >= at) v += n; }
    else {
      const gone0 = at, gone1 = at - n - 1;
      if (v > gone1) v += n;
      else if (v >= gone0) { if (end === "one") return null; v = end === "a" ? gone0 : gone0 - 1; }
    }
    if (axis === "r") r = v; else c = v;
    if (r < 0 || c < 0) return null;
    return `${m[1]}${colName(c)}${m[3]}${r + 1}`;
  };
  return "=" + mapOutsideStrings(formula.slice(1), (p) => p.replace(re, (m, sh: string | undefined, a: string, b: string | undefined, off: number) => {
    if (/[\w.$]/.test(before(p, off))) return m;
    const target = sh ? sh.slice(0, -1).replace(/^'|'$/g, "").replace(/''/g, "'") : fromSheet;
    if (target.toLowerCase() !== onSheet.toLowerCase()) return m;
    if (!b) { const x = move(a, "one"); return x ? `${sh ?? ""}${x}` : "#REF!"; }
    const x = move(a, "a"), y = move(b, "b");
    if (!x || !y) return "#REF!";
    const px = parseAddr(x)!, py = parseAddr(y)!;
    if ((axis === "r" ? py.r < px.r : py.c < px.c)) return "#REF!";
    return `${sh ?? ""}${x}:${y}`;
  }));
}

// Every formula pointing at a renamed sheet follows the new name.
export function renameIn(formula: string, from: string, to: string): string {
  if (!formula.startsWith("=")) return formula;
  const q = (s: string) => (/^[A-Za-z_][\w.]*$/.test(s) ? s : `'${s.replace(/'/g, "''")}'`);
  return "=" + mapOutsideStrings(formula.slice(1), (p) => p.replace(/(?:'((?:[^']|'')+)'|([A-Za-z_][\w.]*))!/g, (m, a, b) => ((a ?? b).replace(/''/g, "'").toLowerCase() === from.toLowerCase() ? `${q(to)}!` : m)));
}

// ---------- showing values ----------
export function display(v: Val, s?: Style, implicit?: Fmt, cur?: string): string {
  if (v === null) return "";
  if (isErr(v)) return v.code;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "string") return v;
  const f = s?.fmt && s.fmt !== "general" ? s.fmt : implicit ?? "general";
  const dp = s?.dp;
  const fixed = (n: number, d: number, group: boolean) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: group });
  switch (f) {
    case "number": return fixed(v, dp ?? 2, false);
    case "thousands": return fixed(v, dp ?? (Number.isInteger(v) ? 0 : 2), true);
    case "int": return fixed(v, 0, true);
    case "currency": { const c = s?.cur ?? cur ?? "$"; return `${v < 0 ? "-" : ""}${c}${fixed(Math.abs(v), dp ?? 2, true)}`; }
    case "percent": return `${fixed(v * 100, dp ?? (Number.isInteger(Math.round(v * 1e6) / 1e4) ? 0 : 2), false)}%`;
    case "date": return textFormat(v, "yyyy-mm-dd");
    case "time": return textFormat(v, "hh:mm");
    case "text": return String(v);
  }
  if (dp !== undefined) return fixed(v, dp, false);
  return fmtGeneral(v);
}
