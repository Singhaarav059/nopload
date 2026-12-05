// A regular expression in plain words and as a railroad diagram.
// parseRegex() reads JavaScript syntax into a small tree; explainRegex() writes it out as indented
// sentences; railroadSvg() draws it (ink on paper, readable in any theme). Nothing leaves the device.
import { km } from "../msg";

export type Rx =
  | { k: "lit"; v: string }
  | { k: "any" }
  | { k: "esc"; v: string }
  | { k: "anchor"; v: "^" | "$" | "b" | "B" }
  | { k: "cls"; neg: boolean; items: string[] }
  | { k: "ref"; v: string }
  | { k: "grp"; kind: "cap" | "ncap" | "la" | "nla" | "lb" | "nlb"; n?: number; name?: string; alts: Rx[][] }
  | { k: "rep"; min: number; max: number; lazy: boolean; n: Rx };

export function parseRegex(src: string): Rx[][] {
  let i = 0, caps = 0;
  const alts = (): Rx[][] => {
    const out: Rx[][] = [[]];
    while (i < src.length && src[i] !== ")") {
      if (src[i] === "|") { i++; out.push([]); continue; }
      const a = atom();
      out[out.length - 1].push(quant(a));
    }
    return out;
  };
  const num = () => { let s = ""; while (/\d/.test(src[i] ?? "")) s += src[i++]; return s; };
  const quant = (a: Rx): Rx => {
    let min = -1, max = -1;
    const c = src[i];
    if (c === "*") { min = 0; max = Infinity; i++; }
    else if (c === "+") { min = 1; max = Infinity; i++; }
    else if (c === "?") { min = 0; max = 1; i++; }
    else if (c === "{") {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(src.slice(i));
      if (m) { min = +m[1]; max = m[2] === undefined ? min : m[3] === "" ? Infinity : +m[3]; i += m[0].length; }
    }
    if (min < 0) return a;
    let lazy = false;
    if (src[i] === "?") { lazy = true; i++; }
    return { k: "rep", min, max, lazy, n: a };
  };
  const escape = (inClass: boolean): Rx => {
    const c = src[i++];
    if (c === undefined) return { k: "lit", v: "\\" };
    if ("dDwWsS".includes(c)) return { k: "esc", v: c };
    if (!inClass && (c === "b" || c === "B")) return { k: "anchor", v: c };
    if (inClass && c === "b") return { k: "lit", v: "\b" };
    if (!inClass && /[1-9]/.test(c)) { i--; return { k: "ref", v: num() }; }
    if (!inClass && c === "k" && src[i] === "<") { const e = src.indexOf(">", i); const name = src.slice(i + 1, e); i = e + 1; return { k: "ref", v: name }; }
    if ((c === "p" || c === "P") && src[i] === "{") { const e = src.indexOf("}", i); const name = src.slice(i + 1, e); i = e + 1; return { k: "esc", v: c + "{" + name + "}" }; }
    if (c === "n") return { k: "lit", v: "\n" };
    if (c === "t") return { k: "lit", v: "\t" };
    if (c === "r") return { k: "lit", v: "\r" };
    if (c === "f") return { k: "lit", v: "\f" };
    if (c === "v") return { k: "lit", v: "\v" };
    if (c === "0") return { k: "lit", v: "\0" };
    if (c === "x") { const h = src.slice(i, i + 2); i += 2; return { k: "lit", v: String.fromCharCode(parseInt(h, 16)) }; }
    if (c === "u") {
      if (src[i] === "{") { const e = src.indexOf("}", i); const cp = parseInt(src.slice(i + 1, e), 16); i = e + 1; return { k: "lit", v: String.fromCodePoint(cp) }; }
      const h = src.slice(i, i + 4); i += 4; return { k: "lit", v: String.fromCharCode(parseInt(h, 16)) };
    }
    if (c === "c") { const l = src[i++] ?? "A"; return { k: "lit", v: String.fromCharCode(l.charCodeAt(0) % 32) }; }
    return { k: "lit", v: c };
  };
  const cls = (): Rx => {
    let neg = false;
    if (src[i] === "^") { neg = true; i++; }
    const items: string[] = [];
    while (i < src.length && src[i] !== "]") {
      const one = (): string => {
        if (src[i] === "\\") { i++; const e = escape(true); return e.k === "lit" ? e.v : e.k === "esc" ? "\\" + e.v : ""; }
        return src[i++];
      };
      const a = one();
      if (src[i] === "-" && src[i + 1] !== undefined && src[i + 1] !== "]" && a.length === 1) {
        const save = i; i++;
        const b = one();
        if (b.length === 1 && !b.startsWith("\\")) { items.push(a + "-" + b); continue; }
        i = save; // "a-\d" is a, "-", and \d
      }
      items.push(a);
    }
    i++; // ]
    return { k: "cls", neg, items };
  };
  const atom = (): Rx => {
    const c = src[i++];
    if (c === "(") {
      let kind: "cap" | "ncap" | "la" | "nla" | "lb" | "nlb" = "cap", name: string | undefined, n: number | undefined;
      if (src[i] === "?") {
        const rest = src.slice(i, i + 4);
        if (rest.startsWith("?:")) { kind = "ncap"; i += 2; }
        else if (rest.startsWith("?=")) { kind = "la"; i += 2; }
        else if (rest.startsWith("?!")) { kind = "nla"; i += 2; }
        else if (rest.startsWith("?<=")) { kind = "lb"; i += 3; }
        else if (rest.startsWith("?<!")) { kind = "nlb"; i += 3; }
        else if (rest.startsWith("?<")) { const e = src.indexOf(">", i); name = src.slice(i + 2, e); i = e + 1; }
      }
      if (kind === "cap") n = ++caps;
      const body = alts();
      i++; // )
      return { k: "grp", kind, n, name, alts: body };
    }
    if (c === "[") return cls();
    if (c === ".") return { k: "any" };
    if (c === "^" || c === "$") return { k: "anchor", v: c };
    if (c === "\\") return escape(false);
    return { k: "lit", v: c };
  };
  const out = alts();
  if (i < src.length) throw new Error("Unmatched )");
  return out;
}

// ---- In plain words ----

const show = (v: string) => (v === " " ? km("a space") : v === "\n" ? km("a line break") : v === "\t" ? km("a tab") : v === "\r" ? km("a carriage return") : v === "\0" ? km("a null character") : `“${v}”`);

function escWords(v: string): string {
  switch (v[0]) {
    case "d": return km("a digit (0–9)");
    case "D": return km("anything but a digit");
    case "w": return km("a letter, digit or underscore");
    case "W": return km("anything but a letter, digit or underscore");
    case "s": return km("a space, tab or line break");
    case "S": return km("anything but a space, tab or line break");
    case "p": return km("a character with the property {name}", { name: v.slice(2, -1) });
    default: return km("a character without the property {name}", { name: v.slice(2, -1) });
  }
}
const classItem = (s: string) => (s.startsWith("\\") ? escWords(s.slice(1)) : s.length === 3 && s[1] === "-" ? `${s[0]}–${s[2]}` : show(s));

function repWords(min: number, max: number): string {
  if (min === 0 && max === 1) return km("optionally (once or not at all)");
  if (min === 0 && max === Infinity) return km("any number of times, or not at all");
  if (min === 1 && max === Infinity) return km("one or more times");
  if (min === max) return km("exactly {n|one:# time|other:# times}", { n: min });
  if (max === Infinity) return km("{n|one:# time|other:# times} or more", { n: min });
  return km("between {a} and {b} times", { a: min, b: max });
}

export function explainRegex(ast: Rx[][], flags = ""): string[] {
  const out: string[] = [];
  const ind = (d: number) => "  ".repeat(d);
  const item = (n: Rx): string => {
    switch (n.k) {
      case "lit": return km("the character {c}", { c: show(n.v) });
      case "any": return flags.includes("s") ? km("any character, line breaks included") : km("any character except a line break");
      case "esc": return escWords(n.v);
      case "anchor": return n.v === "^" ? (flags.includes("m") ? km("the start of a line") : km("the start of the text")) : n.v === "$" ? (flags.includes("m") ? km("the end of a line") : km("the end of the text")) : n.v === "b" ? km("a word boundary") : km("a spot that is not a word boundary");
      case "cls": return (n.neg ? km("any character except: {list}", { list: n.items.map(classItem).join(", ") }) : km("one of: {list}", { list: n.items.map(classItem).join(", ") }));
      case "ref": return /^\d+$/.test(n.v) ? km("the same text as group {n}", { n: n.v }) : km("the same text as group “{name}”", { name: n.v });
      default: return "";
    }
  };
  const head = (g: Extract<Rx, { k: "grp" }>) =>
    g.kind === "cap" ? (g.name ? km("group {n} (called “{name}”), which holds:", { n: g.n ?? 0, name: g.name }) : km("group {n}, which holds:", { n: g.n ?? 0 }))
      : g.kind === "ncap" ? km("a group (not captured), which holds:") : g.kind === "la" ? km("what comes next must be:") : g.kind === "nla" ? km("what comes next must not be:") : g.kind === "lb" ? km("what comes before must be:") : km("what comes before must not be:");
  const alts = (a: Rx[][], d: number) => {
    if (a.length === 1) { seq(a[0], d); return; }
    out.push(ind(d) + km("one of these options:"));
    a.forEach((s, ai) => {
      out.push(ind(d + 1) + km("option {n}:", { n: ai + 1 }));
      if (!s.length) out.push(ind(d + 2) + km("nothing (empty)"));
      else seq(s, d + 2);
    });
  };
  const one = (n: Rx, d: number) => {
    if (n.k === "grp") { out.push(ind(d) + head(n)); alts(n.alts, d + 1); return; }
    if (n.k === "rep") {
      const w = repWords(n.min, n.max) + (n.lazy && n.max !== 1 ? ", " + km("as few as possible") : "");
      if (n.n.k === "grp") { out.push(ind(d) + km("Repeated: {how}", { how: w })); one(n.n, d + 1); }
      else out.push(ind(d) + item(n.n) + ", " + w);
      return;
    }
    out.push(ind(d) + item(n));
  };
  const seq = (s: Rx[], d: number) => {
    // Plain characters in a row read as one piece of text.
    for (let j = 0; j < s.length; j++) {
      const n = s[j];
      if (n.k === "lit" && !/[\n\t\r\0]/.test(n.v)) {
        let k = j, t = "";
        while (k < s.length && s[k].k === "lit" && !/[\n\t\r\0]/.test((s[k] as { v: string }).v)) { t += (s[k] as { v: string }).v; k++; }
        if (k - j > 1) { out.push(ind(d) + km("the text “{t}”", { t })); j = k - 1; continue; }
      }
      one(n, d);
    }
  };
  if (flags.includes("i")) out.push(km("Upper and lower case count as the same."));
  if (!ast.length || ast.every((s) => !s.length)) out.push(km("Nothing: this pattern is empty and matches everywhere."));
  else alts(ast, 0);
  return out;
}

// ---- Railroad diagram ----

type Box = { w: number; h: number; y: number; draw: (x: number, y: number) => string };
const FONT = 13, CW = 7.9;
const INK = "#2b2a27", PAPER = "#fffdf8", SOFT = "#8a867c";
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const vis = (s: string) => s.replace(/ /g, "␣").replace(/\n/g, "\\n").replace(/\t/g, "\\t").replace(/\r/g, "\\r").replace(/\0/g, "\\0");
const clip = (s: string, n = 26) => ([...s].length > n ? [...s].slice(0, n - 1).join("") + "…" : s);
const line = (x1: number, y1: number, x2: number, y2: number) => `<path d="M${x1} ${y1}L${x2} ${y2}"/>`;

function term(label: string, kind: "t" | "n" | "a", sub?: string): Box {
  const l = clip(label), w = Math.max(30, Math.round([...l].length * CW + 20)), h = sub ? 38 : 28, y = 14;
  return {
    w, h, y, draw: (x, t) => {
      const shape = kind === "t" ? `<rect x="${x}" y="${t}" width="${w}" height="${h}" rx="${h / 2}" fill="${PAPER}"/>`
        : kind === "n" ? `<rect x="${x}" y="${t}" width="${w}" height="${h}" rx="3" fill="#f3efe3"/>`
          : `<rect x="${x}" y="${t}" width="${w}" height="${h}" rx="3" fill="${PAPER}" stroke-dasharray="4 3"/>`;
      return shape + `<text x="${x + w / 2}" y="${t + 18}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="${FONT}" fill="${INK}" stroke="none">${xml(l)}</text>`
        + (sub ? `<text x="${x + w / 2}" y="${t + 32}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="10" fill="${SOFT}" stroke="none">${xml(clip(sub, Math.max(8, Math.floor(w / 6))))}</text>` : "");
    },
  };
}

function sequence(items: Box[]): Box {
  if (!items.length) return { w: 20, h: 28, y: 14, draw: (x, t) => line(x, t + 14, x + 20, t + 14) };
  const GAP = 16, up = Math.max(...items.map((b) => b.y)), down = Math.max(...items.map((b) => b.h - b.y));
  const w = items.reduce((a, b) => a + b.w, 0) + GAP * (items.length - 1);
  return {
    w, h: up + down, y: up, draw: (x, t) => {
      let s = "", cx = x;
      items.forEach((b, i) => {
        s += b.draw(cx, t + up - b.y);
        cx += b.w;
        if (i < items.length - 1) { s += line(cx, t + up, cx + GAP, t + up); cx += GAP; }
      });
      return s;
    },
  };
}

function choice(opts: Box[]): Box {
  const R = 10, W = Math.max(...opts.map((b) => b.w)) + 4 * R, GAP = 10;
  const tops: number[] = []; let t = 0;
  for (const b of opts) { tops.push(t); t += b.h + GAP; }
  const h = t - GAP, y = opts[0].y;
  return {
    w: W, h, y, draw: (x, top) => {
      const y0 = top + y;
      let s = "";
      opts.forEach((b, i) => {
        const by = top + tops[i] + b.y, bx = x + 2 * R, pad = W - 4 * R - b.w;
        s += b.draw(bx + pad / 2, top + tops[i]);
        s += line(bx, by, bx + pad / 2, by) + line(bx + pad / 2 + b.w, by, x + W - 2 * R, by);
        if (i === 0) { s += line(x, y0, bx, y0) + line(x + W - 2 * R, y0, x + W, y0); return; }
        s += `<path d="M${x} ${y0}Q${x + R} ${y0} ${x + R} ${y0 + R}V${by - R}Q${x + R} ${by} ${bx} ${by}"/>`;
        s += `<path d="M${x + W - 2 * R} ${by}Q${x + W - R} ${by} ${x + W - R} ${by - R}V${y0 + R}Q${x + W - R} ${y0} ${x + W} ${y0}"/>`;
      });
      return s;
    },
  };
}

function repeat(inner: Box, min: number, max: number, lazy: boolean): Box {
  const R = 10, W = inner.w + 4 * R, loop = max > 1, skip = min === 0;
  const upX = skip ? 22 : 0, label = loop ? (max === Infinity ? (min <= 1 ? (min === 1 ? km("repeat") : "") : `${min}+×`) : min === max ? `${min}×` : `${min}–${max}×`) + (lazy ? " " + km("(lazy)") : "") : "";
  const downX = loop ? 26 + (label ? 12 : 0) : 0;
  const h = upX + inner.h + downX, y = upX + inner.y;
  return {
    w: W, h, y, draw: (x, top) => {
      const y0 = top + y, ix = x + 2 * R;
      let s = inner.draw(ix, top + upX) + line(x, y0, ix, y0) + line(ix + inner.w, y0, x + W, y0);
      if (skip) {
        const ty = top + 6;
        s += `<path d="M${x} ${y0}Q${x + R} ${y0} ${x + R} ${y0 - R}V${ty + R}Q${x + R} ${ty} ${ix} ${ty}H${ix + inner.w}Q${x + W - R} ${ty} ${x + W - R} ${ty + R}V${y0 - R}Q${x + W - R} ${y0} ${x + W} ${y0}"/>`;
      }
      if (loop) {
        const ly = top + upX + inner.h + 12, ex = ix + inner.w;
        s += `<path d="M${ex} ${y0}Q${ex + R} ${y0} ${ex + R} ${y0 + R}V${ly - R}Q${ex + R} ${ly} ${ex} ${ly}H${ix}Q${ix - R} ${ly} ${ix - R} ${ly - R}V${y0 + R}Q${ix - R} ${y0} ${ix} ${y0}"/>`;
        if (label) s += `<text x="${x + W / 2}" y="${ly + 13}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11" fill="${SOFT}" stroke="none">${xml(label)}</text>`;
      }
      return s;
    },
  };
}

function boxed(inner: Box, label: string): Box {
  const P = 14, TOP = 22, BOT = 10, w = Math.max(inner.w + 2 * P, [...label].length * 6.4 + 20);
  return {
    w, h: inner.h + TOP + BOT, y: inner.y + TOP, draw: (x, t) => {
      const ix = x + (w - inner.w) / 2;
      return `<rect x="${x}" y="${t}" width="${w}" height="${inner.h + TOP + BOT}" rx="8" fill="none" stroke="${SOFT}" stroke-dasharray="5 4"/>`
        + `<text x="${x + 8}" y="${t + 14}" font-family="system-ui,sans-serif" font-size="11" fill="${SOFT}" stroke="none">${xml(label)}</text>`
        + inner.draw(ix, t + TOP) + line(x, t + TOP + inner.y, ix, t + TOP + inner.y) + line(ix + inner.w, t + TOP + inner.y, x + w, t + TOP + inner.y);
    },
  };
}

function build(alts: Rx[][], flags: string): Box {
  const node = (n: Rx): Box => {
    switch (n.k) {
      case "lit": return term(vis(n.v), "t");
      case "any": return term(km("any character"), "n", flags.includes("s") ? km("line breaks too") : km("not a line break"));
      case "esc": return term("\\" + n.v, "n", clip(escWords(n.v).replace(/^an?y? /, ""), 22));
      case "anchor": return term(n.v === "^" ? km("start") : n.v === "$" ? km("end") : n.v === "b" ? km("word edge") : km("not word edge"), "a");
      case "ref": return term("\\" + n.v, "n", km("same text again"));
      case "cls": return term((n.neg ? "^ " : "") + n.items.map((s) => vis(s)).join(" "), "n", n.neg ? km("any except") : km("any of"));
      case "grp": {
        const inner = list(n.alts);
        const label = n.kind === "cap" ? (n.name ? km("group {n}: {name}", { n: n.n ?? 0, name: n.name }) : km("group {n}", { n: n.n ?? 0 })) : n.kind === "ncap" ? km("not captured") : n.kind === "la" ? km("followed by") : n.kind === "nla" ? km("not followed by") : n.kind === "lb" ? km("preceded by") : km("not preceded by");
        return boxed(inner, label);
      }
      case "rep": return n.min === 1 && n.max === 1 ? node(n.n) : repeat(node(n.n), n.min, n.max, n.lazy);
    }
  };
  const list = (a: Rx[][]): Box => (a.length === 1 ? sequence(a[0].map(node)) : choice(a.map((s) => sequence(s.map(node)))));
  return list(alts);
}

export function railroadSvg(ast: Rx[][], flags = ""): string {
  const b = build(ast, flags), M = 16, END = 16;
  const W = b.w + 2 * M + 2 * END + 20, H = b.h + 2 * M;
  const y0 = M + b.y, x0 = M + END + 10;
  const body = `<circle cx="${M + 5}" cy="${y0}" r="5" fill="${INK}"/>` + line(M + 10, y0, x0, y0) + b.draw(x0, M) + line(x0 + b.w, y0, x0 + b.w + 10, y0) + `<circle cx="${x0 + b.w + 15}" cy="${y0}" r="5" fill="${INK}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(W)}" height="${Math.ceil(H)}" viewBox="0 0 ${Math.ceil(W)} ${Math.ceil(H)}"><rect width="100%" height="100%" fill="${PAPER}"/><g fill="none" stroke="${INK}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
}
