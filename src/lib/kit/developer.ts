import { type KitTool, type Out, type Opt, type Vals, jsonProblem, xmlProblem, lines, fmt, sel, tog, nm, tx, ta, col, own, pairOf } from "./types";
import { diffHtml, caseOf, slug } from "./text";
import { parseYaml, stringifyYaml } from "./lib/yaml";
import { parseCsv } from "./lib/csv";
import { parseRegex, explainRegex, railroadSvg } from "./lib/regexplain";
import { md5, crc32, digest, hmac, b64url, fromB64url, utf8, b64, hex } from "./lib/hash";
import { km } from "./msg";
import { formatJsonLossless, relaxJsonSource } from "./lib/json-format";

const d = (x: Omit<KitTool, "family" | "input" | "live"> & Partial<Pick<KitTool, "input" | "live">>): KitTool =>
  ({ family: "developer", input: "text", live: true, ...x });

const JSON_SAMPLE = `{"name":"AllKit","tools":540,"local":true,"tags":["pdf","image"],"owner":{"country":"IN","since":2026},"rating":null}`;
const json = (s: string) => { try { return JSON.parse(s); } catch (e) { throw new Error(jsonProblem(e, s) ?? String(e)); } };
const pretty = (v: unknown, n = 2) => JSON.stringify(v, null, n);

// Reference tables that filter by what is typed.
const ref = (slugName: string, name: string, desc: string, head: string[], rows: string[][]) =>
  d({ slug: slugName, name, desc, sample: "", inputLabel: "Search", opts: [sel("in", "Search in", [["all", "Every column"], ...head.map((h, i) => [String(i), h] as [string, string])]), tog("exact", "Whole words only")], run: ({ text, o }) => {
    const terms = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hay = (r: string[]) => (o.in === "all" ? r.join(" ") : r[+o.in] ?? "").toLowerCase();
    const hit = (r: string[]) => terms.every((q) => (o.exact ? new RegExp(`(^|[^\\p{L}\\p{N}])${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u").test(hay(r)) : hay(r).includes(q)));
    const rows2 = terms.length ? rows.filter(hit) : rows;
    return { table: { head: head.map((h) => km(h)), rows: rows2 } };
  } });

// ---- small codecs ------------------------------------------------------
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const base32 = (b: Uint8Array) => { let bits = 0, val = 0, out = ""; for (const x of b) { val = (val << 8) | x; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += B32[(val << (5 - bits)) & 31]; return out.padEnd(Math.ceil(out.length / 8) * 8, "="); };
export const unbase32 = (s: string) => { const c = s.toUpperCase().replace(/=+$|\s/g, ""); let bits = 0, val = 0; const out: number[] = []; for (const ch of c) { const i = B32.indexOf(ch); if (i < 0) throw new Error(km("Not Base32: {ch}", { ch })); val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } } return new Uint8Array(out); };
const MORSE: Record<string, string> = { A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....", I: "..", J: ".---", K: "-.-", L: ".-..", M: "--", N: "-.", O: "---", P: ".--.", Q: "--.-", R: ".-.", S: "...", T: "-", U: "..-", V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..", 0: "-----", 1: ".----", 2: "..---", 3: "...--", 4: "....-", 5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----.", ".": ".-.-.-", ",": "--..--", "?": "..--..", "'": ".----.", "!": "-.-.--", "/": "-..-.", "(": "-.--.", ")": "-.--.-", "&": ".-...", ":": "---...", ";": "-.-.-.", "=": "-...-", "+": ".-.-.", "-": "-....-", _: "..--.-", '"': ".-..-.", $: "...-..-", "@": ".--.-." };
const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
// HTML's named entities: Latin-1 (U+00A0 to U+00FF in order), Greek, then common typography and maths.
const LATIN1 = "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml".split(" ");
const GREEK = "Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho _ Sigma Tau Upsilon Phi Chi Psi Omega".split(" ");
const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
  ...Object.fromEntries(LATIN1.map((n, i) => [n, String.fromCharCode(160 + i)])),
  ...Object.fromEntries(GREEK.flatMap((n, i) => (n === "_" ? [] /* U+03A2 is unassigned */ : [[n, String.fromCharCode(913 + i)], [n.toLowerCase(), String.fromCharCode(945 + i)]]))), sigmaf: "ς",
  OElig: "Œ", oelig: "œ", Scaron: "Š", scaron: "š", Yuml: "Ÿ", fnof: "ƒ", circ: "ˆ", tilde: "˜", ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009", zwnj: "\u200c", zwj: "\u200d", lrm: "\u200e", rlm: "\u200f",
  ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„", dagger: "†", Dagger: "‡", bull: "•", hellip: "…", permil: "‰", prime: "′", Prime: "″", lsaquo: "‹", rsaquo: "›", oline: "‾", euro: "€", trade: "™",
  larr: "←", uarr: "↑", rarr: "→", darr: "↓", harr: "↔", lArr: "⇐", rArr: "⇒", hArr: "⇔", forall: "∀", part: "∂", exist: "∃", empty: "∅", nabla: "∇", isin: "∈", notin: "∉", ni: "∋", prod: "∏", sum: "∑", minus: "−", lowast: "∗", radic: "√", prop: "∝", infin: "∞", ang: "∠", and: "∧", or: "∨", cap: "∩", cup: "∪", int: "∫", there4: "∴", sim: "∼", cong: "≅", asymp: "≈", ne: "≠", equiv: "≡", le: "≤", ge: "≥", sub: "⊂", sup: "⊃", sube: "⊆", supe: "⊇", oplus: "⊕", otimes: "⊗", perp: "⊥", sdot: "⋅", loz: "◊", spades: "♠", clubs: "♣", hearts: "♥", diams: "♦", check: "✓", star: "☆",
};
const decodeEntities = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
  if (e[0] !== "#") return NAMED[e] ?? m;
  const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : +e.slice(1);
  // As browsers do: 0, surrogates and anything past U+10FFFF become U+FFFD (fromCodePoint would throw).
  return String.fromCodePoint(n === 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff) ? 0xfffd : n);
});

// ---- formatters -----------------------------------------------------------
const SQL_KW = "select from where and or group by order having limit offset insert into values update set delete join left right inner outer full cross on as union all distinct case when then else end create table alter drop index primary key foreign references not null default returning with in is like between exists asc desc".split(" ");
export function formatSql(sql: string, upper = true, indent = "  ") {
  // Whitespace between tokens is dropped by the match itself, so strings keep theirs;
  // u.id, t.* and 1.5 stay one token.
  const toks = sql.match(/'(?:[^']|'')*'|"(?:[^"])*"|`[^`]*`|--[^\n]*|\d+\.\d+|\w+(?:\.(?:\w+|\*))*|[(),;*=<>!]+|\S/g) ?? [];
  const NL_BEFORE = new Set(["select", "from", "where", "group", "order", "having", "limit", "offset", "union", "insert", "values", "update", "set", "delete", "left", "right", "inner", "outer", "full", "cross", "join", "returning", "with"]);
  let out = "", depth = 0, prev = "";
  for (const t of toks) {
    const lw = t.toLowerCase();
    const word = SQL_KW.includes(lw) ? (upper ? t.toUpperCase() : lw) : t;
    const joinWord = lw === "join" && ["left", "right", "inner", "outer", "full", "cross"].includes(prev);
    const byWord = lw === "by" && ["group", "order"].includes(prev);
    if (NL_BEFORE.has(lw) && !joinWord && !byWord && !(lw === "outer" && ["left", "right", "full"].includes(prev))) out += `\n${indent.repeat(depth)}${word}`;
    else if (lw === "and" || lw === "or") out += `\n${indent.repeat(depth + 1)}${word}`;
    else if (t === ",") out += ",";
    else if (t === "(") { out += " ("; depth++; }
    else if (t === ")") { depth = Math.max(0, depth - 1); out += ")"; }
    else if (t === ";") out += ";\n";
    else if (t.startsWith("--")) out += ` ${t}\n${indent.repeat(depth)}`;
    else out += (out.endsWith("(") ? "" : " ") + word;
    if (t === "," && ["select", ","].includes(prev) === false) out += `\n${indent.repeat(depth + 1)}`;
    prev = t === "," ? prev : lw;
  }
  return out.replace(/^\s+/, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/ ,/g, ",").replace(/,\n\s+(\w)/g, (m) => m).trim();
}
export function formatXml(xml: string, indent = "  ") {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const err = xmlProblem(doc, xml);
  if (err) throw new Error(err);
  const walk = (n: Node, depth: number): string => {
    const pad = indent.repeat(depth);
    if (n.nodeType === 3) { const t = n.textContent?.trim(); return t ? pad + t.replace(/&/g, "&amp;").replace(/</g, "&lt;") : ""; }
    if (n.nodeType === 8) return `${pad}<!--${n.textContent}-->`;
    if (n.nodeType === 4) return `${pad}<![CDATA[${n.textContent}]]>`;
    if (n.nodeType === 7) return `${pad}<?${(n as ProcessingInstruction).target} ${(n as ProcessingInstruction).data}?>`;
    if (n.nodeType !== 1) return "";
    const el = n as Element;
    const attrs = Array.from(el.attributes).map((a) => ` ${a.name}="${a.value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;")}"`).join("");
    const kids = Array.from(el.childNodes).map((c) => walk(c, depth + 1)).filter(Boolean);
    if (!kids.length) return `${pad}<${el.tagName}${attrs}/>`;
    if (kids.length === 1 && el.childNodes.length === 1 && el.firstChild!.nodeType === 3) return `${pad}<${el.tagName}${attrs}>${kids[0].trim()}</${el.tagName}>`;
    return `${pad}<${el.tagName}${attrs}>\n${kids.join("\n")}\n${pad}</${el.tagName}>`;
  };
  const decl = xml.trim().startsWith("<?xml") ? xml.trim().match(/^<\?xml[^>]*\?>/)![0] + "\n" : "";
  return decl + Array.from(doc.childNodes).map((c) => walk(c, 0)).filter(Boolean).join("\n");
}
export function formatHtml(html: string, indent = "  ") {
  const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" "));
  const INLINE = new Set("a abbr b bdi bdo cite code data dfn em i kbd mark q s samp small span strong sub sup time u var".split(" "));
  const toks = html.replace(/>\s+</g, "><").match(/<!--[\s\S]*?-->|<\/?[^>]+>|[^<]+/g) ?? [];
  let depth = 0;
  const out: string[] = [];
  for (const t of toks) {
    const tag = t.match(/^<\/?([a-z0-9-]+)/i)?.[1]?.toLowerCase();
    if (t.startsWith("</")) { if (tag && !INLINE.has(tag)) depth = Math.max(0, depth - 1); out.push(indent.repeat(depth) + t); }
    else if (t.startsWith("<") && !t.startsWith("<!")) { out.push(indent.repeat(depth) + t); if (tag && !VOID.has(tag) && !t.endsWith("/>") && !INLINE.has(tag)) depth++; }
    else out.push(indent.repeat(depth) + t.trim());
  }
  return out.filter((l) => l.trim()).join("\n");
}
export const minifyHtml = (s: string) => s.replace(/<!--(?!\[if)[\s\S]*?-->/g, "").replace(/>\s+</g, "><").replace(/\s{2,}/g, " ").trim();
export function formatCss(css: string, indent = "  ") {
  return css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/\n/g, "\u0000")).replace(/\s+/g, " ")
    .replace(/\s*{\s*/g, " {\n").replace(/\s*;\s*/g, ";\n").replace(/\s*}\s*/g, "\n}\n\n").replace(/,\s*(?![^(]*\))/g, ", ")
    .split("\n").reduce<{ d: number; out: string[] }>((a, l) => { const t = l.trim(); if (!t) { if (a.out.at(-1) !== "") a.out.push(""); return a; } if (t.startsWith("}")) a.d = Math.max(0, a.d - 1); a.out.push(indent.repeat(a.d) + (t.endsWith("{") ? t /* a selector: a:hover stays as written */ : t.replace(/:\s*/, ": ").replace(/: \/\//, "://"))); if (t.endsWith("{")) a.d++; return a; }, { d: 0, out: [] })
    .out.join("\n").replace(/\u0000/g, "\n").trim() + "\n";
}
// keep: /*! licence */ comments stay (as other minifiers keep them); short: #ffffff → #fff and 0px → 0.
export const minifyCss = (s: string, { keep = false, short = false } = {}) => {
  const kept: string[] = [], stash = (m: string) => `\u0000${kept.push(m) - 1}\u0000`;
  // Strings and url(…) are kept as written, so their spaces and #s survive.
  let out = s.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\burl\([^)]*\)|\/\*[\s\S]*?\*\//g, (m) => (m.startsWith("/*") ? (keep && m.startsWith("/*!") ? stash(m) : "") : stash(m)));
  out = minifyCss0(out);
  if (short) out = out.replace(/#([\da-f])\1([\da-f])\2([\da-f])\3\b/gi, "#$1$2$3").replace(/(^|[\s:(,])(-?)0(?:\.0+)?(?:px|em|rem|pt|cm|mm|in|pc|ex|ch|vw|vh|vmin|vmax)(?=[\s;,)}!]|$)/g, "$1$20").replace(/(^|[\s:(,])(-?)0+\.(\d)/g, "$1$2.$3");
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[+i]);
};
const minifyCss0 = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").replace(/\s*([{}:;,>~])\s*/g, "$1") /* not "+": calc(1px + 2px) needs its spaces */.replace(/;}/g, "}").trim();
// Strings and template literals are kept as written, so "//" or "/*" inside them survive.
export const minifyJs = (s: string, licence = false) => {
  const keep: string[] = [];
  const out = s.replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|(?<![:\\])\/\/[^\n]*/g, (m) => /^['"`]/.test(m) || (licence && m.startsWith("/*!")) ? `\u0000${keep.push(m) - 1}\u0000` : "");
  return out.replace(/\n\s*/g, "\n").replace(/[ \t]{2,}/g, " ").trim().replace(/\u0000(\d+)\u0000/g, (_, i) => keep[+i]);
};

// ---- JSON helpers --------------------------------------------------------
export function flatten(v: unknown, prefix = "", out: Record<string, unknown> = {}, sep = ".") {
  if (v && typeof v === "object" && (Array.isArray(v) ? v.length : Object.keys(v).length)) {
    for (const [k, x] of Object.entries(v as object)) flatten(x, prefix ? `${prefix}${Array.isArray(v) ? `[${k}]` : sep + k}` : Array.isArray(v) ? `[${k}]` : k, out, sep);
  } else out[prefix] = v;
  return out;
}
export function unflatten(o: Record<string, unknown>, sep = ".") {
  const root: Record<string, unknown> = {};
  for (const [path, v] of Object.entries(o)) {
    const keys = path.replace(/\[(\d+)\]/g, `${sep}$1`).split(sep).filter(Boolean);
    let cur: Record<string, unknown> = root;
    keys.forEach((k, i) => {
      if (i === keys.length - 1) cur[k] = v;
      else cur = (cur[k] ??= /^\d+$/.test(keys[i + 1]) ? [] : {}) as Record<string, unknown>;
    });
  }
  return root;
}
export const sortKeys = (v: unknown): unknown => Array.isArray(v) ? v.map(sortKeys) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])])) : v;
export function toTypeScript(v: unknown, name = "Root") {
  const out: string[] = [];
  const pascal = (s: string) => caseOf(s, "pascal") || "Item";
  const typeOf = (x: unknown, key: string): string => {
    if (x === null) return "null";
    if (Array.isArray(x)) {
      const ts = [...new Set(x.map((y) => typeOf(y, key.replace(/s$/, ""))))];
      return ts.length === 0 ? "unknown[]" : ts.length === 1 ? `${ts[0]}[]` : `(${ts.join(" | ")})[]`;
    }
    if (typeof x === "object") return iface(x as Record<string, unknown>, pascal(key));
    return typeof x;
  };
  // Same key, different shape (user.address vs company.address): Address and Address2, not one shared name.
  const bodies = new Map<string, string>();
  const iface = (o: Record<string, unknown>, n: string): string => {
    const body = Object.entries(o).map(([k, x]) => `  ${/^[a-z_$][\w$]*$/i.test(k) ? k : JSON.stringify(k)}${x === null ? "?" : ""}: ${typeOf(x, k)};`).join("\n");
    for (let i = 1; ; i++) {
      const name = i > 1 ? `${n}${i}` : n, had = bodies.get(name);
      if (had === body) return name;
      if (had === undefined) { bodies.set(name, body); out.push(`export interface ${name} {\n${body}\n}`); return name; }
    }
  };
  // An array at the top names its items RootItem, so "type Root = Root[]" can't happen.
  const top = typeOf(v, Array.isArray(v) ? `${name}Item` : name);
  if (!(v && typeof v === "object" && !Array.isArray(v))) out.push(`export type ${name} = ${top};`);
  return out.reverse().join("\n\n");
}
function jsonPath(v: unknown, path: string): unknown[] {
  // "$.a" and "$..a": keep the dots after "$" so ".." (any depth) survives.
  const parts = path.replace(/^\$/, "").match(/\.\.|[^.[\]]+|\[[^\]]*\]/g) ?? [];
  let cur: unknown[] = [v];
  let deep = false;
  const all = (x: unknown): unknown[] => (x && typeof x === "object" ? [x, ...Object.values(x).flatMap(all)] : [x]);
  for (const p of parts) {
    if (p === "..") { deep = true; continue; }
    const key = p.startsWith("[") ? p.slice(1, -1).replace(/^['"]|['"]$/g, "") : p;
    const pool = deep ? cur.flatMap(all) : cur;
    deep = false;
    cur = pool.flatMap((x) => {
      if (!x || typeof x !== "object") return [];
      if (key === "*") return Object.values(x);
      const sl = key.match(/^(-?\d*):(-?\d*)$/);
      if (sl && Array.isArray(x)) return x.slice(sl[1] ? +sl[1] : 0, sl[2] ? +sl[2] : undefined);
      const f = key.match(/^\?\(@\.(\w+)\s*(==|!=|>=|<=|>|<)\s*(.+)\)$/);
      if (f) { const rhs = JSON.parse(f[3].replace(/'/g, '"')); return Object.values(x).filter((y) => { const l = (y as Record<string, unknown>)?.[f[1]] as number; return f[2] === "==" ? l === rhs : f[2] === "!=" ? l !== rhs : f[2] === ">" ? l > rhs : f[2] === "<" ? l < rhs : f[2] === ">=" ? l >= rhs : l <= rhs; }); }
      if (Array.isArray(x) && /^-?\d+$/.test(key)) { const i = +key; const y = x[i < 0 ? x.length + i : i]; return y === undefined ? [] : [y]; }
      return key in (x as object) ? [(x as Record<string, unknown>)[key]] : [];
    });
  }
  return cur;
}

// ---- network ----------------------------------------------------------------
const ip2n = (ip: string) => { const p = ip.trim().split(".").map(Number); if (p.length !== 4 || p.some((x) => !(x >= 0 && x <= 255) || !Number.isInteger(x))) throw new Error(km("Not an IPv4 address: {ip}", { ip })); return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0; };
const n2ip = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
const maskOf = (bits: number) => (bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0);
function subnet(cidr: string) {
  const [ip, b] = cidr.trim().split("/");
  const bits = b === undefined ? 24 : +b;
  if (!(bits >= 0 && bits <= 32)) throw new Error(km("Prefix must be 0 to 32"));
  const n = ip2n(ip), m = maskOf(bits), net = (n & m) >>> 0, bc = (net | ~m) >>> 0;
  const size = 2 ** (32 - bits);
  return { bits, net, bc, m, size, first: bits >= 31 ? net : net + 1, last: bits >= 31 ? bc : bc - 1, hosts: bits >= 31 ? size : size - 2, n };
}
function rangeToCidrs(a: number, b: number) {
  const out: string[] = [];
  while (a <= b) {
    let size = 32;
    while (size > 0) { const m = maskOf(size - 1); if ((a & m) >>> 0 !== a || a + 2 ** (32 - size + 1) - 1 > b) break; size--; }
    out.push(`${n2ip(a)}/${size}`);
    a += 2 ** (32 - size);
  }
  return out;
}
function expandV6(ip: string) {
  let s = ip.trim().toLowerCase().split("%")[0];
  if (s.includes(".")) { const v4 = s.slice(s.lastIndexOf(":") + 1); const n = ip2n(v4); s = s.slice(0, s.lastIndexOf(":") + 1) + ((n >>> 16).toString(16)) + ":" + ((n & 0xffff).toString(16)); }
  const [h, t] = s.split("::");
  const head = h ? h.split(":") : [], tail = t !== undefined ? (t ? t.split(":") : []) : [];
  const groups = t !== undefined ? [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail] : head;
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) throw new Error(km("Not a valid IPv6 address"));
  return groups.map((g) => g.padStart(4, "0"));
}
const compressV6 = (g: string[]) => {
  const s = g.map((x) => x.replace(/^0+(?=.)/, ""));
  let best = [-1, 0], cur = [-1, 0];
  s.forEach((x, i) => { if (x === "0") { if (cur[0] < 0) cur = [i, 0]; cur[1]++; if (cur[1] > best[1]) best = [...cur]; } else cur = [-1, 0]; });
  if (best[1] < 2) return s.join(":");
  return `${s.slice(0, best[0]).join(":")}::${s.slice(best[0] + best[1]).join(":")}`;
};

// ---- cron -----------------------------------------------------------------
const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function cronField(f: string, min: number, max: number, names?: string[]) {
  const set = new Set<number>();
  for (const part of f.split(",")) {
    const [range, stepS] = part.split("/");
    const step = stepS ? +stepS : 1;
    const [a, b0] = range === "*" ? [min, max] : range.split("-").map((x) => { const i = names?.findIndex((n) => n.slice(0, 3).toLowerCase() === x.toLowerCase()) ?? -1; return i >= 0 ? i + (min === 1 ? 1 : 0) : +x; });
    const b = b0 === undefined ? (stepS ? max : a) : b0;
    if (![a, b, step].every(Number.isFinite) || a < min || b > max) throw new Error(km("Bad field \"{field}\" (allowed {min}-{max})", { field: f, min, max }));
    // A step of 0 (or less, or a fraction) would never reach the end of the range.
    if (!Number.isInteger(step) || step < 1) throw new Error(km("Bad step in \"{field}\": it must be a whole number from 1", { field: f }));
    for (let i = a; i <= b; i += step) set.add(i === 7 && max === 7 ? 0 : i);
  }
  return set;
}
function cron(expr: string, count = 8, utc = false) {
  const macros: Record<string, string> = { "@yearly": "0 0 1 1 *", "@annually": "0 0 1 1 *", "@monthly": "0 0 1 * *", "@weekly": "0 0 * * 0", "@daily": "0 0 * * *", "@midnight": "0 0 * * *", "@hourly": "0 * * * *" };
  const f = (macros[expr.trim()] ?? expr).trim().split(/\s+/);
  if (f.length !== 5) throw new Error(km("A cron expression has 5 fields: minute hour day month weekday"));
  const [mi, h, dom, mon, dow] = [cronField(f[0], 0, 59), cronField(f[1], 0, 23), cronField(f[2], 1, 31), cronField(f[3], 1, 12, MON), cronField(f[4], 0, 7, DOW)];
  const months = [km("January"), km("February"), km("March"), km("April"), km("May"), km("June"), km("July"), km("August"), km("September"), km("October"), km("November"), km("December")];
  const days = [km("Sunday"), km("Monday"), km("Tuesday"), km("Wednesday"), km("Thursday"), km("Friday"), km("Saturday")];
  const every = (unit: string, n?: string) => n === undefined
    ? ({ minute: km("every minute"), hour: km("every hour"), day: km("every day"), month: km("every month") } as Record<string, string>)[unit] ?? km("every weekday")
    : unit === "minute" ? km("{n|one:every # minute|other:every # minutes}", { n }) : unit === "hour" ? km("{n|one:every # hour|other:every # hours}", { n }) : unit === "day" ? km("{n|one:every # day|other:every # days}", { n }) : unit === "month" ? km("{n|one:every # month|other:every # months}", { n }) : km("{n|one:every # weekday|other:every # weekdays}", { n });
  const desc = (field: string, set: Set<number>, unit: string, names?: string[]) => field === "*" ? every(unit) : field.startsWith("*/") ? every(unit, field.slice(2)) : [...set].map((x) => (names ? names[unit === "month" ? x - 1 : x] : x)).join(", ");
  const parts = { minute: desc(f[0], mi, "minute"), hour: desc(f[1], h, "hour"), day: f[2] === "*" ? km("every day") : km("day {days}", { days: desc(f[2], dom, "day") }), month: desc(f[3], mon, "month", months) };
  const text = f[4] === "*" ? km("At minute {minute}, hour {hour}, on {day} of {month}.", parts) : km("At minute {minute}, hour {hour}, on {day} of {month}, on {weekday}.", { ...parts, weekday: desc(f[4], dow, "weekday", days) });
  const next: string[] = [];
  const t = new Date();
  t.setSeconds(0, 0);
  t.setMinutes(t.getMinutes() + 1);
  const g = utc ? { d: () => t.getUTCDate(), w: () => t.getUTCDay(), mo: () => t.getUTCMonth(), h: () => t.getUTCHours(), mi: () => t.getUTCMinutes() } : { d: () => t.getDate(), w: () => t.getDay(), mo: () => t.getMonth(), h: () => t.getHours(), mi: () => t.getMinutes() };
  for (let guard = 0; next.length < count && guard < 2_000_000; guard++) {
    const domOk = dom.has(g.d()), dowOk = dow.has(g.w());
    const dayOk = f[2] === "*" || f[4] === "*" ? domOk && dowOk : domOk || dowOk;
    if (mon.has(g.mo() + 1) && dayOk && h.has(g.h()) && mi.has(g.mi())) next.push(utc ? t.toISOString().replace("T", " ").slice(0, 16) + " UTC" : t.toLocaleString());
    t.setMinutes(t.getMinutes() + 1);
  }
  return { text, next };
}

// ---- user agent -----------------------------------------------------------
function parseUA(ua: string) {
  const pick = (re: RegExp) => ua.match(re)?.[1];
  const browser = ua.includes("Edg/") ? `Edge ${pick(/Edg\/([\d.]+)/)}` : ua.includes("OPR/") ? `Opera ${pick(/OPR\/([\d.]+)/)}` : ua.includes("Firefox/") ? `Firefox ${pick(/Firefox\/([\d.]+)/)}` : ua.includes("SamsungBrowser") ? `Samsung Internet ${pick(/SamsungBrowser\/([\d.]+)/)}` : ua.includes("Chrome/") ? `Chrome ${pick(/Chrome\/([\d.]+)/)}` : ua.includes("Safari/") ? `Safari ${pick(/Version\/([\d.]+)/) ?? ""}` : km("Unknown");
  const os = /Windows NT 10/.test(ua) ? "Windows 10/11" : /Windows NT ([\d.]+)/.test(ua) ? `Windows NT ${pick(/Windows NT ([\d.]+)/)}` : /iPhone|iPad|iPod/.test(ua) ? `iOS ${pick(/OS ([\d_]+)/)?.replace(/_/g, ".") ?? ""}` : /Android ([\d.]+)/.test(ua) ? `Android ${pick(/Android ([\d.]+)/)}` : /Mac OS X ([\d_.]+)/.test(ua) ? `macOS ${pick(/Mac OS X ([\d_.]+)/)?.replace(/_/g, ".")}` : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : km("Unknown");
  const engine = /Gecko\/\d/.test(ua) && ua.includes("Firefox") ? "Gecko" : ua.includes("AppleWebKit") ? (ua.includes("Chrome") ? "Blink" : "WebKit") : km("Unknown");
  const device = /iPad|Tablet/.test(ua) ? km("Tablet") : /Mobi|iPhone|Android/.test(ua) ? km("Mobile") : /bot|crawl|spider|slurp/i.test(ua) ? km("Bot") : km("Desktop");
  return [[km("Browser"), browser], [km("Engine"), engine], [km("Operating system"), os], [km("Device"), device], [km("Bot"), /bot|crawl|spider|slurp|headless/i.test(ua) ? km("Yes") : km("No")]] as [string, string][];
}

// ---- JWT with keys --------------------------------------------------------------
const JWT_ALGS = ["HS256", "HS384", "HS512", "RS256", "RS384", "RS512", "PS256", "PS384", "PS512", "ES256", "ES384", "ES512", "EdDSA"];
const pemOf = (label: string, der: ArrayBuffer) => `-----BEGIN ${label}-----\n${b64(new Uint8Array(der)).replace(/(.{64})/g, "$1\n").replace(/\n$/, "")}\n-----END ${label}-----`;
// The WebCrypto algorithm for a JWS name, a PKCS#8 key read from PEM (or a new
// pair when none is given), and a signer that gives JWS bytes: ECDSA comes out
// of WebCrypto as r‖s already.
async function jwtSigner(alg: string, keyPem: string) {
  const bits = alg.slice(2), hash = `SHA-${bits}`;
  const curve = { 256: "P-256", 384: "P-384", 512: "P-521" }[bits as "256"];
  const algo: RsaHashedImportParams | EcKeyImportParams | { name: "Ed25519" } = alg === "EdDSA" ? { name: "Ed25519" }
    : alg.startsWith("ES") ? { name: "ECDSA", namedCurve: curve } : { name: alg.startsWith("PS") ? "RSA-PSS" : "RSASSA-PKCS1-v1_5", hash };
  const params = alg.startsWith("PS") ? { name: "RSA-PSS", saltLength: Number(bits) / 8 } : alg.startsWith("ES") ? { name: "ECDSA", hash } : { name: algo.name };
  let key: CryptoKey, made: { pub: string; priv: string } | null = null;
  const body = keyPem.replace(/-----(BEGIN|END)[^-]*-----/g, "").replace(/\s/g, "");
  try {
    if (body) {
      if (/BEGIN (RSA|EC) PRIVATE KEY/.test(keyPem)) throw new Error("pkcs1");
      key = await crypto.subtle.importKey("pkcs8", fromB64url(body), algo, false, ["sign"]);
    } else {
      const gen = algo.name === "Ed25519" || algo.name === "ECDSA" ? algo : { ...algo, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
      const kp = (await crypto.subtle.generateKey(gen as RsaHashedKeyGenParams, true, ["sign", "verify"])) as CryptoKeyPair;
      key = kp.privateKey;
      made = { pub: pemOf("PUBLIC KEY", await crypto.subtle.exportKey("spki", kp.publicKey)), priv: pemOf("PRIVATE KEY", await crypto.subtle.exportKey("pkcs8", kp.privateKey)) };
    }
  } catch (e) {
    if (e instanceof Error && e.message === "pkcs1") throw new Error(km("That key is in the older PKCS#1/SEC1 form. Convert it to PKCS#8 (BEGIN PRIVATE KEY), for example: openssl pkcs8 -topk8 -nocrypt -in key.pem"));
    if (alg === "EdDSA" && !body) throw new Error(km("This browser can't make Ed25519 keys yet; try ES256 or another browser."));
    throw new Error(alg.startsWith("ES") ? km("That private key doesn't fit {alg}: it needs a PKCS#8 EC key on {curve}.", { alg, curve: curve ?? "" }) : alg === "EdDSA" ? km("That private key doesn't fit {alg}: it needs a PKCS#8 Ed25519 key.", { alg }) : km("That private key doesn't fit {alg}: it needs a PKCS#8 RSA key.", { alg }));
  }
  return { made, sign: async (data: Uint8Array) => new Uint8Array(await crypto.subtle.sign(params, key, data as BufferSource)) };
}

// ---- curl -------------------------------------------------------------------
export type Req = { method: string; url: string; headers: [string, string][]; body?: string };
export function parseCurl(cmd: string): Req {
  // Split as a POSIX shell does: '…' is literal, "…" unescapes \" \\ \$ \`, and pieces join ('it'\''s' is it's).
  const args: string[] = [];
  let cur = "", has = false, q = "";
  const src = cmd.replace(/\\\r?\n/g, " ");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q === "'") { if (c === "'") q = ""; else cur += c; }
    else if (q === '"') { if (c === '"') q = ""; else if (c === "\\" && /["\\$`]/.test(src[i + 1] ?? "")) cur += src[++i]; else cur += c; }
    else if (/\s/.test(c)) { if (has) args.push(cur); cur = ""; has = false; }
    else { has = true; if (c === "'" || c === '"') q = c; else cur += c === "\\" && i + 1 < src.length ? src[++i] : c; }
  }
  if (has) args.push(cur);
  const r: Req = { method: "", url: "", headers: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "curl") continue;
    if (a === "-X" || a === "--request") r.method = args[++i].toUpperCase();
    else if (a === "-H" || a === "--header") { const h = args[++i]; const k = h.indexOf(":"); r.headers.push([h.slice(0, k).trim(), h.slice(k + 1).trim()]); }
    else if (/^(-d|--data|--data-raw|--data-binary|--data-ascii|--json)$/.test(a)) { r.body = args[++i]; if (a === "--json") r.headers.push(["Content-Type", "application/json"]); }
    else if (a === "-u" || a === "--user") r.headers.push(["Authorization", `Basic ${btoa(args[++i])}`]);
    else if (a === "-A" || a === "--user-agent") r.headers.push(["User-Agent", args[++i]]);
    else if (a === "-b" || a === "--cookie") r.headers.push(["Cookie", args[++i]]);
    else if (a === "--url") r.url = args[++i];
    else if (!a.startsWith("-") && !r.url) r.url = a;
  }
  r.method ||= r.body ? "POST" : "GET";
  return r;
}
const reqOpts = [sel("method", "Method", ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]), tx("url", "URL", "https://api.example.com/items?limit=10"), ta("headers", "Headers (one per line, Name: value)", "Accept: application/json\nAuthorization: Bearer TOKEN", 3), ta("body", "Body", "", 3)];
const reqFrom = (o: Record<string, unknown>): Req => ({ method: String(o.method), url: String(o.url), headers: lines(String(o.headers)).filter((l) => l.includes(":")).map((l) => { const k = l.indexOf(":"); return [l.slice(0, k).trim(), l.slice(k + 1).trim()]; }), body: String(o.body) || undefined });
const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
const gen = {
  curl: (r: Req) => [`curl${r.method !== "GET" ? ` -X ${r.method}` : ""} ${q(r.url)}`, ...r.headers.map(([k, v]) => `  -H ${q(`${k}: ${v}`)}`), ...(r.body ? [`  --data-raw ${q(r.body)}`] : [])].join(" \\\n"),
  fetch: (r: Req) => `const res = await fetch(${JSON.stringify(r.url)}, {\n  method: ${JSON.stringify(r.method)},${r.headers.length ? `\n  headers: {\n${r.headers.map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join("\n")}\n  },` : ""}${r.body ? `\n  body: ${isJson(r.body) ? `JSON.stringify(${r.body})` : JSON.stringify(r.body)},` : ""}\n});\nconst data = await res.json();`,
  axios: (r: Req) => `import axios from "axios";\n\nconst { data } = await axios({\n  method: ${JSON.stringify(r.method.toLowerCase())},\n  url: ${JSON.stringify(r.url)},${r.headers.length ? `\n  headers: {\n${r.headers.map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join("\n")}\n  },` : ""}${r.body ? `\n  data: ${isJson(r.body) ? r.body : JSON.stringify(r.body)},` : ""}\n});`,
  httpie: (r: Req) => `http ${r.method} ${q(r.url)} ${r.headers.map(([k, v]) => q(`${k}:${v}`)).join(" ")}${r.body ? ` <<< ${q(r.body)}` : ""}`.trim(),
  python: (r: Req) => `import requests\n\nres = requests.request(\n    ${JSON.stringify(r.method)},\n    ${JSON.stringify(r.url)},${r.headers.length ? `\n    headers={${r.headers.map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(", ")}},` : ""}${r.body ? `\n    ${isJson(r.body) ? `json=${r.body.replace(/\btrue\b/g, "True").replace(/\bfalse\b/g, "False").replace(/\bnull\b/g, "None")}` : `data=${JSON.stringify(r.body)}`},` : ""}\n)\nprint(res.json())`,
  php: (r: Req) => `<?php\n$ch = curl_init(${phpStr(r.url)});\ncurl_setopt_array($ch, [\n    CURLOPT_CUSTOMREQUEST => ${phpStr(r.method)},\n    CURLOPT_RETURNTRANSFER => true,${r.headers.length ? `\n    CURLOPT_HTTPHEADER => [\n${r.headers.map(([k, v]) => `        ${phpStr(`${k}: ${v}`)},`).join("\n")}\n    ],` : ""}${r.body ? `\n    CURLOPT_POSTFIELDS => ${phpStr(r.body)},` : ""}\n]);\n$response = curl_exec($ch);\ncurl_close($ch);`,
  go: (r: Req) => `package main\n\nimport (\n\t"fmt"\n\t"io"\n\t"net/http"${r.body ? `\n\t"strings"` : ""}\n)\n\nfunc main() {\n\treq, err := http.NewRequest(${JSON.stringify(r.method)}, ${JSON.stringify(r.url)}, ${r.body ? `strings.NewReader(${goStr(r.body)})` : "nil"})\n\tif err != nil {\n\t\tpanic(err)\n\t}\n${r.headers.map(([k, v]) => `\treq.Header.Set(${JSON.stringify(k)}, ${JSON.stringify(v)})\n`).join("")}\tres, err := http.DefaultClient.Do(req)\n\tif err != nil {\n\t\tpanic(err)\n\t}\n\tdefer res.Body.Close()\n\tbody, _ := io.ReadAll(res.Body)\n\tfmt.Println(string(body))\n}`,
  node: (r: Req) => `import https from "node:https";\n\nconst req = https.request(${JSON.stringify(r.url)}, {\n  method: ${JSON.stringify(r.method)},${r.headers.length ? `\n  headers: {\n${r.headers.map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join("\n")}\n  },` : ""}\n}, (res) => {\n  let data = "";\n  res.on("data", (chunk) => (data += chunk));\n  res.on("end", () => console.log(res.statusCode, data));\n});\nreq.on("error", console.error);${r.body ? `\nreq.write(${JSON.stringify(r.body)});` : ""}\nreq.end();`,
  wget: (r: Req) => `wget --method=${r.method} ${r.headers.map(([k, v]) => `--header=${q(`${k}: ${v}`)}`).join(" ")}${r.body ? ` --body-data=${q(r.body)}` : ""} -O - ${q(r.url)}`,
};
// PHP single-quoted and Go raw strings, falling back to escaped forms when the text holds the quote.
const phpStr = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
const goStr = (s: string) => (s.includes("`") ? JSON.stringify(s) : `\`${s}\``);
const isJson = (s: string) => { try { JSON.parse(s); return /^\s*[{[]/.test(s); } catch { return false; } };

// ---- references -----------------------------------------------------------
const HTTP: string[][] = [["100", "Continue"], ["101", "Switching Protocols"], ["102", "Processing"], ["103", "Early Hints"], ["200", "OK"], ["201", "Created"], ["202", "Accepted"], ["203", "Non-Authoritative Information"], ["204", "No Content"], ["205", "Reset Content"], ["206", "Partial Content"], ["207", "Multi-Status"], ["208", "Already Reported"], ["226", "IM Used"], ["300", "Multiple Choices"], ["301", "Moved Permanently"], ["302", "Found"], ["303", "See Other"], ["304", "Not Modified"], ["307", "Temporary Redirect"], ["308", "Permanent Redirect"], ["400", "Bad Request"], ["401", "Unauthorized"], ["402", "Payment Required"], ["403", "Forbidden"], ["404", "Not Found"], ["405", "Method Not Allowed"], ["406", "Not Acceptable"], ["407", "Proxy Authentication Required"], ["408", "Request Timeout"], ["409", "Conflict"], ["410", "Gone"], ["411", "Length Required"], ["412", "Precondition Failed"], ["413", "Content Too Large"], ["414", "URI Too Long"], ["415", "Unsupported Media Type"], ["416", "Range Not Satisfiable"], ["417", "Expectation Failed"], ["418", "I'm a teapot"], ["421", "Misdirected Request"], ["422", "Unprocessable Content"], ["423", "Locked"], ["424", "Failed Dependency"], ["425", "Too Early"], ["426", "Upgrade Required"], ["428", "Precondition Required"], ["429", "Too Many Requests"], ["431", "Request Header Fields Too Large"], ["451", "Unavailable For Legal Reasons"], ["500", "Internal Server Error"], ["501", "Not Implemented"], ["502", "Bad Gateway"], ["503", "Service Unavailable"], ["504", "Gateway Timeout"], ["505", "HTTP Version Not Supported"], ["506", "Variant Also Negotiates"], ["507", "Insufficient Storage"], ["508", "Loop Detected"], ["510", "Not Extended"], ["511", "Network Authentication Required"]];
const HTTP_CLASS = (c: string) => ({ 1: km("Informational"), 2: km("Success"), 3: km("Redirection"), 4: km("Client error"), 5: km("Server error") })[c[0] as "1"] ?? "";
export const MIME: [string, string][] = [["aac", "audio/aac"], ["apng", "image/apng"], ["avif", "image/avif"], ["avi", "video/x-msvideo"], ["bin", "application/octet-stream"], ["bmp", "image/bmp"], ["bz2", "application/x-bzip2"], ["css", "text/css"], ["csv", "text/csv"], ["doc", "application/msword"], ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"], ["epub", "application/epub+zip"], ["flac", "audio/flac"], ["gif", "image/gif"], ["gz", "application/gzip"], ["heic", "image/heic"], ["htm", "text/html"], ["html", "text/html"], ["ico", "image/vnd.microsoft.icon"], ["ics", "text/calendar"], ["jar", "application/java-archive"], ["jpeg", "image/jpeg"], ["jpg", "image/jpeg"], ["js", "text/javascript"], ["json", "application/json"], ["jsonld", "application/ld+json"], ["m4a", "audio/mp4"], ["md", "text/markdown"], ["mid", "audio/midi"], ["mjs", "text/javascript"], ["mkv", "video/x-matroska"], ["mov", "video/quicktime"], ["mp3", "audio/mpeg"], ["mp4", "video/mp4"], ["mpeg", "video/mpeg"], ["odp", "application/vnd.oasis.opendocument.presentation"], ["ods", "application/vnd.oasis.opendocument.spreadsheet"], ["odt", "application/vnd.oasis.opendocument.text"], ["oga", "audio/ogg"], ["ogv", "video/ogg"], ["opus", "audio/opus"], ["otf", "font/otf"], ["pdf", "application/pdf"], ["png", "image/png"], ["ppt", "application/vnd.ms-powerpoint"], ["pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"], ["rar", "application/vnd.rar"], ["rtf", "application/rtf"], ["sh", "application/x-sh"], ["svg", "image/svg+xml"], ["tar", "application/x-tar"], ["tif", "image/tiff"], ["tiff", "image/tiff"], ["ts", "video/mp2t"], ["ttf", "font/ttf"], ["txt", "text/plain"], ["wasm", "application/wasm"], ["wav", "audio/wav"], ["weba", "audio/webm"], ["webm", "video/webm"], ["webmanifest", "application/manifest+json"], ["webp", "image/webp"], ["woff", "font/woff"], ["woff2", "font/woff2"], ["xhtml", "application/xhtml+xml"], ["xls", "application/vnd.ms-excel"], ["xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], ["xml", "application/xml"], ["yaml", "application/yaml"], ["zip", "application/zip"], ["7z", "application/x-7z-compressed"]];
const HEADERS: string[][] = [["Accept", "Request", "Media types the client can handle"], ["Accept-Encoding", "Request", "Compression the client supports (gzip, br, zstd)"], ["Accept-Language", "Request", "Preferred languages"], ["Authorization", "Request", "Credentials, e.g. Bearer token or Basic"], ["Cache-Control", "Both", "Caching rules: max-age, no-store, private"], ["Connection", "Both", "Keep the connection open or close it"], ["Content-Disposition", "Response", "Show inline or download as a file"], ["Content-Encoding", "Both", "Compression applied to the body"], ["Content-Length", "Both", "Body size in bytes"], ["Content-Security-Policy", "Response", "Which sources a page may load"], ["Content-Type", "Both", "Media type of the body"], ["Cookie", "Request", "Cookies sent to the server"], ["Cross-Origin-Embedder-Policy", "Response", "Require CORP/CORS for embedded resources"], ["Cross-Origin-Opener-Policy", "Response", "Isolate the browsing context"], ["Date", "Response", "When the message was sent"], ["ETag", "Response", "Version identifier of the resource"], ["Expires", "Response", "When the response goes stale"], ["Host", "Request", "Domain and port of the server"], ["If-Modified-Since", "Request", "Send only if changed since this date"], ["If-None-Match", "Request", "Send only if the ETag differs"], ["Last-Modified", "Response", "When the resource last changed"], ["Location", "Response", "Where to redirect"], ["Origin", "Request", "Where a cross-origin request comes from"], ["Permissions-Policy", "Response", "Which browser features a page may use"], ["Range", "Request", "Ask for part of a resource"], ["Referer", "Request", "The page that linked here"], ["Referrer-Policy", "Response", "How much referrer to send"], ["Retry-After", "Response", "How long to wait before retrying"], ["Server", "Response", "Server software"], ["Set-Cookie", "Response", "Store a cookie"], ["Strict-Transport-Security", "Response", "Always use HTTPS"], ["Transfer-Encoding", "Both", "chunked and friends"], ["User-Agent", "Request", "Client software"], ["Vary", "Response", "Which request headers change the response"], ["WWW-Authenticate", "Response", "How to authenticate"], ["X-Content-Type-Options", "Response", "nosniff: trust Content-Type"], ["X-Frame-Options", "Response", "Allow framing or not"], ["Access-Control-Allow-Origin", "Response", "Origins allowed by CORS"], ["Access-Control-Allow-Methods", "Response", "Methods allowed by CORS"], ["Access-Control-Allow-Headers", "Response", "Headers allowed by CORS"]];
const GIT: string[][] = [["git init", "Start a repository here"], ["git clone <url>", "Copy a repository"], ["git status", "What changed"], ["git add -p", "Stage changes piece by piece"], ["git commit -m \"msg\"", "Record staged changes"], ["git commit --amend", "Change the last commit"], ["git log --oneline --graph", "Compact history"], ["git diff --staged", "What will be committed"], ["git switch -c <branch>", "Create and switch to a branch"], ["git switch <branch>", "Switch branch"], ["git branch -d <branch>", "Delete a merged branch"], ["git merge <branch>", "Merge a branch into this one"], ["git rebase <branch>", "Replay commits on top of a branch"], ["git rebase -i HEAD~3", "Edit the last three commits"], ["git cherry-pick <sha>", "Copy one commit here"], ["git stash push -m \"msg\"", "Set changes aside"], ["git stash pop", "Bring them back"], ["git reset --soft HEAD~1", "Undo the last commit, keep changes staged"], ["git reset --hard <sha>", "Discard everything after a commit"], ["git restore <file>", "Discard changes in a file"], ["git revert <sha>", "Undo a commit with a new one"], ["git fetch --prune", "Update remote branches"], ["git pull --rebase", "Pull and rebase local commits"], ["git push -u origin <branch>", "Push and track a branch"], ["git push --force-with-lease", "Force-push safely"], ["git tag -a v1.0 -m \"msg\"", "Annotated tag"], ["git blame <file>", "Who changed each line"], ["git bisect start", "Find the commit that broke something"], ["git reflog", "Every place HEAD has been"], ["git worktree add ../dir <branch>", "Check out a branch in another folder"], ["git clean -fdn", "Preview deleting untracked files"], ["git remote -v", "List remotes"], ["git config --global user.name \"Name\"", "Set your name"], ["git shortlog -sn", "Commits per author"]];
const REGEXES: string[][] = [["Email", "^[\\w.+-]+@[\\w-]+(\\.[\\w-]+)+$"], ["URL", "^https?:\\/\\/[^\\s/$.?#].[^\\s]*$"], ["IPv4", "^((25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(25[0-5]|2[0-4]\\d|1?\\d?\\d)$"], ["IPv6 (simple)", "^([0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}$"], ["Date YYYY-MM-DD", "^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$"], ["Time HH:MM (24h)", "^([01]\\d|2[0-3]):[0-5]\\d$"], ["Hex colour", "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$"], ["UUID", "^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"], ["Slug", "^[a-z0-9]+(?:-[a-z0-9]+)*$"], ["Username (3-16)", "^[a-zA-Z0-9_-]{3,16}$"], ["Strong password", "^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[^\\w\\s]).{12,}$"], ["Phone (E.164)", "^\\+[1-9]\\d{1,14}$"], ["Indian PIN code", "^[1-9]\\d{5}$"], ["US ZIP", "^\\d{5}(-\\d{4})?$"], ["UK postcode", "^[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2}$"], ["Credit card (digits)", "^\\d{13,19}$"], ["Semantic version", "^\\d+\\.\\d+\\.\\d+(?:-[\\w.-]+)?(?:\\+[\\w.-]+)?$"], ["HTML tag", "<\\/?[a-z][\\s\\S]*?>"], ["Hashtag", "#[\\p{L}\\p{N}_]+"], ["Mention", "@[\\w.]+"], ["Whitespace at line end", "[ \\t]+$"], ["Duplicate word", "\\b(\\w+)\\s+\\1\\b"], ["Number (with decimals)", "^-?\\d+(\\.\\d+)?$"], ["Base64", "^[A-Za-z0-9+/]+={0,2}$"], ["JWT", "^[\\w-]+\\.[\\w-]+\\.[\\w-]*$"], ["MAC address", "^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$"], ["GSTIN (India)", "^\\d{2}[A-Z]{5}\\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$"], ["PAN (India)", "^[A-Z]{5}\\d{4}[A-Z]$"]];
const GITIGNORE: Record<string, string> = {
  node: "node_modules/\nnpm-debug.log*\nyarn-error.log*\n.pnpm-store/\ndist/\nbuild/\n.next/\nout/\ncoverage/\n.env\n.env.*\n!.env.example",
  python: "__pycache__/\n*.py[cod]\n.venv/\nvenv/\n.env\n*.egg-info/\ndist/\nbuild/\n.pytest_cache/\n.mypy_cache/\n.ipynb_checkpoints/",
  java: "*.class\n*.jar\n*.war\ntarget/\n.gradle/\nbuild/\nout/",
  go: "bin/\n*.exe\n*.test\n*.out\nvendor/",
  rust: "target/\nCargo.lock\n**/*.rs.bk",
  macos: ".DS_Store\n.AppleDouble\n.LSOverride\n._*",
  windows: "Thumbs.db\nehthumbs.db\nDesktop.ini\n$RECYCLE.BIN/",
  linux: "*~\n.directory\n.Trash-*",
  vscode: ".vscode/*\n!.vscode/settings.json\n!.vscode/extensions.json",
  jetbrains: ".idea/\n*.iml",
  logs: "logs/\n*.log",
  terraform: ".terraform/\n*.tfstate\n*.tfstate.*\n*.tfvars",
};

// ---- mock data ------------------------------------------------------------
const FIRST = "Aarav Ananya Liam Olivia Noah Emma Mateo Sofia Yuki Hana Arjun Priya Lucas Mia Omar Layla Kenji Aisha Leo Zara Ethan Chloe Ravi Meera Diego Lucia Ivan Elena Tariq Nora".split(" ");
const LAST = "Singh Sharma Smith Garcia Kim Tanaka Müller Rossi Silva Khan Patel Nguyen Brown Lopez Ivanova Haddad Okafor Chen Wang Mehta Dubois Novak Jensen Costa".split(" ");
const CITIES = "Mumbai,Delhi,Bengaluru,Paris,Berlin,Tokyo,Lagos,São Paulo,Toronto,Sydney,Madrid,Seoul,Cairo,Dubai,Austin,Oslo".split(","); // commas: "São Paulo" is one city
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const mockRow = (fields: string[], i: number) => {
  const f = pick(FIRST), l = pick(LAST);
  const all: Record<string, string | number | boolean> = {
    id: i + 1, uuid: crypto.randomUUID(), firstName: f, lastName: l, name: `${f} ${l}`, email: `${f}.${l}${Math.floor(Math.random() * 90 + 10)}@example.com`.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, ""),
    phone: `+1 555 ${String(Math.floor(Math.random() * 900 + 100))} ${String(Math.floor(Math.random() * 9000 + 1000))}`, city: pick(CITIES), age: Math.floor(Math.random() * 60 + 18),
    company: `${pick(LAST)} ${pick(["Labs", "Studio", "Group", "Systems", "& Co"])}`, active: Math.random() > 0.3, score: Math.round(Math.random() * 1000) / 10,
    date: new Date(Date.now() - Math.random() * 3e10).toISOString().slice(0, 10), price: Math.round(Math.random() * 50000) / 100, url: `https://example.com/${slug(`${f} ${l}`)}`,
  };
  return Object.fromEntries(fields.map((k) => [k, all[k] ?? null]));
};
const MOCK_FIELDS = "id,name,email,city,age,active";

const sqlVal = (v: unknown) => v === null || v === undefined || v === "" ? "NULL" : typeof v === "number" || (typeof v === "string" && /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v)) /* "02134" keeps its leading zero as text */ ? String(v) : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : `'${String(typeof v === "object" ? JSON.stringify(v) : v).replace(/'/g, "''")}'`;
const sqlId = (s: string) => /^[a-z_][a-z0-9_]*$/i.test(s) ? s : `"${s.replace(/"/g, '""')}"`;
const inserts = (table: string, cols: string[], rows: unknown[][], batch: boolean) =>
  batch ? `INSERT INTO ${sqlId(table)} (${cols.map(sqlId).join(", ")}) VALUES\n${rows.map((r) => `  (${r.map(sqlVal).join(", ")})`).join(",\n")};` : rows.map((r) => `INSERT INTO ${sqlId(table)} (${cols.map(sqlId).join(", ")}) VALUES (${r.map(sqlVal).join(", ")});`).join("\n");

const semver = (s: string) => { const m = s.trim().replace(/^v/, "").match(/^(\d+)\.(\d+)\.(\d+)(?:-([\w.-]+))?(?:\+([\w.-]+))?$/); if (!m) throw new Error(km("Not a semantic version: {v}", { v: s })); return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ?? "", build: m[5] ?? "" }; };
const cmpSemver = (a: string, b: string) => { const x = semver(a), y = semver(b); for (const k of ["major", "minor", "patch"] as const) if (x[k] !== y[k]) return x[k] - y[k]; if (x.pre === y.pre) return 0; if (!x.pre) return 1; if (!y.pre) return -1; return x.pre.localeCompare(y.pre, undefined, { numeric: true }); };
const satisfies = (v: string, range: string): boolean => range.split("||").some((alt) => alt.trim().split(/\s+/).every((c) => {
  if (!c || c === "*" || c === "x") return true;
  const m = c.match(/^(\^|~|>=|<=|>|<|=)?v?(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?(-[\w.-]+)?$/);
  if (!m) throw new Error(km("Bad range: {range}", { range: c }));
  const [, op = "=", M, mi, p, pre = ""] = m;
  const base = `${M}.${mi && !/[x*]/.test(mi) ? mi : 0}.${p && !/[x*]/.test(p) ? p : 0}${pre}`;
  const d = cmpSemver(v, base);
  if (op === "^") return d >= 0 && (+M > 0 ? semver(v).major === +M : semver(v).minor === +(mi ?? 0));
  if (op === "~") return d >= 0 && semver(v).major === +M && (mi === undefined || /[x*]/.test(mi) || semver(v).minor === +mi);
  if (op === "=" && (!mi || /[x*]/.test(mi) || !p || /[x*]/.test(p))) return semver(v).major === +M && (!mi || /[x*]/.test(mi) || semver(v).minor === +mi);
  return { ">=": d >= 0, "<=": d <= 0, ">": d > 0, "<": d < 0, "=": d === 0 }[op as ">="];
}));

// JWT Decoder and Token Inspector (security) share this: the header and
// claims, when it was issued and runs out, warnings worth a second look, and
// the signature checked with a shared secret (HS) or a public key as PEM, a
// JWK or a JWKS (RS, PS, ES, EdDSA).
export const jwtOpts = () => [{ ...ta("secret", "Secret or public key (optional, to check the signature)", "", 3), help: "HS256/384/512: the shared secret. RS, PS, ES or EdDSA: the public key (BEGIN PUBLIC KEY), a JWK or a JWKS. Nothing leaves this device." }, tog("b64", "The secret is Base64-encoded")];
const ago = (sec: number) => { const a = Math.abs(sec), v = a < 120 ? `${fmt(a, 0)} s` : a < 7200 ? km("{n} min", { n: fmt(a / 60, 1) }) : a < 172800 ? `${fmt(a / 3600, 1)} h` : km("{n} days", { n: fmt(a / 86400, 1) }); return sec < 0 ? km("in {t}", { t: v }) : km("{t} ago", { t: v }); };
async function jwtVerify(alg: string, kid: string | undefined, keyText: string, b64: boolean, data: Uint8Array, sig: Uint8Array): Promise<string> {
  if (/^HS(256|384|512)$/.test(alg)) {
    let raw: Uint8Array;
    try { raw = b64 ? fromB64url(keyText.trim().replace(/\s/g, "").replace(/=+$/, "")) : utf8(keyText); } catch { return km("That secret isn't Base64."); }
    const want = await hmac(`SHA-${alg.slice(2)}` as "SHA-256", raw, data);
    return want.length === sig.length && want.every((v, i) => v === sig[i]) ? km("Valid ✓") : km("Does not match");
  }
  if (!/^(RS|PS|ES)(256|384|512)$|^EdDSA$/.test(alg)) return alg ? km("Can't check {alg}", { alg }) : km("Can't check an unknown algorithm");
  const bits = alg.slice(2), hash = `SHA-${bits}`, curve = { 256: "P-256", 384: "P-384", 512: "P-521" }[bits as "256"];
  const algo = alg === "EdDSA" ? { name: "Ed25519" } : alg.startsWith("ES") ? { name: "ECDSA", namedCurve: curve } : { name: alg.startsWith("PS") ? "RSA-PSS" : "RSASSA-PKCS1-v1_5", hash };
  const params = alg.startsWith("PS") ? { name: "RSA-PSS", saltLength: Number(bits) / 8 } : alg.startsWith("ES") ? { name: "ECDSA", hash } : { name: algo.name };
  const t = keyText.trim();
  if (/BEGIN CERTIFICATE/.test(t)) return km("Paste the public key (BEGIN PUBLIC KEY), not the certificate: openssl x509 -pubkey -noout -in cert.pem");
  if (/BEGIN RSA PUBLIC KEY/.test(t)) return km("That key is in the older PKCS#1 form; convert it: openssl rsa -RSAPublicKey_in -pubout -in key.pem");
  if (/PRIVATE KEY/.test(t)) return km("That's a private key: paste the public one (keep the private key to yourself).");
  let key: CryptoKey;
  try {
    if (t.startsWith("{")) {
      const j = JSON.parse(t) as JsonWebKey & { keys?: (JsonWebKey & { kid?: string })[] };
      const k = j.keys ? j.keys.find((x) => x.kid === kid) ?? (j.keys.length === 1 ? j.keys[0] : undefined) : j;
      if (!k) return km("No key in that JWKS has kid \"{kid}\"", { kid: kid ?? "" });
      // The public parts only: a private JWK pasted by mistake still checks, and its alg/use can't clash.
      const pub = Object.fromEntries(Object.entries(k).filter(([n]) => ["kty", "n", "e", "crv", "x", "y"].includes(n))) as JsonWebKey;
      key = await crypto.subtle.importKey("jwk", pub, algo as RsaHashedImportParams, false, ["verify"]);
    } else key = await crypto.subtle.importKey("spki", fromB64url(t.replace(/-----(BEGIN|END)[^-]*-----/g, "").replace(/\s/g, "")), algo as RsaHashedImportParams, false, ["verify"]);
  } catch {
    return alg.startsWith("ES") ? km("That key doesn't fit {alg}: it needs an EC public key on {curve}.", { alg, curve: curve ?? "" }) : alg === "EdDSA" ? km("That key doesn't fit {alg}: it needs an Ed25519 public key.", { alg }) : km("That key doesn't fit {alg}: it needs an RSA public key.", { alg });
  }
  try { return (await crypto.subtle.verify(params, key, sig as BufferSource, data as BufferSource)) ? km("Valid ✓") : km("Does not match"); }
  catch { return alg === "EdDSA" ? km("This browser can't check Ed25519 signatures.") : km("Does not match"); }
}
export async function jwtDecode(token: string, keyText: string, b64 = false): Promise<Out> {
  const [h, p, s] = token.trim().replace(/^(Bearer|JWT)\s+/i, "").replace(/^["']|["']$/g, "").split(".");
  if (!h || !p) return { error: km("A JWT has three parts separated by dots (xxxxx.yyyyy.zzzzz).") };
  const dec = (x: string) => { try { return JSON.parse(new TextDecoder().decode(fromB64url(x))); } catch { throw new Error(km("That isn't a JWT: its header and claims should be Base64url-encoded JSON (they start eyJ…).")); } };
  const header = dec(h), payload = dec(p);
  const now = Date.now() / 1000;
  const rows: [string, string][] = [[km("Algorithm"), header.alg ?? "—"], [km("Type"), header.typ ?? "—"]];
  if (header.kid) rows.push([km("Key ID"), String(header.kid)]);
  for (const [k, label] of [["sub", km("Subject")], ["iss", km("Issuer")]] as const) if (payload[k] !== undefined) rows.push([label, String(payload[k])]);
  if (payload.aud !== undefined) rows.push([km("Audience"), ([] as unknown[]).concat(payload.aud).join(", ")]);
  const at = (v: unknown) => `${new Date(Number(v) * 1000).toLocaleString()} (${ago(now - Number(v))})`;
  if (typeof payload.iat === "number") rows.push([km("Issued"), at(payload.iat)]);
  if (typeof payload.nbf === "number") rows.push([km("Not before"), at(payload.nbf)]);
  rows.push([km("Expires"), typeof payload.exp === "number" ? (payload.exp < now ? km("{date} · expired", { date: at(payload.exp) }) : at(payload.exp)) : km("Never")]);
  const warn: string[] = [];
  if (String(header.alg).toLowerCase() === "none") warn.push(km("alg is \"none\": the token is unsigned, anyone could have written it"));
  if (typeof payload.exp === "number" && payload.exp < now) warn.push(km("Expired {when}", { when: ago(now - payload.exp) }));
  if (payload.exp === undefined) warn.push(km("No expiry (exp): it's valid until the key changes"));
  if (typeof payload.nbf === "number" && payload.nbf > now) warn.push(km("Not valid yet: nbf is {when}", { when: ago(now - payload.nbf) }));
  if (typeof payload.iat === "number" && payload.iat > now + 300) warn.push(km("Issued in the future (iat): check the issuer's clock"));
  if (typeof payload.exp === "number" && typeof payload.iat === "number" && payload.exp - payload.iat > 86400 * 30) warn.push(km("Lifetime over 30 days ({n} days)", { n: fmt((payload.exp - payload.iat) / 86400, 0) }));
  if (String(header.alg).toLowerCase() !== "none" && !s) warn.push(km("No signature part"));
  let sig = keyText.trim() ? "" : /^HS/.test(header.alg) ? km("Not checked (add the secret to check it)") : km("Not checked (add the public key to check it)");
  if (!sig) {
    let bytes: Uint8Array | null = null;
    try { bytes = fromB64url(s ?? ""); } catch { sig = km("The signature isn't Base64url"); }
    if (bytes) sig = String(header.alg).toLowerCase() === "none" ? km("None: the token is unsigned") : await jwtVerify(String(header.alg), header.kid, keyText, b64, utf8(`${h}.${p}`), bytes);
  }
  rows.push([km("Signature"), sig]);
  rows.push([km("Status"), sig === km("Does not match") ? km("Signature does not match") : warn.length ? km("Check the warnings") : km("Looks fine")]);
  return { parts: [{ stats: rows }, warn.length ? `${km("Warnings:")}\n• ${warn.join("\n• ")}` : km("No warnings."), { text: `// Header\n${pretty(header)}\n\n// Payload\n${pretty(payload)}` }] };
}

// An Indent value: the spaces or tab itself, or a typed number of spaces.
const indentOf = (v: unknown) => (/^\d+$/.test(String(v)) ? " ".repeat(Math.min(16, Number(v))) : String(v));

const badCode = (raw: string): Out => ({ error: km("Bad range: {range}", { range: raw }) });
const scalar = (n: number) => Number.isInteger(n) && n >= 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff);
function decodeNumericCodes(text: string, kind: "dec" | "hex" | "oct", empty: () => string): string | Out {
  const fields = text.trim().split(/[\s,;]+/).filter(Boolean);
  if (!fields.length) return { error: empty() };
  const nums: number[] = [];
  for (const raw of fields) {
    const valid = kind === "dec" ? /^\+?\d+$/.test(raw)
      : kind === "hex" ? /^(?:(?:U\+|0x)[0-9a-f]{1,6}|[0-9a-f]{4,6})$/i.test(raw)
      : /^[0-7]{1,3}$/.test(raw);
    if (!valid) return badCode(raw);
    const n = kind === "dec" ? Number(raw) : parseInt(raw.replace(/^(U\+|0x)/i, ""), kind === "hex" ? 16 : 8);
    if (kind === "oct" ? n > 255 : !scalar(n)) return badCode(raw);
    nums.push(n);
  }
  return kind === "oct" ? new TextDecoder().decode(Uint8Array.from(nums)) : nums.map(n => String.fromCodePoint(n)).join("");
}
function decodeUnicodeEscapes(text: string): string | Out {
  let bad: string | undefined;
  const out = text.replace(/\\u\{([0-9a-fA-F]+)\}|\\U([0-9a-fA-F]{8})|\\u([0-9a-fA-F]{4})|&#[xX]([0-9a-fA-F]+);|&#(\d+);|\\([0-9a-fA-F]{2,6})\s?/g,
    (match, a, c, b, e, f, g) => {
      const n = f !== undefined ? Number(f) : parseInt(a ?? b ?? c ?? e ?? g, 16);
      if (!Number.isInteger(n) || n < 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff && b === undefined)) { bad ??= match; return match; }
      return String.fromCodePoint(n);
    });
  if (bad !== undefined) return badCode(bad);
  // Regex in Unicode mode matches an unpaired surrogate, not a valid pair.
  if (/[\uD800-\uDFFF]/u.test(out)) return badCode(text);
  return out;
}

export const DEV_TOOLS: KitTool[] = [
  d({ slug: "regex-tester", name: "Regex Tester", desc: "Test a regular expression with live matches and groups", featured: true, sample: "Contact: ada@example.com, lin@test.org\nOrder #4521 shipped 2026-12-03", opts: [tx("re", "Pattern", "[\\w.+-]+@[\\w-]+\\.\\w+"), tx("flags", "Flags", "g"), tx("rep", "Replace with (optional)", ""), tog("explain", "Explain the pattern in words, with a diagram", true)], run: ({ text, o }) => {
    let re: RegExp;
    try { re = new RegExp(String(o.re), String(o.flags).includes("g") ? String(o.flags) : `${o.flags}g`); } catch (e) { return { error: (e as Error).message }; }
    // Up to 100,000 matches counted and listed (the table shows 2,000; Copy and CSV have them all); 5,000 highlighted.
    const ms: RegExpExecArray[] = [];
    for (const m of text.matchAll(re)) { ms.push(m as RegExpExecArray); if (ms.length >= 100000) break; }
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    let html = "", last = 0;
    for (const m of ms.slice(0, 5000)) { html += esc(text.slice(last, m.index)) + `<mark>${esc(m[0])}</mark>`; last = m.index! + m[0].length; }
    html += esc(text.slice(last));
    const parts: Out[] = [{ stats: [[km("Matches"), ms.length], [km("Groups"), ms[0] ? ms[0].length - 1 : 0]] }, { html: `<style>body{font:14px/1.7 ui-monospace,monospace;white-space:pre-wrap;padding:12px;margin:0}mark{background:#ffe27a;border-radius:3px}@media (prefers-color-scheme:dark){body{background:#1b1b1a;color:#eee}mark{background:#806a10;color:#fff}}</style>${html}` }, { table: { head: ["#", km("Match"), km("Index"), ...Array.from({ length: Math.max(0, (ms[0]?.length ?? 1) - 1) }, (_, i) => km("Group {n}", { n: i + 1 }))], rows: ms.map((m, i) => [i + 1, m[0], m.index ?? 0, ...m.slice(1).map((g) => g ?? "")]) } }];
    if (o.rep) parts.push({ text: text.replace(re, String(o.rep)) });
    if (o.explain) {
      try {
        const ast = parseRegex(String(o.re)), fl = String(o.flags);
        parts.push({ text: explainRegex(ast, fl).join("\n"), name: "regex-explained.txt" }, { svg: railroadSvg(ast, fl), name: "regex-diagram.svg" });
      } catch { /* a pattern the reader doesn't know: the matches above still stand */ }
    }
    return { parts };
  } }),
  ref("regex-library", "Regex Library", "Ready-made patterns for emails, URLs, dates and more", ["Pattern", "Regex"], REGEXES),
  d({ slug: "regex-escape", name: "Regex Escape", desc: "Escape text so it matches literally in a regex, for JavaScript, Python, PCRE, Go or POSIX", sample: "price: $4.99 (incl. tax)?", opts: [sel("flavor", "For", [["js", "JavaScript"], ["py", "Python (re)"], ["pcre", "PCRE / PHP / Java"], ["go", "Go (regexp)"], ["posix", "POSIX (grep -E)"]]), tog("lines", "Each line is its own pattern, joined with |"), tog("slashes", "Wrap as /pattern/ (JavaScript)"), { ...tx("flags", "Flags", "g"), when: { key: "slashes", is: [true] } }], run: ({ text, o }) => {
    const esc = (x: string) => o.flavor === "posix" ? x.replace(/[.[\]()*+?{}|^$\\]/g, "\\$&") : o.flavor === "py" ? x.replace(/[.*+?^${}()|[\]\\#&~\s-]/g, (c) => (c === " " ? "\\ " : c === "\n" ? "\\n" : c === "\t" ? "\\t" : "\\" + c)) : x.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
    const pat = o.lines ? lines(text).filter((l) => l.trim()).map(esc).join("|") : esc(text);
    return o.slashes ? `/${pat}/${o.flags}` : pat;
  } }),
  d({ slug: "regex-splitter", name: "Regex Splitter", desc: "Split text wherever a pattern matches, keeping or dropping the separators", sample: "one, two;three |four", opts: [tx("re", "Split on", "[,;|]\\s*"), tog("ci", "Ignore upper and lower case"), tog("keep", "Keep the separators as their own lines"), tog("trim", "Trim each piece", true), tog("empty", "Drop empty pieces", true), nm("limit", "At most this many pieces (0 = all)", 0, 0, 1000000), sel("join", "Put the pieces", [["\n", "One per line"], [", ", "Comma-separated"], ["json", "As a JSON array"]])], run: ({ text, o }) => {
    let parts: string[];
    try { const re = new RegExp(o.keep ? `(${String(o.re)})` : String(o.re), "u" + (o.ci ? "i" : "")); parts = text.split(re); } catch (e) { return { error: km("That pattern isn't valid: {why}", { why: (e as Error).message }) }; }
    if (o.trim) parts = parts.map((x) => x?.trim() ?? "");
    if (o.empty) parts = parts.filter((x) => x);
    if (+o.limit > 0) parts = parts.slice(0, +o.limit);
    return o.join === "json" ? { text: JSON.stringify(parts, null, 2), lang: "json", name: "parts.json" } : parts.join(String(o.join));
  } }),
  d({ slug: "regex-match-extractor", name: "Regex Match Extractor", desc: "List every match of a pattern, one group or all groups, as lines, a table, CSV or JSON", sample: "id=42 id=7 id=1009 id=42", opts: [tx("re", "Pattern", "id=(\\d+)"), tog("i", "Ignore case"), tog("m", "^ and $ match each line"), tog("s", ". matches new lines"), sel("pick", "Take", [["group", "One group"], ["all", "Every group (as columns)"], ["whole", "The whole match"]]), { ...nm("group", "Group number or name", 1, 0, 99), when: { key: "pick", is: ["group"] } }, tog("uniq", "Unique only"), sel("as", "Output", [["lines", "One per line"], ["csv", "Comma-separated"], ["json", "JSON array"]])], run: ({ text, o }) => {
    if (!String(o.re)) return { error: km("Type a pattern to look for.") };
    let re: RegExp; try { re = new RegExp(String(o.re), "g" + (o.i ? "i" : "") + (o.m ? "m" : "") + (o.s ? "s" : "") + "u"); } catch (e) { return { error: km("That pattern doesn't work: {why}", { why: (e as Error).message.replace(/^Invalid regular expression: /, "") }) }; }
    const all = [...text.matchAll(re)].slice(0, 100000);
    if (o.pick === "all") { const width = Math.max(1, ...all.map((x) => x.length - 1)); let rows = all.map((x) => Array.from({ length: width }, (_, k) => x[k + 1] ?? "")); if (o.uniq) rows = [...new Map(rows.map((r) => [JSON.stringify(r), r])).values()]; return { parts: [{ stats: [[km("Matches"), fmt(rows.length)]] }, { table: { head: Array.from({ length: width }, (_, k) => km("Group {n}", { n: k + 1 })), rows }, csv: true }] }; }
    if (o.pick === "group" && all.length && +o.group >= all[0].length) return { error: km("{n|one:The pattern has # group|other:The pattern has # groups}; pick 0 to {n}, or “The whole match”.", { n: all[0].length - 1 }) };
    let m = all.map((x) => (o.pick === "whole" ? x[0] : x[+o.group] ?? "")); if (o.uniq) m = [...new Set(m)];
    const out = o.as === "json" ? JSON.stringify(m, null, 2) : m.join(o.as === "csv" ? ", " : "\n");
    return { parts: [{ stats: [[km("Matches"), fmt(all.length)], ...(o.uniq ? [[km("Unique"), fmt(m.length)] as [string, string]] : [])] }, { text: out, name: o.as === "json" ? "matches.json" : "matches.txt" }] };
  } }),
  d({ slug: "diff-checker", name: "Diff Checker", desc: "Compare text, JSON or code side by side", input: "two", featured: true, sample: "function add(a, b) {\n  return a + b;\n}", sample2: "function add(a, b, c = 0) {\n  return a + b + c;\n}", opts: [sel("by", "Compare by", [["lines", "Lines"], ["words", "Words"]]), tog("json", "Normalize JSON first")], run: ({ text, text2, o }) => { let a = text, b = text2; if (o.json) { try { a = pretty(sortKeys(json(a))); b = pretty(sortKeys(json(b))); } catch (e) { return { error: `JSON: ${(e as Error).message}` }; } } return diffHtml(a, b, String(o.by)); } }),
  d({ slug: "jwt-decoder", name: "JWT Decoder", desc: "Decode the header and claims, see when it runs out, and check the signature (HS, RS, PS, ES, EdDSA)", featured: true, sample: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkFkYSIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjo0MTAyNDQ0ODAwfQ.yh9tpDq2B-GgVUCZ1qz1QvQ2l4y8qVdUcpsU5x7TCuE", opts: jwtOpts(), run: ({ text, o }) => jwtDecode(text, String(o.secret ?? ""), !!o.b64) }),
  d({ slug: "jwt-generator", name: "JWT Generator", desc: "Sign a JWT with a shared secret (HS) or a private key (RS, PS, ES, EdDSA)", sample: `{\n  "sub": "123",\n  "name": "Ada",\n  "role": "admin"\n}`, opts: [sel("alg", "Algorithm", JWT_ALGS), tx("secret", "Secret", "change-me"), { ...ta("key", "Private key (PKCS#8 PEM; empty = make a new pair)", "", 4), when: { key: "alg", is: JWT_ALGS.filter((a) => !a.startsWith("HS")) } }, nm("exp", "Expires in (hours, 0 = never)", 24, 0)], run: async ({ text, o }) => {
    const alg = JWT_ALGS.includes(String(o.alg)) ? String(o.alg) : "HS256";
    const payload = { ...json(text), iat: Math.floor(Date.now() / 1000), ...(+o.exp ? { exp: Math.floor(Date.now() / 1000) + +o.exp * 3600 } : {}) };
    const h = b64url(utf8(JSON.stringify({ alg, typ: "JWT" }))), p = b64url(utf8(JSON.stringify(payload)));
    if (alg.startsWith("HS")) return `${h}.${p}.${b64url(await hmac(`SHA-${alg.slice(2)}` as "SHA-256", utf8(String(o.secret)), utf8(`${h}.${p}`)))}`;
    const { sign, made } = await jwtSigner(alg, String(o.key ?? ""));
    const token = `${h}.${p}.${b64url(await sign(utf8(`${h}.${p}`)))}`;
    return made ? { parts: [{ text: token, name: "token.txt" }, { text: made.pub, name: "public.pem" }, { text: made.priv, name: "private.pem" }] } : token;
  } }),
  d({ slug: "base64", name: "Base64 Encoder", desc: "Encode text as Base64 (UTF-8 safe), URL-safe or as a data URL", featured: true, sample: "Hello, AllKit! ✓", opts: [tog("url", "URL-safe alphabet (- and _, no =)"), sel("wrap", "Line length", [["0", "One line"], ["76", "76 (MIME, email)"], ["64", "64 (PEM)"]]), tog("lines", "Encode each line on its own"), tog("dataUrl", "As a data: URL (text/plain)")], run: ({ text, o }) => {
    const one = (t: string) => { let s0 = b64(utf8(t)); if (o.url) s0 = s0.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); const w = +o.wrap; if (w) s0 = s0.replace(new RegExp(`(.{${w}})(?!$)`, "g"), "$1\n"); return o.dataUrl ? `data:text/plain;charset=utf-8;base64,${s0}` : s0; };
    return o.lines ? lines(text).map(one).join("\n") : one(text);
  } }),
  d({ slug: "base64-decode", name: "Base64 Decoder", desc: "Decode Base64 (standard or URL-safe) back to text, hex or a file; data URLs too", sample: "SGVsbG8sIE5vcGxvYWQhIOKckw==", opts: [sel("as", "Show the result as", [["text", "Text"], ["hex", "Hex bytes"], ["file", "A file to download"]]), { ...sel("enc", "Text encoding", [["utf-8", "UTF-8"], ["utf-16le", "UTF-16 LE"], ["windows-1252", "Windows-1252 / Latin-1"], ["shift_jis", "Shift JIS"], ["gbk", "GBK"]]), when: { key: "as", is: ["text"] } }, tog("lines", "Each line is its own Base64 string")], run: ({ text, o }) => {
    try {
      const one = (t: string) => fromB64url(t.replace(/\s/g, "").replace(/^data:[^,]+,/, ""));
      if (o.as === "file") { const mime = text.match(/^data:([^;,]+)/)?.[1] ?? "application/octet-stream"; const b = one(text); return { files: [{ name: `decoded.${mime.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "bin"}`, blob: new Blob([b.slice().buffer], { type: mime }) }], note: km("{n|one:# byte|other:# bytes}", { n: fmt(b.length) }) }; }
      const chunks = o.lines ? lines(text).filter((l) => l.trim()) : [text];
      return chunks.map((c) => { const b = one(c); return o.as === "hex" ? hex(b).replace(/(..)(?!$)/g, "$1 ") : new TextDecoder(String(o.enc), { fatal: false }).decode(b); }).join("\n");
    } catch { return { error: km("That isn't valid Base64: it may be cut short or contain other characters.") }; }
  } }),
  d({ slug: "base64-file", name: "File to Base64", desc: "Turn any file into Base64 or a data URL", input: "file", opts: [sel("as", "Output", [["data", "Data URL"], ["raw", "Base64 only"]])], run: async ({ files, o }) => { const b = new Uint8Array(await files[0].arrayBuffer()); const s = b64(b); return o.as === "data" ? `data:${files[0].type || "application/octet-stream"};base64,${s}` : s; } }),
  d({ slug: "base64-to-file", name: "Base64 to File", desc: "Turn Base64 or a data URL back into a file; the type is recognised from its first bytes", sample: "", inputLabel: "Base64 or data: URL", opts: [tx("name", "File name (blank: decide from the type)", "")], run: ({ text, o }) => { if (!text.trim()) return { error: km("Paste Base64 text or a data: URL first.") }; const m = text.trim().match(/^data:([^;,]+)?((?:;[^;,]+)*)?,([\s\S]*)$/); if (m && !/;base64/.test(m[2] ?? "")) { const blob = new Blob([decodeURIComponent(m[3])], { type: m[1] ?? "text/plain" }); return { files: [{ name: String(o.name) || "file.txt", blob }] }; } const bytes = fromB64url(m ? m[3] : text); const sig = Array.from(bytes.slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join(""); const sniff: [string, string, string][] = [["89504e47", "image/png", "png"], ["ffd8ff", "image/jpeg", "jpg"], ["47494638", "image/gif", "gif"], ["25504446", "application/pdf", "pdf"], ["504b0304", "application/zip", "zip"], ["52494646", sig.slice(16, 24) === "57454250" ? "image/webp" : "audio/wav", sig.slice(16, 24) === "57454250" ? "webp" : "wav"], ["494433", "audio/mpeg", "mp3"], ["1f8b", "application/gzip", "gz"], ["3c737667", "image/svg+xml", "svg"], ["7b", "application/json", "json"]]; const hit = sniff.find(([h]) => sig.startsWith(h)); const type = m?.[1] ?? hit?.[1] ?? "application/octet-stream"; const ext = type.toLowerCase() === "text/plain" ? "txt" : hit?.[2] ?? (type.split("/")[1]?.replace(/\W.*$/, "") || "bin"); const name = String(o.name) || `file.${ext}`; const blob = new Blob([bytes as BlobPart], { type }); return type.startsWith("image/") ? { image: blob, name } : { files: [{ name, blob }] }; } }),
  d({ slug: "url-encoder", name: "URL Encoder", desc: "Percent-encode text for URLs: a component, a whole URL, or every character", sample: "name=Ada Lovelace&city=São Paulo", opts: [sel("mode", "Encode as", [["component", "A component (encodeURIComponent)"], ["uri", "A whole URL (encodeURI)"], ["form", "Form data (spaces as +)"], ["all", "Every character, even letters"]]), tog("lines", "Each line on its own", true), tog("upper", "Upper-case hex (%C3%A3)", true)], run: ({ text, o }) => {
    const one = (t: string) => { const r = o.mode === "uri" ? encodeURI(t) : o.mode === "form" ? encodeURIComponent(t).replace(/%20/g, "+").replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16)) : o.mode === "all" ? Array.from(utf8(t), (b) => "%" + b.toString(16).padStart(2, "0")).join("") : encodeURIComponent(t); return o.upper ? r.replace(/%[0-9a-f]{2}/gi, (m) => m.toUpperCase()) : r.replace(/%[0-9A-F]{2}/g, (m) => m.toLowerCase()); };
    return o.lines ? lines(text).map(one).join("\n") : one(text);
  } }),
  d({ slug: "url-decoder", name: "URL Decoder", desc: "Decode percent-encoded text, even when it was encoded twice", sample: "name%3DAda%20Lovelace%26city%3DS%C3%A3o%20Paulo", opts: [tog("plus", "Read + as a space (form data)", true), tog("repeat", "Keep decoding until nothing changes (double-encoded links)", true), tog("lines", "Each line on its own", true)], run: ({ text, o }) => {
    const one = (t: string) => { let x = o.plus ? t.replace(/\+/g, " ") : t; for (let i = 0; i < (o.repeat ? 5 : 1); i++) { let y: string; try { y = decodeURIComponent(x); } catch { y = x.replace(/%[0-9a-f]{2}/gi, (m) => { try { return decodeURIComponent(m); } catch { return m; } }); } if (y === x) break; x = y; } return x; };
    return o.lines ? lines(text).map(one).join("\n") : one(text);
  } }),
  d({ slug: "html-entities", name: "HTML Entity Encoder", desc: "Escape <, >, & and quotes; optionally every non-ASCII character, as named, decimal or hex entities", sample: `<a href="x">Café & co — “quoted”</a>`, opts: [sel("scope", "Encode", [["html", "Only < > & \" '"], ["nonascii", "Those plus every non-ASCII character"], ["all", "Every character except letters and digits"]]), sel("style", "Write them as", [["named", "Named where there is one (&eacute;)"], ["dec", "Decimal (&#233;)"], ["hex", "Hex (&#xE9;)"]]), tog("quotes", "Encode quotes", true), tog("nbsp", "Spaces as &nbsp;")], run: ({ text, o }) => {
    const byChar = new Map(Object.entries(NAMED).map(([k, v]) => [v, k]));
    const ent = (c: string) => { if (o.style === "named" && byChar.has(c)) return `&${byChar.get(c)};`; const n = c.codePointAt(0)!; return o.style === "hex" ? `&#x${n.toString(16).toUpperCase()};` : `&#${n};`; };
    return [...text].map((c) => {
      if (c === " " && o.nbsp) return "&nbsp;";
      if (/[&<>]/.test(c) || (/["']/.test(c) && o.quotes)) return o.style === "named" ? ENTITIES[c] : ent(c);
      if (o.scope === "nonascii" && c.codePointAt(0)! > 127) return ent(c);
      if (o.scope === "all" && !/[\p{L}\p{N}\s]/u.test(c)) return ent(c);
      if (o.scope === "all" && c.codePointAt(0)! > 127) return ent(c);
      return c;
    }).join("");
  } }),
  d({ slug: "html-decode", name: "HTML Entity Decoder", desc: "Turn &amp;, &#39; and friends back into characters, and strip tags if you want plain text", sample: "&lt;p&gt;Caf&eacute; &amp; co &#8212; &#x1F600;&lt;/p&gt;", opts: [tog("twice", "Decode twice (for double-encoded text like &amp;amp;)"), tog("tags", "Then strip HTML tags"), tog("nbsp", "Turn non-breaking spaces into normal spaces")], run: ({ text, o }) => { let r = decodeEntities(text); if (o.twice) r = decodeEntities(r); if (o.tags) r = r.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d|tr)>/gi, "\n").replace(/<[^>]+>/g, ""); if (o.nbsp) r = r.replace(/ /g, " "); return r; } }),
  d({ slug: "hash-generator", name: "Hash Generator", desc: "MD5, SHA-1, SHA-256, SHA-384, SHA-512 and CRC32 of text, one line or many, in hex or Base64", featured: true, sample: "hello world", opts: [sel("algo", "Algorithm", [["all", "All of them"], ["MD5", "MD5"], ["SHA-1", "SHA-1"], ["SHA-256", "SHA-256"], ["SHA-384", "SHA-384"], ["SHA-512", "SHA-512"], ["CRC32", "CRC32"]]), sel("out", "Output", [["hex", "Hex (lower case)"], ["HEX", "Hex (UPPER CASE)"], ["b64", "Base64"]]), tog("lines", "Hash each line on its own"), tog("trim", "Ignore spaces and line breaks at the ends"), { ...tx("compare", "Compare with a hash (optional)", ""), help: "Paste a hash you were given to check it matches." }], run: async ({ text, o }) => {
    const ALG = ["MD5", "SHA-1", "SHA-256", "SHA-384", "SHA-512", "CRC32"] as const;
    const fmtOut = (h: string) => (o.out === "HEX" ? h.toUpperCase() : o.out === "b64" ? b64(Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)))) : h);
    const one = async (a: (typeof ALG)[number], t: string) => { const b = utf8(o.trim ? t.trim() : t); return fmtOut(a === "MD5" ? md5(b) : a === "CRC32" ? crc32(b) : await digest(a, b)); };
    const algs = o.algo === "all" ? ALG : ALG.filter((a) => a === o.algo);
    const cmp = String(o.compare ?? "").trim().toLowerCase();
    if (o.lines) { const ls = lines(text).filter((l) => l.length); const rows: (string | number)[][] = []; for (const l of ls) rows.push([l, ...(await Promise.all(algs.map((a) => one(a, l))))]); return { table: { head: [km("Line"), ...algs], rows }, csv: true }; }
    const rows = await Promise.all(algs.map(async (a) => { const h = await one(a, text); return [a, h, cmp ? (h.toLowerCase() === cmp ? km("✓ matches") : "") : ""]; }));
    const any = rows.some((r) => r[2]);
    return { parts: [...(cmp ? [{ stats: [[km("Matches"), any ? km("Yes, {algorithm}", { algorithm: String(rows.find((r) => r[2])![0]) }) : km("No")]] } as Out] : []), { table: { head: cmp ? [km("Algorithm"), km("Hash"), km("Compare")] : [km("Algorithm"), km("Hash")], rows: cmp ? rows : rows.map((r) => r.slice(0, 2)) } }] };
  } }),
  d({ slug: "hmac-generator", name: "HMAC Generator", desc: "HMAC-SHA256/384/512 (or SHA-1, for older APIs) of a message with a key", sample: "message", opts: [tx("key", "Key", "secret"), sel("alg", "Hash", ["SHA-256", "SHA-384", "SHA-512", "SHA-1"], "SHA-256"), sel("out", "Output", [["hex", "Hex"], ["b64", "Base64"]])], run: async ({ text, o }) => { const m = await hmac(String(o.alg) as "SHA-256", utf8(String(o.key)), utf8(text)); return o.out === "hex" ? hex(m) : b64(m); } }),
  d({ slug: "uuid-generator", name: "UUID Generator", desc: "Random v4 or time-ordered v7 UUIDs", input: "none", live: false, opts: [sel("v", "Version", [["4", "v4 (random)"], ["7", "v7 (time-ordered)"]]), nm("n", "How many", 10, 1, 1000), tog("upper", "Uppercase"), tog("nodash", "No dashes")], run: ({ o }) => Array.from({ length: +o.n || 1 }, () => {
    let u: string = crypto.randomUUID();
    if (o.v === "7") { const ts = Date.now().toString(16).padStart(12, "0"); const r = crypto.getRandomValues(new Uint8Array(10)); const h = hex(r); u = `${ts.slice(0, 8)}-${ts.slice(8)}-7${h.slice(0, 3)}-${((r[2] & 0x3f) | 0x80).toString(16)}${h.slice(6, 8)}-${h.slice(8, 20)}`; }
    if (o.nodash) u = u.replace(/-/g, "");
    return o.upper ? u.toUpperCase() : u;
  }).sort((a, b) => (o.v === "7" ? (a < b ? -1 : 1) : 0)).join("\n") }), // v7 within one millisecond: sorted, so the list is in order
  d({ slug: "nanoid-generator", name: "Nano ID Generator", desc: "Short, URL-safe unique IDs", input: "none", live: false, opts: [nm("size", "Length", 21, 4, 128), nm("n", "How many", 10, 1, 1000), tx("alpha", "Alphabet", "_-0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ")], run: ({ o }) => { const a = String(o.alpha) || "abc"; return Array.from({ length: +o.n || 1 }, () => Array.from(crypto.getRandomValues(new Uint32Array(+o.size || 21)), (x) => a[x % a.length]).join("")).join("\n"); } }),
  d({ slug: "ulid-generator", name: "ULID Generator", desc: "Sortable 26-character IDs (time + randomness), at now or any time you set", input: "none", live: false, actionLabel: "Generate", opts: [nm("n", "How many", 10, 1, 10000), tog("lower", "Lower case"), tog("mono", "Strictly increasing within the same millisecond", true), { key: "at", label: "Timestamp (empty = now)", type: "datetime", default: "" }, tog("decode", "Also show the time each ID holds")], run: ({ o }) => {
    const E = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    const t0 = o.at ? new Date(String(o.at)).getTime() : Date.now();
    if (!Number.isFinite(t0)) return { error: km("That date isn't valid.") };
    let ts = ""; for (let t = t0, i = 0; i < 10; i++) { ts = E[t % 32] + ts; t = Math.floor(t / 32); }
    let rand = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x % 32);
    const ids = Array.from({ length: Math.min(10000, +o.n || 1) }, () => {
      if (o.mono) { for (let i = 15; i >= 0; i--) { if (rand[i] < 31) { rand[i]++; break; } rand[i] = 0; } } else rand = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x % 32);
      const id = ts + rand.map((x) => E[x]).join("");
      return o.lower ? id.toLowerCase() : id;
    });
    return o.decode ? { table: { head: ["ULID", km("Time (UTC)")], rows: ids.map((id) => [id, new Date(t0).toISOString()]) } } : ids.join("\n");
  } }),
  d({ slug: "timestamp-converter", name: "Timestamp Converter", desc: "Unix seconds or milliseconds, ISO dates and more, both ways, in any time zone", featured: true, sample: "1764720000\n1764720000000\n2026-12-03T10:30:00Z\nDecember 3, 2026 4:00 PM",
    opts: [sel("unit", "Read numbers as", [["auto", "Detect (seconds, ms, µs)"], ["s", "Seconds"], ["ms", "Milliseconds"], ["us", "Microseconds"]]), own(sel("tz", "Time zone", [["local", "This device's"], ["UTC", "UTC"], ["Asia/Kolkata", "India (IST)"], ["America/New_York", "New York"], ["America/Los_Angeles", "Los Angeles"], ["Europe/London", "London"], ["Europe/Berlin", "Berlin"], ["Asia/Tokyo", "Tokyo"], ["Australia/Sydney", "Sydney"]]), { kind: "text", placeholder: "Asia/Singapore", default: "Asia/Singapore" }), sel("fmt", "Date style", [["full", "Full (Wed, 3 Dec 2026, 16:00:00)"], ["short", "Short (03/12/2026, 16:00)"], ["iso", "ISO-like (2026-12-03 16:00:00)"]])],
    run: ({ text, o }) => {
      const tz = o.tz === "local" ? undefined : String(o.tz);
      try { if (tz) new Intl.DateTimeFormat("en", { timeZone: tz }); } catch { return { error: km("“{tz}” isn't a time zone name; try one like Asia/Singapore.", { tz: tz ?? "" }) }; }
      const show = (date: Date) => o.fmt === "iso" ? new Intl.DateTimeFormat("sv-SE", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(date) : date.toLocaleString("en-GB", { timeZone: tz, dateStyle: o.fmt === "short" ? "short" : "full", timeStyle: o.fmt === "short" ? "short" : "medium" });
      return { table: { head: [km("Input"), "ISO 8601 (UTC)", o.tz === "local" ? km("Local time") : String(o.tz), km("Unix seconds"), km("Milliseconds"), km("Relative")], rows: lines(text).filter((l) => l.trim()).map((l) => {
        const s = l.trim();
        const n = /^-?\d+(\.\d+)?$/.test(s) ? +s : NaN;
        const ms = !Number.isFinite(n) ? NaN : o.unit === "s" ? n * 1000 : o.unit === "ms" ? n : o.unit === "us" ? n / 1000 : Math.abs(n) < 1e11 ? n * 1000 : Math.abs(n) < 1e14 ? n : n / 1000;
        const date = Number.isFinite(n) ? new Date(ms) : new Date(s);
        if (isNaN(+date)) return [s, km("Not a date"), "", "", "", ""];
        const diff = (date.getTime() - Date.now()) / 1000;
        const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
        const [v, u] = Math.abs(diff) < 60 ? [diff, "second"] : Math.abs(diff) < 3600 ? [diff / 60, "minute"] : Math.abs(diff) < 86400 ? [diff / 3600, "hour"] : Math.abs(diff) < 2592000 ? [diff / 86400, "day"] : Math.abs(diff) < 31536000 ? [diff / 2592000, "month"] : [diff / 31536000, "year"];
        return [s, date.toISOString(), show(date), Math.floor(date.getTime() / 1000), date.getTime(), rtf.format(Math.round(v as number), u as Intl.RelativeTimeFormatUnit)];
      }) } };
    } }),
  d({ slug: "unix-timestamp", name: "Unix Timestamp", desc: "The current epoch time, and any date as a timestamp", input: "none", live: true, opts: [{ key: "at", label: "Date and time (empty = now)", type: "datetime", default: "" }], run: ({ o }) => { const d0 = o.at ? new Date(String(o.at)) : new Date(); return { stats: [[km("Unix seconds"), Math.floor(d0.getTime() / 1000)], [km("Milliseconds"), d0.getTime()], ["ISO 8601", d0.toISOString()], ["UTC", d0.toUTCString()], [km("Local"), d0.toLocaleString()], [km("Day of year"), Math.floor((Date.UTC(d0.getFullYear(), d0.getMonth(), d0.getDate()) - Date.UTC(d0.getFullYear(), 0, 1)) / 864e5) + 1]] }; } }),
  d({ slug: "sql-formatter", name: "SQL Formatter", desc: "Indent and capitalize SQL queries", sample: "select u.id, u.name, count(o.id) as orders from users u left join orders o on o.user_id = u.id where u.active = 1 and o.total > 100 group by u.id, u.name order by orders desc limit 10;", opts: [tog("upper", "Uppercase keywords", true), own(sel("ind", "Indent", [["  ", "2 spaces"], ["    ", "4 spaces"], ["\t", "Tab"]]), { kind: "number", min: 0, max: 16, default: "3" })], run: ({ text, o }) => ({ text: formatSql(text, !!o.upper, indentOf(o.ind)), name: "query.sql" }) }),
  d({ slug: "sql-minifier", name: "SQL Minifier", desc: "Strip comments and whitespace from SQL, keeping strings as written", sample: "-- top users\nSELECT id,\n       name\nFROM users\nWHERE active = 1; /* only active */", opts: [tog("comments", "Remove comments", true), tog("lines", "One statement per line")], run: ({ text, o }) => { const keep: string[] = []; /* strings stay as written: "--" or extra spaces inside quotes aren't comments or whitespace */ const s = text.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\//g, (m) => /^['"]/.test(m) || !o.comments ? `\u0000${keep.push(m.startsWith("--") ? `/*${m.slice(2)} */` : m) - 1}\u0000` : " "); let out = s.replace(/\s+/g, " ").replace(/\s*([,()=<>;])\s*/g, "$1").trim(); if (o.lines) out = out.replace(/;(?!$)/g, ";\n"); return out.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[+i]); } }),
  d({ slug: "sql-in-clause", name: "SQL IN Clause Builder", desc: "Turn a list into a quoted IN (…) clause", sample: "apple\nbanana\ncherry\n42", opts: [tx("col", "Column", "name"), tog("quote", "Quote values", true)], run: ({ text, o }) => { const v = lines(text).map((x) => x.trim()).filter(Boolean); return `${o.col} IN (${v.map((x) => (o.quote ? `'${x.replace(/'/g, "''")}'` : x)).join(", ")})`; } }),
  d({ slug: "csv-to-sql", name: "CSV to SQL", desc: "INSERT statements (and a CREATE TABLE) from CSV", sample: "id,name,city,joined\n1,Ada,London,2024-01-03\n2,Lin,Oslo,2025-07-21", opts: [tx("table", "Table", "people"), tog("create", "Add CREATE TABLE", true), tog("batch", "One multi-row INSERT", true)], run: ({ text, o }) => {
    const [head, ...rows] = parseCsv(text.trim(), ","); // a quote mid-cell (5" pipe) is a plain character
    const type = (i: number) => rows.every((r) => /^-?\d+$/.test(r[i] ?? "")) ? "INTEGER" : rows.every((r) => /^-?\d+(\.\d+)?$/.test(r[i] ?? "")) ? "NUMERIC" : rows.every((r) => /^\d{4}-\d{2}-\d{2}$/.test(r[i] ?? "")) ? "DATE" : "TEXT";
    const create = `CREATE TABLE ${sqlId(String(o.table))} (\n${head.map((h, i) => `  ${sqlId(h)} ${type(i)}`).join(",\n")}\n);\n\n`;
    return { text: (o.create ? create : "") + inserts(String(o.table), head, rows, !!o.batch), name: `${o.table}.sql` };
  } }),
  d({ slug: "json-to-sql", name: "JSON to SQL", desc: "INSERT statements from an array of JSON objects", sample: `[{"id":1,"name":"Ada","tags":["x"]},{"id":2,"name":"O'Neil","active":true}]`, opts: [tx("table", "Table", "items"), tog("batch", "One multi-row INSERT", true)], run: ({ text, o }) => { const arr = [].concat(json(text)) as Record<string, unknown>[]; const cols = [...new Set(arr.flatMap((x) => Object.keys(x)))]; return { text: inserts(String(o.table), cols, arr.map((x) => cols.map((c) => x[c])), !!o.batch), name: `${o.table}.sql` }; } }),
  d({ slug: "sql-insert-generator", name: "SQL Insert Generator", desc: "Rows of values (tab, comma or pipe separated) into INSERTs", sample: "Ada\t36\tLondon\nLin\t29\tOslo", opts: [tx("table", "Table", "people"), tx("cols", "Columns (comma separated)", "name,age,city")], run: ({ text, o }) => inserts(String(o.table), String(o.cols).split(",").map((s) => s.trim()), lines(text).filter((l) => l.trim()).map((l) => l.split(/\t|\||,/).map((s) => s.trim())), true) }),
  d({ slug: "yaml-formatter", name: "YAML Formatter", desc: "Validate YAML, see where it breaks, and re-indent it cleanly", sample: "name:   AllKit\ntools:\n    - pdf\n    - images\nowner: {country: IN, since: 2026}\n", opts: [tog("sort", "Sort keys A to Z"), { ...tog("optionalStart", "Keep optional first document marker (---)", true), help: "Separators between documents are always retained." }], run: async ({ text, o, signal }) => {
    if(text.length>2_000_000) return {error:km("{n|one:Too long: cut # character.|other:Too long: cut # characters.}",{n:text.length-2_000_000})};
    try {
      signal?.throwIfAborted();
      const { localYaml } = await import("./lib/yaml-format");
      signal?.throwIfAborted();
      const r=await localYaml({text,sort:!!o.sort,optionalStart: o.optionalStart !== false},signal);
      signal?.throwIfAborted();
      const note=[r.kept?km("Some YAML spacing or markers were kept to preserve content."):"",r.sortSkipped?km("Some keys were not sorted to preserve YAML content."):""].filter(Boolean).join(" ");
      const file={text:r.code,name:"config.yaml"};
      return note?{parts:[{stats:[],note},file]}:file;
    } catch(e) {
      if(signal?.aborted) throw signal.reason;
      return {error:km("Not valid YAML: {why}",{why:(e as Error).message})};
    }
  } }),
  d({ slug: "yaml-json", name: "YAML to JSON", desc: "Convert YAML into JSON, indented or minified", sample: "name: AllKit\nlocal: true\ntools:\n  - name: merge\n    pages: 12\n  - name: split\n", opts: [sel("ind", "Indent", [["2", "2 spaces"], ["4", "4 spaces"], ["tab", "Tab"]]), tog("min", "Minify"), tog("sort", "Sort keys A to Z")], run: ({ text, o }) => { try { const v = parseYaml(text); const w = o.sort ? sortKeys(v) : v; return { text: o.min ? JSON.stringify(w) : JSON.stringify(w, null, o.ind === "tab" ? "\t" : +o.ind || 2), lang: "json", name: "data.json" }; } catch (e) { return { error: km("Not valid YAML: {why}", { why: (e as Error).message }) }; } } }),
  d({ slug: "json-to-yaml", name: "JSON to YAML", desc: "Convert JSON into clean YAML", sample: JSON_SAMPLE, opts: [tog("sort", "Sort keys A to Z"), tog("start", "Start with ---")], run: ({ text, o }) => { try { const v = json(text); return { text: (o.start ? "---\n" : "") + stringifyYaml((o.sort ? sortKeys(v) : v) as never) + "\n", name: "data.yaml" }; } catch (e) { return { error: (e as Error).message }; } } }),
  d({ slug: "xml-formatter", name: "XML Formatter", desc: "Pretty-print XML with clean indentation", sample: `<?xml version="1.0"?><catalog><book id="b1"><title>Pride &amp; Prejudice</title><year>1813</year></book><book id="b2"><title>Dune</title></book></catalog>`, opts: [own(sel("ind", "Indent", [["  ", "2 spaces"], ["    ", "4 spaces"], ["\t", "Tab"]]), { kind: "number", min: 0, max: 16, default: "3" })], run: ({ text, o }) => ({ text: formatXml(text, indentOf(o.ind)), name: "document.xml" }) }),
  d({ slug: "xml-validator", name: "XML Validator", desc: "Check that XML is well-formed and see where it breaks", sample: "<root><item>one</item><item>two</root>", run: ({ text }) => { const doc = new DOMParser().parseFromString(text, "application/xml"); const err = xmlProblem(doc, text); return err ? { error: err } : { stats: [[km("Well-formed"), km("Yes ✓")], [km("Root element"), doc.documentElement.tagName], [km("Elements"), doc.getElementsByTagName("*").length]] }; } }),
  d({ slug: "xml-to-json", name: "XML to JSON", desc: "Convert XML into JSON, attributes and text where you want them", sample: `<catalog><book id="b1"><title>Dune</title><year>1965</year></book><book id="b2"><title>Emma</title></book></catalog>`, opts: [tx("attr", "Attribute prefix", "@"), tx("textKey", "Key for mixed text", "#text"), tog("nums", "Turn numbers and true/false into JSON values", true), tog("arrays", "Always use arrays for repeated-name elements"), sel("ind", "Indent", [["2", "2 spaces"], ["4", "4 spaces"], ["tab", "Tab"]])], run: ({ text, o }) => {
    const doc = new DOMParser().parseFromString(text, "application/xml");
    const err = xmlProblem(doc, text);
    if (err) return { error: err };
    const val = (t: string) => (o.nums && /^-?\d+(\.\d+)?$/.test(t) ? +t : o.nums && /^(true|false)$/.test(t) ? t === "true" : t);
    const conv = (el: Element): unknown => {
      const out: Record<string, unknown> = {};
      for (const a of Array.from(el.attributes)) out[`${o.attr}${a.name}`] = val(a.value);
      const kids = Array.from(el.children);
      if (!kids.length) { const t = el.textContent?.trim() ?? ""; return Object.keys(out).length ? (t ? { ...out, [String(o.textKey)]: val(t) } : out) : val(t); }
      const names = new Map<string, number>(); for (const k of kids) names.set(k.tagName, (names.get(k.tagName) ?? 0) + 1);
      for (const k of kids) { const v = conv(k); if (k.tagName in out) { const cur = out[k.tagName]; out[k.tagName] = Array.isArray(cur) ? [...cur, v] : [cur, v]; } else out[k.tagName] = o.arrays && names.get(k.tagName)! > 1 ? [v] : v; }
      return out;
    };
    return { text: JSON.stringify({ [doc.documentElement.tagName]: conv(doc.documentElement) }, null, o.ind === "tab" ? "\t" : +o.ind || 2), lang: "json", name: "data.json" };
  } }),
  d({ slug: "json-to-xml", name: "JSON to XML", desc: "Convert JSON into XML", sample: JSON_SAMPLE, opts: [tx("root", "Root element", "root")], run: ({ text, o }) => { const x = (v: unknown, tag: string, pad: string): string => Array.isArray(v) ? v.map((i) => x(i, tag, pad)).join("\n") : v && typeof v === "object" ? `${pad}<${tag}>\n${Object.entries(v).map(([k, i]) => x(i, k.replace(/[^\w.-]/g, "_"), pad + "  ")).join("\n")}\n${pad}</${tag}>` : `${pad}<${tag}>${String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")}</${tag}>`; const v = json(text); /* an array at the top becomes <root><item/>…</root>: XML has one root element */ return { text: `<?xml version="1.0" encoding="UTF-8"?>\n${Array.isArray(v) ? `<${o.root}>\n${x(v, "item", "  ")}\n</${o.root}>` : x(v, String(o.root), "")}`, name: "data.xml" }; } }),
  d({ slug: "cron-helper", name: "Cron Expression Helper", desc: "Explain a cron schedule in words and list its next runs in any time zone", featured: true, sample: "*/15 9-17 * * 1-5", opts: [nm("n", "Next runs to list", 8, 1, 100), sel("tz", "Show times in", [["local", "This device's time"], ["UTC", "UTC"]]), { ...sel("preset", "Or start from", [["", "What I typed"], ["0 * * * *", "Every hour"], ["0 0 * * *", "Every day at midnight"], ["0 9 * * 1-5", "Weekdays at 9:00"], ["*/5 * * * *", "Every 5 minutes"], ["0 0 * * 0", "Every Sunday"], ["0 0 1 * *", "First of the month"], ["30 18 * * 5", "Fridays at 18:30"]]), help: "Picking one replaces the expression above." }], run: ({ text, o }) => { try { const c = cron(String(o.preset || text), Math.min(100, +o.n || 8), o.tz === "UTC"); return { parts: [{ text: `${o.preset ? `${o.preset}\n` : ""}${c.text}` }, { table: { head: [o.tz === "UTC" ? km("Next runs (UTC)") : km("Next runs (your time)")], rows: c.next.map((x) => [x]) } }] }; } catch (e) { return { error: (e as Error).message }; } } }),
  d({ slug: "http-status", name: "HTTP Status Codes", desc: "Every status code and what it means; type to filter", sample: "", run: ({ text }) => { const q0 = text.trim().toLowerCase(); return { table: { head: [km("Code"), km("Meaning"), km("Class")], rows: HTTP.filter((r) => !q0 || r.join(" ").toLowerCase().includes(q0)).map((r) => [...r, HTTP_CLASS(r[0])]) } }; } }),
  d({ slug: "mime-lookup", name: "MIME Type Lookup", desc: "File extension to MIME type and back", sample: "", run: ({ text }) => { const q0 = text.trim().toLowerCase().replace(/^\./, ""); return { table: { head: [km("Extension"), km("MIME type")], rows: MIME.filter((r) => !q0 || r.join(" ").includes(q0)).map(([e, m]) => [`.${e}`, m]) } }; } }),
  ref("http-headers-reference", "HTTP Headers Reference", "Common request and response headers explained", ["Header", "Sent in", "What it does"], HEADERS),
  ref("git-commands", "Git Commands Cheat Sheet", "Everyday Git commands with a one-line explanation", ["Command", "What it does"], GIT),
  d({ slug: "ascii-table", name: "ASCII Table", desc: "Every ASCII character with decimal, hex, octal and binary", sample: "", run: ({ text }) => { const names = "NUL SOH STX ETX EOT ENQ ACK BEL BS TAB LF VT FF CR SO SI DLE DC1 DC2 DC3 DC4 NAK SYN ETB CAN EM SUB ESC FS GS RS US SPACE".split(" "); const rows = Array.from({ length: 128 }, (_, i) => [i, i.toString(16).toUpperCase().padStart(2, "0"), i.toString(8).padStart(3, "0"), i.toString(2).padStart(8, "0"), i <= 32 ? names[i] : i === 127 ? "DEL" : String.fromCharCode(i)]); const q0 = text.trim(); return { table: { head: [km("Dec"), km("Hex"), km("Oct"), km("Binary"), km("Char")], rows: q0 ? rows.filter((r) => r.map(String).some((c) => c === q0)) : rows } }; } }),
  d({ slug: "user-agent", name: "User Agent Parser", desc: "Browser, engine, OS and device from a user-agent string", sample: "", run: ({ text }) => { const ua = text.trim() || (typeof navigator !== "undefined" ? navigator.userAgent : ""); return { parts: [{ stats: parseUA(ua) }, { text: ua }] }; } }),
  d({ slug: "browser-info", name: "Browser Info", desc: "What your browser reports: screen, language, features", input: "none", live: true, run: () => {
    const n = navigator as Navigator & { deviceMemory?: number; connection?: { effectiveType?: string } };
    const yn = (b: boolean) => (b ? km("Yes") : km("No"));
    return { stats: [...parseUA(n.userAgent), [km("Language"), n.language], [km("Languages"), n.languages.join(", ")], [km("Screen"), `${screen.width}×${screen.height}`], [km("Window"), `${innerWidth}×${innerHeight}`], [km("Pixel ratio"), devicePixelRatio], [km("Colour depth"), km("{n}-bit", { n: screen.colorDepth })], [km("CPU threads"), n.hardwareConcurrency ?? "—"], [km("Memory (approx.)"), n.deviceMemory ? `${n.deviceMemory} GB` : "—"], [km("Time zone"), Intl.DateTimeFormat().resolvedOptions().timeZone], [km("Touch points"), n.maxTouchPoints], [km("Online"), yn(n.onLine)], [km("Cookies"), n.cookieEnabled ? km("Enabled") : km("Disabled")], [km("Dark mode"), yn(matchMedia("(prefers-color-scheme: dark)").matches)], [km("Reduced motion"), yn(matchMedia("(prefers-reduced-motion: reduce)").matches)], [km("Connection"), n.connection?.effectiveType ?? "—"], ["WebGPU", yn("gpu" in n)], [km("Cross-origin isolated"), yn(crossOriginIsolated)]] };
  } }),
  d({ slug: "http-client", name: "HTTP Client", desc: "Send GET, POST and other requests to an API and read the response", keywords: "rest api postman curl request tester", input: "none", custom: "http" }),
  d({ slug: "keyboard-tester", name: "Keyboard Tester", desc: "See key, code and keyCode for every press", input: "none", custom: "keyboard" }),
  d({ slug: "hex-encoder", name: "Text to Hex", desc: "UTF-8 bytes as hexadecimal", sample: "Hi ✓", opts: [own(sel("sep", "Separator", [[" ", "Space"], ["", "None"], [":", "Colon"], ["\\x", "\\x prefix"]]), { kind: "text", placeholder: "Any separator, like - or ,", default: "-" }), tog("upper", "Uppercase")], run: ({ text, o }) => { const h = Array.from(utf8(text), (b) => b.toString(16).padStart(2, "0")); const s = o.sep === "\\x" ? h.map((x) => `\\x${x}`).join("") : h.join(String(o.sep)); return o.upper ? s.toUpperCase() : s; } }),
  d({ slug: "hex-decoder", name: "Hex to Text", desc: "Hexadecimal bytes back to text in any encoding, or to a file; spaces, 0x and \\x are ignored", sample: "48 69 20 e2 9c 93", opts: [sel("enc", "Read the bytes as", [["utf-8", "UTF-8"], ["utf-16le", "UTF-16 LE"], ["utf-16be", "UTF-16 BE"], ["windows-1252", "Windows-1252 / Latin-1"]]), tog("file", "Give me the bytes as a file")], run: ({ text, o }) => { const h = text.replace(/0x|\\x|[\s:,-]/gi, ""); if (!/^[0-9a-f]*$/i.test(h)) return { error: km("“{ch}” isn't a hex digit (0-9, a-f).", { ch: h.match(/[^0-9a-f]/i)?.[0] ?? "" }) }; if (h.length % 2) return { error: km("Hex needs an even number of digits: two per byte.") }; const b = Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16)); if (o.file) return { files: [{ name: "bytes.bin", blob: new Blob([b.buffer]) }], note: km("{n|one:# byte|other:# bytes}", { n: fmt(b.length) }) }; return new TextDecoder(String(o.enc)).decode(b); } }),
  d({ slug: "binary-converter", name: "Text to Binary", desc: "Text to binary bytes and back, with the spacing and width you choose", sample: "Hi", opts: [sel("dir", "Direction", [["enc", "Text → binary"], ["dec", "Binary → text"]]), { ...sel("sep", "Between bytes", [[" ", "Space"], ["", "Nothing"], ["\n", "New line"], [", ", "Comma"]]), when: { key: "dir", is: ["enc"] } }, { ...sel("unit", "Group as", [["8", "Bytes of UTF-8 (8 bits)"], ["16", "UTF-16 code units (16 bits)"], ["cp", "Code points (as many bits as needed)"]]), when: { key: "dir", is: ["enc"] } }, { ...tog("prefix", "Prefix each with 0b"), when: { key: "dir", is: ["enc"] } }], run: ({ text, o }) => {
    if (o.dir === "dec") {
      // Reads back each way this tool writes: 0b prefixes, UTF-8 bytes, UTF-16 units (16 bits
      // each, or one starting with a zero byte) and code points (groups of any width; bytes that
      // aren't valid UTF-8, like "éè" as 8-bit code points).
      const clean = text.replace(/0b/gi, " "), groups = clean.trim().split(/[^01]+/).filter(Boolean);
      const cps = (g: string[]) => { const n = g.map((x) => parseInt(x, 2)); return n.every((v) => v <= 0x10ffff) ? String.fromCodePoint(...n) : null; };
      if (groups.length > 1 && groups.every((g) => g.length === 16)) return String.fromCharCode(...groups.map((g) => parseInt(g, 2)));
      if (groups.length > 1 && groups.some((g) => g.length !== 8)) return cps(groups) ?? { error: km("Those bits are past the last Unicode code point.") };
      const bits = groups.join("");
      if (!bits) return { error: km("No binary found: paste bits like 01001000 01101001.") };
      if (groups.length === 1 && bits.length === 16 && bits.startsWith("00000000")) return String.fromCharCode(parseInt(bits, 2));
      if (bits.length % 8) return groups.length === 1 && bits.length <= 21 ? cps(groups) ?? "" : { error: km("That's {n} bits: bytes need a multiple of 8.", { n: bits.length }) };
      const bytes = Uint8Array.from(bits.match(/.{8}/g) ?? [], (x) => parseInt(x, 2));
      try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return groups.length > 1 ? String.fromCharCode(...bytes) : new TextDecoder().decode(bytes); }
    }
    const p = o.prefix ? "0b" : "";
    const parts = o.unit === "16" ? Array.from({ length: text.length }, (_, i) => text.charCodeAt(i).toString(2).padStart(16, "0")) : o.unit === "cp" ? [...text].map((c) => c.codePointAt(0)!.toString(2)) : Array.from(utf8(text), (b) => b.toString(2).padStart(8, "0"));
    return parts.map((x) => p + x).join(String(o.sep));
  } }),
  d({ slug: "ascii-converter", name: "Text to ASCII Codes", desc: "Characters to decimal codes and back", sample: "Hello", opts: [sel("dir", "Direction", [["enc", "Text → codes"], ["dec", "Codes → text"]])], run: ({ text, o }) => o.dir === "dec" ? decodeNumericCodes(text, "dec", () => km("No numbers found: paste codes like 72 101 108 108 111.")) : [...text].map((c) => c.codePointAt(0)).join(" ") }),
  d({ slug: "octal-converter", name: "Text to Octal", desc: "UTF-8 bytes as octal and back", sample: "Hi", opts: [sel("dir", "Direction", [["enc", "Text → octal"], ["dec", "Octal → text"]])], run: ({ text, o }) => o.dir === "dec" ? decodeNumericCodes(text, "oct", () => km("No octal bytes found: paste them like 110 151.")) : Array.from(utf8(text), (b) => b.toString(8).padStart(3, "0")).join(" ") }),
  d({ slug: "unicode-converter", name: "Unicode Escape Converter", desc: "Text to \\u escapes (JS, CSS, HTML, Python) and back", sample: "Café ✓ 😀", opts: [sel("fmt", "Format", [["js", "JavaScript \\u{…}"], ["json", "JSON \\uXXXX"], ["css", "CSS \\XXXX"], ["html", "HTML &#x…;"], ["py", "Python \\U…"], ["dec", "Decode any of these"]])], run: ({ text, o }) => {
    if (o.fmt === "dec") return decodeUnicodeEscapes(text);
    return [...text].map((ch) => { const cp = ch.codePointAt(0)!; if (cp < 128) return ch; const h = cp.toString(16).toUpperCase(); return o.fmt === "js" ? `\\u{${h}}` : o.fmt === "json" ? ch.split("").map((u) => `\\u${u.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`).join("") : o.fmt === "css" ? `\\${h} ` : o.fmt === "html" ? `&#x${h};` : cp > 0xffff ? `\\U${h.padStart(8, "0")}` : `\\u${h.padStart(4, "0")}`; }).join("");
  } }),
  d({ slug: "code-point-converter", name: "Code Point Converter", desc: "Characters to U+ code points and back", sample: "A€😀", opts: [sel("dir", "Direction", [["enc", "Text → code points"], ["dec", "Code points → text"]])], run: ({ text, o }) => o.dir === "dec" ? decodeNumericCodes(text, "hex", () => km("No code points found: paste them like U+0041 U+20AC.")) : [...text].map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`).join(" ") }),
  d({ slug: "unicode-inspector", name: "Unicode Inspector", desc: "Every character's code point, category, UTF-8 bytes and HTML entity; spot hidden characters", sample: "Café 😀​!", opts: [sel("show", "Show", [["all", "Every character"], ["non", "Only non-ASCII"], ["hidden", "Only invisible and look-alike spaces"]]), tog("uniq", "Each character once")], run: ({ text, o }) => {
    const cats: [string, RegExp][] = [[km("Letter"), /\p{L}/u], [km("Mark"), /\p{M}/u], [km("Number"), /\p{N}/u], [km("Punctuation"), /\p{P}/u], [km("Symbol"), /\p{S}/u], [km("Space"), /\p{Zs}/u], [km("Control/format"), /\p{C}/u]];
    const cat = (c: string) => cats.find(([, re]) => re.test(c))?.[0] ?? km("Other");
    return { table: { head: [km("Char"), km("Code point"), km("Category"), "UTF-8", "HTML"], rows: [...(o.uniq ? new Set(text) : text)].filter((c) => o.show === "non" ? c.codePointAt(0)! > 127 : o.show === "hidden" ? /[\p{C}\p{Z}]/u.test(c) && c !== " " && c !== "\n" : true).slice(0, 100000).map((c) => [/\p{C}|\s/u.test(c) ? "␣" : c, `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`, cat(c), Array.from(utf8(c), (b) => b.toString(16).padStart(2, "0")).join(" "), `&#x${c.codePointAt(0)!.toString(16)};`]) } };
  } }),
  d({ slug: "base32-encoder", name: "Base32 Encoder", desc: "Encode and decode RFC 4648 Base32", sample: "Hello", opts: [sel("dir", "Direction", [["enc", "Encode"], ["dec", "Decode"]])], run: ({ text, o }) => (o.dir === "dec" ? new TextDecoder().decode(unbase32(text)) : base32(utf8(text))) }),
  d({ slug: "rot13", name: "ROT13 / ROT47", desc: "Rotate letters by 13 (or ASCII by 47)", sample: "Hello, World! 123", opts: [sel("kind", "Cipher", [["13", "ROT13"], ["47", "ROT47"], ["caesar", "Caesar shift"]]), { ...nm("shift", "Shift", 3, -25, 25), when: { key: "kind", is: ["caesar"] } }], run: ({ text, o }) => o.kind === "47" ? text.replace(/[!-~]/g, (c) => String.fromCharCode(33 + ((c.charCodeAt(0) + 14) % 94))) : text.replace(/[a-z]/gi, (c) => { const b = c <= "Z" ? 65 : 97; const s = o.kind === "13" ? 13 : ((+o.shift % 26) + 26) % 26; return String.fromCharCode(b + ((c.charCodeAt(0) - b + s) % 26)); }) }),
  d({ slug: "morse-code", name: "Morse Code Translator", desc: "Text to Morse and back, and hear it or save it as a sound at the speed you choose", sample: "SOS help", live: false, actionLabel: "Translate", opts: [sel("dir", "Direction", [["enc", "Text → Morse"], ["dec", "Morse → text"]]), { ...sel("style", "Write it with", [[".-", "Dots and dashes ( . - )"], ["·−", "Middle dots ( · − )"], ["01", "0 and 1"]]), when: { key: "dir", is: ["enc"] } }, { ...tog("sound", "Make a sound file to play or save", true), when: { key: "dir", is: ["enc"] } }, { ...nm("wpm", "Speed", 18, 5, 60, 1, "wpm"), when: { key: "sound", is: [true] } }, { ...nm("tone", "Tone", 600, 200, 1500, 10, "Hz"), when: { key: "sound", is: [true] } }], run: async ({ text, o }) => {
    if (o.dir === "dec") { const inv = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k])); const norm = text.replace(/[·•]/g, ".").replace(/[−–—_]/g, "-"); return norm.trim().split(/\s*\/\s*|\s{3,}|\n/).map((w) => w.split(/\s+/).map((c) => inv[c] ?? (c ? "�" : "")).join("")).join(" "); }
    const code = text.toUpperCase().split(/\s+/).filter(Boolean).map((w) => [...w].map((c) => MORSE[c] ?? "").filter(Boolean).join(" ")).join(" / ");
    const shown = o.style === "·−" ? code.replace(/\./g, "·").replace(/-/g, "−") : o.style === "01" ? code.replace(/\./g, "0").replace(/-/g, "1") : code;
    if (!o.sound || !code) return shown;
    const { makeBuffer, wav } = await import("./lib/audio");
    const rate = 22050, unit = 1.2 / Math.max(5, +o.wpm || 18), f = +o.tone || 600;
    const seq: [boolean, number][] = [];
    for (const ch of code) { if (ch === ".") seq.push([true, 1], [false, 1]); else if (ch === "-") seq.push([true, 3], [false, 1]); else if (ch === " ") seq.push([false, 2]); else if (ch === "/") seq.push([false, 2]); }
    const total = seq.reduce((a, [, n]) => a + n, 0) * unit;
    const buf = makeBuffer(1, Math.ceil(total * rate) + rate / 4, rate); const d0 = buf.getChannelData(0);
    let t = 0;
    for (const [on, n] of seq) { const len = Math.round(n * unit * rate); if (on) for (let i = 0; i < len; i++) { const env = Math.min(1, i / 60, (len - i) / 60); d0[t + i] = 0.5 * env * Math.sin((2 * Math.PI * f * i) / rate); } t += len; }
    return { parts: [{ text: shown, name: "morse.txt" }, { audio: wav(buf), name: "morse.wav", note: km("{wpm} wpm, {hz} Hz", { wpm: fmt(+o.wpm), hz: fmt(f) }) }] };
  } }),
  d({ slug: "json-minifier", name: "JSON Minifier", desc: "Remove all whitespace from JSON, and see how much smaller it gets", sample: pretty(json(JSON_SAMPLE)), opts: [tog("sort", "Sort keys A to Z"), tog("nulls", "Drop null values"), tog("escape", "Escape non-ASCII as \\u (pure ASCII output)")], run: ({ text, o }) => {
    let out: string;
    try { out = formatJsonLossless(text, { sort: !!o.sort, dropNulls: !!o.nulls, ascii: !!o.escape }); }
    catch (e) { return { error: jsonProblem(e, text) ?? (e as Error).message }; }
    return { parts: [{ stats: [[km("Before"), km("{n|one:# byte|other:# bytes}", { n: fmt(utf8(text).length) })], [km("After"), km("{n|one:# byte|other:# bytes}", { n: fmt(utf8(out).length) })], [km("Saved"), `${fmt(100 - (utf8(out).length / Math.max(1, utf8(text).length)) * 100, 0)}%`]] }, { text: out, lang: "json", name: "data.min.json" }] };
  } }),
  d({ slug: "json-sort-keys", name: "JSON Sort Keys", desc: "Sort object keys A to Z (or Z to A), all the way down, and arrays too if you want", sample: JSON_SAMPLE, opts: [{ ...sel("order", "Order", [["asc", "A to Z"], ["desc", "Z to A"], ["natural", "Natural (item2 before item10)"]]), help: "As text" }, tog("deep", "Nested objects too", true), tog("arrays", "Also sort arrays of plain values"), sel("ind", "Indent", [["2", "2 spaces"], ["4", "4 spaces"], ["tab", "Tab"]])], run: ({ text, o }) => {
    const coll = new Intl.Collator(undefined, { numeric: o.order === "natural" });
    const compare = (a: string, b: string) => (o.order === "desc" ? -1 : 1) * coll.compare(a, b);
    try {
      const out = formatJsonLossless(text, {
        indent: o.ind === "tab" ? "\t" : +o.ind || 2,
        organize: { compare, nested: Boolean(o.deep), arrays: Boolean(o.arrays) },
      });
      return { text: out, lang: "json", name: "sorted.json" };
    } catch (e) {
      return { error: e instanceof SyntaxError ? jsonProblem(e, text) ?? e.message : (e as Error).message };
    }
  } }),
  d({ slug: "json-flatten", name: "JSON Flatten", desc: "Nested JSON into dot.path keys, as JSON or a CSV-ready table", sample: JSON_SAMPLE, opts: [tx("sep", "Separator", "."), sel("arr", "Array indexes as", [["brackets", "tags[0]"], ["dots", "tags.0"]]), sel("as", "Output", [["json", "JSON object"], ["table", "Table (path, value)"]])], run: ({ text, o }) => { let v: unknown; try { v = json(text); } catch (e) { return { error: (e as Error).message }; } let f = flatten(v, "", {}, String(o.sep) || "."); if (o.arr === "dots") f = Object.fromEntries(Object.entries(f).map(([k, x]) => [k.replace(/\[(\d+)\]/g, (_, i, at) => (at ? String(o.sep) : "") + i), x])); return o.as === "table" ? { table: { head: [km("Path"), km("Value")], rows: Object.entries(f).map(([k, x]) => [k, x === null ? "null" : typeof x === "object" ? JSON.stringify(x) : String(x)]) }, csv: true } : { text: pretty(f), lang: "json", name: "flat.json" }; } }),
  d({ slug: "json-unflatten", name: "JSON Unflatten", desc: "dot.path keys back into nested JSON", sample: `{"owner.country":"IN","owner.since":2026,"tags[0]":"pdf","tags[1]":"image"}`, opts: [tx("sep", "Separator", ".")], run: ({ text, o }) => pretty(unflatten(json(text), String(o.sep) || ".")) }),
  d({ slug: "json-escape", name: "JSON Escape", desc: "Turn text into a JSON string literal, ready to paste into code", sample: 'She said "hi"\nand left\t(tab) — café', opts: [tog("quotes", "Include the surrounding quotes", true), tog("ascii", "Escape non-ASCII as \\u (pure ASCII)"), tog("slash", "Escape / as \\/ (for HTML <script>)")], run: ({ text, o }) => { let s = JSON.stringify(text); if (o.ascii) s = s.replace(/[\u007f-￿]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")); if (o.slash) s = s.replace(/\//g, "\\/"); return o.quotes ? s : s.slice(1, -1); } }),
  d({ slug: "json-unescape", name: "JSON Unescape", desc: "Turn a JSON string literal back into text", sample: '"She said \\"hi\\"\\nand left"', run: ({ text }) => { const s = text.trim(); return JSON.parse(s.startsWith('"') ? s : `"${s}"`); } }),
  d({ slug: "json-path", name: "JSONPath Tester", desc: "Query JSON with $.path, [*], .. and [?(@.x > 1)]", sample: `{"store":{"books":[{"title":"Dune","price":9},{"title":"Emma","price":5}],"owner":"Ada"}}`, opts: [tx("path", "Path", "$.store.books[?(@.price > 6)].title")], run: ({ text, o }) => pretty(jsonPath(json(text), String(o.path))) }),
  d({ slug: "json-to-typescript", name: "JSON to TypeScript", desc: "TypeScript interfaces or types from sample JSON", sample: JSON_SAMPLE, opts: [tx("name", "Root type name", "Root"), sel("kind", "Declare as", [["interface", "interface"], ["type", "type"]]), tog("export", "Export them", true), tog("readonly", "Readonly fields"), tog("optional", "Every field optional (?)")], run: ({ text, o }) => {
    let v: unknown; try { v = json(text); } catch (e) { return { error: (e as Error).message }; }
    let ts = toTypeScript(v, String(o.name) || "Root");
    if (o.kind === "type") ts = ts.replace(/export interface (\w+) \{([\s\S]*?)\n\}/g, "export type $1 = {$2\n};");
    if (o.readonly) ts = ts.replace(/^( {2})(?!readonly )/gm, "$1readonly ");
    if (o.optional) ts = ts.replace(/^( {2}(?:readonly )?[^:?\n]+)(\??): /gm, "$1?: ");
    if (!o.export) ts = ts.replace(/^export /gm, "");
    return { text: ts, name: "types.ts" };
  } }),
  d({ slug: "json-to-go", name: "JSON to Go Struct", desc: "Go structs with json tags from sample JSON, nested or inline", sample: JSON_SAMPLE, opts: [tx("name", "Root type name", "Root"), tog("omit", "Add omitempty to tags"), tog("ptr", "Pointers for fields that are null"), tog("inline", "Nested objects inline (anonymous structs)")], run: ({ text, o }) => {
    let v: unknown; try { v = json(text); } catch (e) { return { error: (e as Error).message }; }
    const out: string[] = [];
    const tag = (k: string) => `\`json:"${k}${o.omit ? ",omitempty" : ""}"\``;
    const body = (obj: Record<string, unknown>, depth: number): string => Object.entries(obj).map(([k, x]) => `${"\t".repeat(depth)}${caseOf(k, "pascal", { acronyms: true }) || "Field"} ${x === null && o.ptr ? "*string" : goType(x, k, depth)} ${tag(k)}`).join("\n");
    const goType = (x: unknown, key: string, depth: number): string => x === null ? "interface{}" : Array.isArray(x) ? `[]${x.length ? goType(x[0], key.replace(/s$/, ""), depth) : "interface{}"}` : typeof x === "object" ? (o.inline ? `struct {\n${body(x as Record<string, unknown>, depth + 1)}\n${"\t".repeat(depth)}}` : (out.push(`type ${caseOf(key, "pascal") || "Item"} struct {\n${body(x as Record<string, unknown>, 1)}\n}`), caseOf(key, "pascal") || "Item")) : typeof x === "number" ? (Number.isInteger(x) ? "int64" : "float64") : typeof x === "boolean" ? "bool" : "string";
    const root = String(o.name) || "Root";
    if (v && typeof v === "object" && !Array.isArray(v)) out.push(`type ${root} struct {\n${body(v as Record<string, unknown>, 1)}\n}`);
    else out.push(`type ${root} ${goType(v, `${root}Item`, 0)}`);
    return { text: out.reverse().join("\n\n"), name: "types.go" };
  } }),
  d({ slug: "url-parser", name: "URL Parser", desc: "Split a URL into protocol, host, path, query and hash", sample: "https://user:pw@shop.example.com:8443/en/items/42?color=red&size=m&utm_source=x#reviews", run: ({ text }) => { const u = new URL(text.trim()); return { parts: [{ table: { head: [km("Part"), km("Value")], rows: [[km("Protocol"), u.protocol], [km("Username"), u.username], [km("Password"), u.password ? "••••" : ""], [km("Host"), u.hostname], [km("Port"), u.port || km("(default)")], [km("Origin"), u.origin], [km("Path"), decodeURIComponent(u.pathname)], [km("Query"), u.search], [km("Hash"), u.hash]] } }, { table: { head: [km("Parameter"), km("Value")], rows: [...u.searchParams] } }] }; } }),
  d({ slug: "url-cleaner", name: "URL Cleaner", desc: "Strip tracking parameters (utm, fbclid, gclid…) from links", sample: "https://example.com/post?id=7&utm_source=newsletter&utm_medium=email&fbclid=abc123&gclid=xyz&ref=home", opts: [tog("all", "Remove every parameter"), tog("hash", "Remove #fragment")], run: ({ text, o }) => lines(text).map((l) => { if (!l.trim()) return l; try { const u = new URL(l.trim()); if (o.all) u.search = ""; else for (const k of [...u.searchParams.keys()]) if (/^(utm_\w+|fbclid|gclid|dclid|msclkid|mc_[ce]id|igshid|yclid|_hs\w+|vero_\w+|oly_\w+|ref|ref_src|si|spm|scid)$/i.test(k)) u.searchParams.delete(k); if (o.hash) u.hash = ""; return u.toString(); } catch { return l; } }).join("\n") }),
  d({ slug: "utm-builder", name: "UTM Builder", desc: "Campaign links with utm_source, medium, campaign", input: "none", opts: [tx("url", "Page URL", "https://example.com/landing"), tx("source", "Source", "newsletter"), tx("medium", "Medium", "email"), tx("campaign", "Campaign", "winter_sale"), tx("term", "Term", ""), tx("content", "Content", "")], run: ({ o }) => { try { const u = new URL(String(o.url)); for (const k of ["source", "medium", "campaign", "term", "content"]) if (o[k]) u.searchParams.set(`utm_${k}`, String(o[k])); return u.toString(); } catch { return { error: km("Enter a full URL starting with https://") }; } } }),
  d({ slug: "utm-cleaner", name: "Link Tracking Cleaner", desc: "Strip utm_, fbclid, gclid and other tracking parameters from a list of links", sample: "https://example.com/?utm_source=x&id=2&fbclid=abc\nhttps://example.org/a?utm_campaign=y&gclid=z#top", opts: [sel("what", "Remove", [["utm", "Only utm_ parameters"], ["track", "utm_ plus click IDs (fbclid, gclid, msclkid, mc_eid, igshid…)"], ["all", "Every query parameter"]]), tx("extra", "Also remove (comma-separated names)", ""), tx("keep", "Always keep (comma-separated names)", ""), tog("hash", "Drop the #fragment too")], run: ({ text, o }) => {
    const TRACK = /^(utm_|fbclid$|gclid$|gclsrc$|dclid$|gbraid$|wbraid$|msclkid$|mc_eid$|mc_cid$|igshid$|yclid$|_hsenc$|_hsmi$|mkt_tok$|vero_id$|oly_|ref_src$|s_cid$|si$|spm$)/i;
    const list = (v: unknown) => String(v ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
    const extra = list(o.extra), keep = list(o.keep); let removed = 0, bad = 0;
    const out = lines(text).map((l) => { if (!l.trim()) return l; try { const u = new URL(l.trim()); for (const k of [...new Set(u.searchParams.keys())]) { const lk = k.toLowerCase(); if (keep.includes(lk)) continue; if (o.what === "all" || extra.includes(lk) || (o.what === "utm" ? lk.startsWith("utm_") : TRACK.test(k))) { u.searchParams.delete(k); removed++; } } if (o.hash) u.hash = ""; return u.toString(); } catch { bad++; return l; } }).join("\n");
    return { parts: [{ text: out, name: "clean-links.txt" }, { stats: [[km("Parameters removed"), fmt(removed)], [km("Lines that weren't links (kept as they were)"), fmt(bad)]] }] };
  } }),
  d({ slug: "query-string-parser", name: "Query String Parser", desc: "A query string or full URL as a table and JSON, with repeated keys as arrays", sample: "?q=pdf+tools&page=2&tags[]=a&tags[]=b&empty=", opts: [tog("brackets", "Read tags[]= as an array named tags", true), tog("nums", "Turn numbers and true/false into JSON values"), tog("empty", "Keep empty values", true)], run: ({ text, o }) => {
    const p = new URLSearchParams(text.trim().replace(/^[^?]*\?/, "").replace(/#.*$/, ""));
    const val = (x: string) => (o.nums && /^-?\d+(\.\d+)?$/.test(x) ? +x : o.nums && /^(true|false)$/.test(x) ? x === "true" : x);
    const rows = [...p].filter(([, v]) => o.empty || v !== "");
    const obj: Record<string, unknown> = {};
    for (const [k0, v] of rows) { const k = o.brackets ? k0.replace(/\[\]$/, "") : k0; const x = val(v); obj[k] = k in obj ? [...([] as unknown[]).concat(obj[k]), x] : o.brackets && k0.endsWith("[]") ? [x] : x; }
    return { parts: [{ table: { head: [km("Key"), km("Value")], rows } }, { text: pretty(obj), lang: "json", name: "query.json" }] };
  } }),
  d({ slug: "query-string-builder", name: "Query String Builder", desc: "key=value lines (or JSON) into an encoded query string or a full URL", sample: "q=pdf tools\npage=2\ncity=São Paulo", opts: [tx("base", "Add to this URL (optional)", ""), sel("space", "Encode spaces as", [["plus", "+ (forms)"], ["pct", "%20"]]), tog("sort", "Sort keys A to Z"), tog("skip", "Leave out empty values"), sel("arr", "Arrays (from JSON) as", [["repeat", "tags=a&tags=b"], ["brackets", "tags[]=a&tags[]=b"], ["comma", "tags=a,b"]])], run: ({ text, o }) => {
    const s = text.trim(); const pairs: [string, string][] = [];
    try {
      if (s.startsWith("{")) for (const [k, v] of Object.entries(json(s))) { if (Array.isArray(v)) { if (o.arr === "comma") pairs.push([k, v.join(",")]); else v.forEach((x) => pairs.push([o.arr === "brackets" ? `${k}[]` : k, String(x)])); } else pairs.push([k, v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)]); }
      else for (const l of lines(s)) { const i = l.indexOf("="); if (i > 0) pairs.push([l.slice(0, i).trim(), l.slice(i + 1).trim()]); else if (l.trim()) pairs.push([l.trim(), ""]); }
    } catch (e) { return { error: (e as Error).message }; }
    let list = o.skip ? pairs.filter(([, v]) => v !== "") : pairs;
    if (o.sort) list = [...list].sort((a, b) => a[0].localeCompare(b[0]));
    const enc = (x: string) => encodeURIComponent(x).replace(/%20/g, o.space === "plus" ? "+" : "%20");
    const q = list.map(([k, v]) => `${enc(k)}=${enc(v)}`).join("&");
    const base = String(o.base).trim();
    return base ? `${base}${base.includes("?") ? (base.endsWith("?") || base.endsWith("&") ? "" : "&") : "?"}${q}` : `?${q}`;
  } }),
  d({ slug: "curl-converter", name: "cURL Converter", desc: "Turn a curl command into fetch, axios, Python, PHP, Go, Node or HTTPie", sample: `curl -X POST 'https://api.example.com/users' -H 'Content-Type: application/json' -H 'Authorization: Bearer TOKEN' --data-raw '{"name":"Ada","admin":true}'`, opts: [sel("to", "Convert to", [["fetch", "JavaScript fetch"], ["axios", "Axios"], ["python", "Python requests"], ["httpie", "HTTPie"], ["wget", "wget"], ["php", "PHP (cURL)"], ["go", "Go (net/http)"], ["node", "Node.js (https)"]])], run: ({ text, o }) => gen[o.to as "fetch"](parseCurl(text)) }),
  d({ slug: "curl-generator", name: "cURL Generator", desc: "Build a curl command from method, URL, headers and body", input: "none", opts: reqOpts, run: ({ o }) => gen.curl(reqFrom(o)) }),
  d({ slug: "fetch-generator", name: "Fetch Code Generator", desc: "JavaScript fetch() code for any request", input: "none", opts: reqOpts, run: ({ o }) => gen.fetch(reqFrom(o)) }),
  d({ slug: "axios-generator", name: "Axios Code Generator", desc: "Axios request code for any request", input: "none", opts: reqOpts, run: ({ o }) => gen.axios(reqFrom(o)) }),
  d({ slug: "httpie-generator", name: "HTTPie Generator", desc: "HTTPie command for any request", input: "none", opts: reqOpts, run: ({ o }) => gen.httpie(reqFrom(o)) }),
  d({ slug: "python-requests-generator", name: "Python Requests Generator", desc: "Python requests code for any request", input: "none", opts: reqOpts, run: ({ o }) => gen.python(reqFrom(o)) }),
  d({ slug: "gitignore-generator", name: ".gitignore Generator", desc: "A .gitignore for your stack, OS and editor", input: "none", opts: Object.keys(GITIGNORE).map((k) => tog(k, k[0].toUpperCase() + k.slice(1), ["node", "macos", "vscode", "logs"].includes(k))), run: ({ o }) => ({ text: Object.entries(GITIGNORE).filter(([k]) => o[k]).map(([k, v]) => `# ${k}\n${v}`).join("\n\n") + "\n", name: ".gitignore" }) }),
  d({ slug: "conventional-commit", name: "Conventional Commit Builder", desc: "Well-formed commit messages: type(scope): subject", input: "none", opts: [own(sel("type", "Type", ["feat", "fix", "docs", "style", "refactor", "perf", "test", "build", "ci", "chore", "revert"]), { kind: "text", placeholder: "Your project's own type, like deps or i18n", default: "deps" }), tx("scope", "Scope", "auth"), tx("subject", "Subject", "add password reset by email"), ta("body", "Body", "", 3), tog("breaking", "Breaking change"), tx("issue", "Closes issue", "")], run: ({ o }) => `${o.type}${o.scope ? `(${o.scope})` : ""}${o.breaking ? "!" : ""}: ${String(o.subject).replace(/\.$/, "")}${o.body ? `\n\n${o.body}` : ""}${o.breaking ? "\n\nBREAKING CHANGE: describe what breaks" : ""}${o.issue ? `\n\nCloses #${String(o.issue).replace(/^#/, "")}` : ""}` }),
  d({ slug: "git-branch-name", name: "Git Branch Name Generator", desc: "A clean branch name from a ticket title", sample: "PROJ-142: Fix login redirect when session expires!", opts: [sel("prefix", "Prefix", ["feature/", "fix/", "chore/", "hotfix/", "release/", ""]), nm("max", "Max length", 50, 10, 120)], run: ({ text, o }) => lines(text).map((l) => { const id = l.match(/[A-Z][A-Z0-9]+-\d+/)?.[0]; const rest = slug(l.replace(/[A-Z][A-Z0-9]+-\d+:?/, "")); return (String(o.prefix) + [id?.toLowerCase(), rest].filter(Boolean).join("-")).slice(0, +o.max).replace(/-+$/, ""); }).join("\n") }),
  d({ slug: "semver-calculator", name: "Semver Calculator", desc: "Bump a version: major, minor, patch or pre-release", sample: "1.4.2", opts: [tx("pre", "Pre-release id", "beta")], run: ({ text, o }) => { const v = semver(text); const id = String(o.pre ?? "").trim().replace(/[^0-9A-Za-z.-]/g, "") || "beta"; return { table: { head: [km("Bump"), km("Next version")], rows: [[km("Major"), `${v.major + 1}.0.0`], [km("Minor"), `${v.major}.${v.minor + 1}.0`], [km("Patch"), `${v.major}.${v.minor}.${v.patch + 1}`], [km("Pre-major"), `${v.major + 1}.0.0-${id}.0`], [km("Pre-minor"), `${v.major}.${v.minor + 1}.0-${id}.0`], [km("Pre-patch"), `${v.major}.${v.minor}.${v.patch + 1}-${id}.0`], [km("Pre-release"), v.pre ? `${v.major}.${v.minor}.${v.patch}-${v.pre.replace(/(\d+)$/, (n) => String(+n + 1))}` : `${v.major}.${v.minor}.${v.patch + 1}-${id}.0`]] } }; } }),
  d({ slug: "semver-parser", name: "Semver Parser and Range Checker", desc: "Parse versions, compare them and test ^ ~ >= ranges", sample: "2.3.1\n1.9.0\n2.4.0-rc.1", opts: [tx("range", "Range", "^2.0.0")], run: ({ text, o }) => ({ table: { head: [km("Version"), km("Major"), km("Minor"), km("Patch"), km("Pre-release"), km("Satisfies {range}", { range: String(o.range) })], rows: lines(text).filter((l) => l.trim()).sort((a, b) => { try { return cmpSemver(a, b); } catch { return 0; } }).map((l) => { try { const v = semver(l); return [l.trim(), v.major, v.minor, v.patch, v.pre || "—", satisfies(l, String(o.range)) ? km("Yes") : km("No")]; } catch (e) { return [l, (e as Error).message, "", "", "", ""]; } }) } }) }),
  d({ slug: "github-url-parser", name: "GitHub URL Parser", desc: "Owner, repo, branch and path from any GitHub URL, plus raw and clone links", sample: "https://github.com/vercel/next.js/blob/canary/packages/next/package.json", run: ({ text }) => { const u = new URL(text.trim()); const [owner, repo, kind, ref0, ...path] = u.pathname.split("/").filter(Boolean); const r = repo?.replace(/\.git$/, ""); return { table: { head: [km("Field"), km("Value")], rows: [[km("Owner"), owner ?? ""], [km("Repository"), r ?? ""], [km("Type"), kind ?? "repo"], [km("Branch / ref"), ref0 ?? ""], [km("Path"), path.join("/")], [km("HTTPS clone"), `https://github.com/${owner}/${r}.git`], [km("SSH clone"), `git@github.com:${owner}/${r}.git`], [km("Raw file"), kind === "blob" ? `https://raw.githubusercontent.com/${owner}/${r}/${ref0}/${path.join("/")}` : "—"]] } }; } }),
  d({ slug: "mock-data-generator", name: "Mock Data Generator", desc: "Realistic fake people, emails and dates as JSON or CSV", input: "none", live: false, opts: [nm("n", "Rows", 10, 1, 5000), tx("fields", "Fields", MOCK_FIELDS + ",company,date"), sel("as", "Format", [["json", "JSON"], ["csv", "CSV"], ["sql", "SQL"]])], run: ({ o }) => { const f = String(o.fields).split(",").map((s) => s.trim()).filter(Boolean); const rows = Array.from({ length: +o.n || 1 }, (_, i) => mockRow(f, i)); if (o.as === "csv") return { text: [f.join(","), ...rows.map((r) => f.map((k) => JSON.stringify(r[k] ?? "")).join(","))].join("\n"), name: "mock.csv" }; if (o.as === "sql") return inserts("mock", f, rows.map((r) => f.map((k) => r[k])), true); return { text: pretty(rows), name: "mock.json" }; } }),
  d({ slug: "mock-json", name: "Mock JSON Generator", desc: "An array of fake records as JSON", input: "none", live: false, opts: [nm("n", "Records", 5, 1, 5000), tx("fields", "Fields (id, uuid, name, email, phone, city, age, company, active, score, date, price, url)", MOCK_FIELDS)], run: ({ o }) => ({ text: pretty(Array.from({ length: +o.n || 1 }, (_, i) => mockRow(String(o.fields).split(",").map((s) => s.trim()), i))), name: "mock.json" }) }),
  d({ slug: "mock-csv", name: "Mock CSV Generator", desc: "Fake rows as CSV for testing imports", input: "none", live: false, opts: [nm("n", "Rows", 20, 1, 10000), tx("fields", "Fields", MOCK_FIELDS)], run: ({ o }) => { const f = String(o.fields).split(",").map((s) => s.trim()); return { text: [f.join(","), ...Array.from({ length: +o.n || 1 }, (_, i) => { const r = mockRow(f, i); return f.map((k) => JSON.stringify(r[k] ?? "")).join(","); })].join("\n"), name: "mock.csv" }; } }),
  d({ slug: "html-formatter", name: "HTML Formatter", desc: "Indent HTML so it is readable", sample: "<div class=\"card\"><h2>Title</h2><p>Some <b>bold</b> text</p><ul><li>One</li><li>Two</li></ul><img src=\"a.png\" alt=\"\"></div>", opts: [sel("ind", "Indent", [["2", "2 spaces"], ["4", "4 spaces"], ["tab", "Tab"]]), tog("comments", "Keep comments", true), tog("layout","Indent between tags (may change visible whitespace)")], run: async ({text,o,signal}) => {
    if(text.length>2_000_000) return {error:km("{n|one:Too long: cut # character.|other:Too long: cut # characters.}",{n:text.length-2_000_000})};
    signal?.throwIfAborted();
    const {localHtml}=await import("./lib/html-format");
    signal?.throwIfAborted();
    const r=await localHtml({text,mode:"format",comments:!!o.comments,css:false,js:false,boolShort:false,indent:o.ind==="tab"?"\t":String(o.ind)==="4"?"    ":"  ",layout:!!o.layout},signal);
    signal?.throwIfAborted();
    const note=[r.retainedComments?km("Some comments were kept to preserve text."):"",r.conservativeFormat?km("Some spacing was kept to preserve text and raw content."):""].filter(Boolean).join(" ");
    const file={text:r.code,lang:"html",name:"index.html"};
    return note?{parts:[{stats:[],note},file]}:file;
  } }),
  d({ slug: "html-minifier", name: "HTML Minifier", desc: "Remove comments and whitespace from HTML, and minify its inline CSS and JS", sample: "<div>\n  <!-- note -->\n  <p>  Hello   world </p>\n  <style> p { color : red ; } </style>\n</div>", opts: [
  tog("comments", "Remove comments", true),
  { ...tog("inlineCss", "Minify inline <style>"), help: "Inline minification may change CSP hashes." },
  { ...tog("inlineJs", "Minify inline <script>"), help: "Inline minification may change CSP hashes." },
  tog("boolShort", "Shorten boolean attributes (value selectors may change)"),
], run: async ({ text, o, signal }) => {
    if(text.length>2_000_000) return {error:km("{n|one:Too long: cut # character.|other:Too long: cut # characters.}",{n:text.length-2_000_000})};
    signal?.throwIfAborted();
    const {localHtml}=await import("./lib/html-format");
    signal?.throwIfAborted();
    const r=await localHtml({text,mode:"minify",comments:!!o.comments,css:!!o.inlineCss,js:!!o.inlineJs,boolShort:!!o.boolShort,indent:"",layout:false},signal);
    signal?.throwIfAborted();
    const out=r.code;
    const note=r.retainedComments?km("Some comments were kept to preserve text."):"";
    return { parts: [{ stats: [[km("Before"), km("{n|one:# byte|other:# bytes}", { n: fmt(utf8(text).length) })], [km("After"), km("{n|one:# byte|other:# bytes}", { n: fmt(utf8(out).length) })], [km("Saved"), `${fmt(100 - (utf8(out).length / Math.max(1, utf8(text).length)) * 100, 0)}%`]], note }, { text: out, lang: "html", name: "index.min.html" }] };
  } }),
  d({ slug: "css-formatter", name: "CSS Formatter", desc: "Expand and indent CSS", sample: ".btn{color:#fff;background:#6b4eff;padding:8px 16px}.btn:hover{opacity:.9}@media (max-width:600px){.btn{width:100%}}", opts: [sel("ind", "Indent", [["2", "2 spaces"], ["4", "4 spaces"], ["tab", "Tab"]]), tog("sort", "Sort independent properties A to Z")], run: async ({ text, o, signal }) => {
    signal?.throwIfAborted();
    const { localCss } = await import("./lib/css-format");
    signal?.throwIfAborted();
    const out = await localCss({ text, mode: "format", indent: o.ind === "tab" ? "\t" : String(o.ind) === "4" ? "    " : "  ", sort: !!o.sort, keep: true, short: false }, signal);
    signal?.throwIfAborted();
    return { text: out, lang: "css", name: "styles.css" };
  } }),
  d({ slug: "css-minifier", name: "CSS Minifier", desc: "Compress CSS: comments, spaces and last semicolons go", sample: "/*! Theme v1 | MIT */\n.btn {\n  color: #ffffff; /* white */\n  margin: 0px auto;\n  padding: 8px 16px;\n}\n", opts: [tog("keep", "Keep /*! licence */ comments", true), tog("short", "Shorten colours and zeros (#ffffff → #fff, 0px → 0)", true)], run: async ({ text, o, signal }) => {
    signal?.throwIfAborted();
    const { localCss } = await import("./lib/css-format");
    signal?.throwIfAborted();
    const m = await localCss({ text, mode: "minify", indent: "", sort: false, keep: !!o.keep, short: !!o.short }, signal);
    signal?.throwIfAborted();
    const before = utf8(text).length, after = utf8(m).length;
    return { parts: [{ stats: [[km("Before"), `${before} B`], [km("After"), `${after} B`], [km("Saved"), `${before ? Math.round((1 - after / before) * 100) : 0}%`]] }, { text: m, name: "style.min.css" }] };
  } }),
  d({ slug: "js-minifier", name: "JavaScript Minifier", desc: "Strip comments and spare whitespace from JavaScript (safe, light)", sample: "/*! adder v1 | MIT */\n// add two numbers\nfunction add(a, b) {\n  /* simple */\n  return a + b;\n}\n", opts: [tog("keep", "Keep /*! licence */ comments", true)], run: async ({ text, o, signal }) => {
    signal?.throwIfAborted();
    const { minifyLocalJs } = await import("./lib/js-minify");
    signal?.throwIfAborted();
    const m = await minifyLocalJs(text, !!o.keep, signal);
    signal?.throwIfAborted();
    const before = utf8(text).length, after = utf8(m).length;
    return { parts: [{ stats: [[km("Before"), `${before} B`], [km("After"), `${after} B`], [km("Saved"), `${before ? Math.round((1 - after / before) * 100) : 0}%`]] }, { text: m, name: "script.min.js" }] };
  } }),
  d({ slug: "json-formatter-dev", name: "JSON Beautifier", desc: "Indent JSON with spaces or tabs, sort its keys, and see exactly where invalid JSON breaks", featured: true, sample: JSON_SAMPLE, opts: [own(sel("ind", "Indent", [["2", "2 spaces"], ["4", "4 spaces"], ["t", "Tab"]]), { kind: "number", min: 0, max: 10, default: "3" }), tog("sort", "Sort keys A to Z"), tog("lenient", "Accept comments, trailing commas and single quotes (JSON5-ish)")], run: ({ text, o }) => {
    const src = o.lenient ? relaxJsonSource(text) : text;
    try { return { text: formatJsonLossless(src, { indent: o.ind === "t" ? "\t" : +o.ind, sort: !!o.sort }), lang: "json", name: "data.json" }; }
    catch (e) { const m = jsonProblem(e, src) ?? (e as Error).message; const lc = m.match(/line (\d+), column (\d+)/); return { error: lc ? `${m}\n\n${src.split("\n")[+lc[1] - 1]?.slice(0, 200)}\n${" ".repeat(Math.max(0, Math.min(200, +lc[2] - 1)))}^` : m }; }
  } }),
  d({ slug: "html-playground", name: "HTML Playground", desc: "Write HTML, CSS and JavaScript with a live preview", input: "none", custom: "playground", keywords: "codepen jsfiddle" }),
  d({ slug: "css-playground", name: "CSS Playground", desc: "Try CSS against your own markup, live", input: "none", custom: "playground" }),
  d({ slug: "javascript-playground", name: "JavaScript Playground", desc: "Run JavaScript in a sandbox and see console output", input: "none", custom: "playground" }),
  d({ slug: "subnet-calculator", name: "Subnet Calculator", desc: "Network, broadcast, mask, host range and count for IPv4 CIDR", sample: "192.168.10.77/26", run: ({ text }) => { const s = subnet(text); return { stats: [[km("Network"), `${n2ip(s.net)}/${s.bits}`], [km("Netmask"), n2ip(s.m)], [km("Wildcard"), n2ip(~s.m >>> 0)], [km("Broadcast"), n2ip(s.bc)], [km("First host"), n2ip(s.first)], [km("Last host"), n2ip(s.last)], [km("Usable hosts"), fmt(s.hosts)], [km("Total addresses"), fmt(s.size)], [km("Class"), ["A", "A", "B", "C", "D", "E"][Math.min(5, Math.max(0, [0, 128, 192, 224, 240].findLastIndex((x) => (s.net >>> 24) >= x) + 1))]], [km("Private"), /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(n2ip(s.net)) ? km("Yes") : km("No")], [km("Binary mask"), n2ip(s.m).split(".").map((x) => (+x).toString(2).padStart(8, "0")).join(".")]] }; } }),
  d({ slug: "cidr-splitter", name: "CIDR Splitter", desc: "Split a network into equal smaller subnets", sample: "10.0.0.0/22", opts: [nm("to", "New prefix length", 24, 1, 32)], run: ({ text, o }) => { const s = subnet(text); const to = +o.to; if (to < s.bits) return { error: km("The new prefix must be longer than the network's.") }; const n = 2 ** (to - s.bits); if (n > 65536) return { error: km("That makes more than 65,536 subnets; split in two steps.") }; return { table: { head: [km("Subnet"), km("First host"), km("Last host"), km("Broadcast")], rows: Array.from({ length: n }, (_, i) => { const x = subnet(`${n2ip(s.net + i * 2 ** (32 - to))}/${to}`); return [`${n2ip(x.net)}/${to}`, n2ip(x.first), n2ip(x.last), n2ip(x.bc)]; }) } }; } }),
  d({ slug: "ip-range-to-cidr", name: "IP Range to CIDR", desc: "The smallest set of CIDR blocks covering a range", sample: "192.168.1.10 - 192.168.1.200", run: ({ text }) => { const [a, b] = text.split(/\s*[-–,]\s*|\s+/).filter(Boolean); return rangeToCidrs(ip2n(a), ip2n(b ?? a)).join("\n"); } }),
  d({ slug: "ipv6-calculator", name: "IPv6 Expander and Compressor", desc: "Full and short forms, prefix and reverse DNS of an IPv6 address", sample: "2001:db8::ff00:42:8329/64", run: ({ text }) => { const [ip, pre] = text.trim().split("/"); const g = expandV6(ip); const nib = g.join("").split(""); return { table: { head: [km("Form"), km("Value")], rows: [[km("Expanded"), g.join(":")], [km("Compressed"), compressV6(g)], ...(pre ? [[km("Prefix"), `${compressV6(g.map((x, i) => (i * 16 < +pre ? (i * 16 + 16 <= +pre ? x : (parseInt(x, 16) & (0xffff << (16 - (+pre - i * 16)))).toString(16)) : "0")))}/${pre}`]] : []), [km("Reverse DNS"), `${[...nib].reverse().join(".")}.ip6.arpa`], [km("Type"), /^fe[89ab]/.test(g[0]) ? km("Link-local") : /^f[cd]/.test(g[0]) ? km("Unique local") : /^ff/.test(g[0]) ? km("Multicast") : g.join("") === "0".repeat(31) + "1" ? km("Loopback") : km("Global unicast")]] } }; } }),
  d({ slug: "ip-converter", name: "IP Address Converter", desc: "IPv4 as dotted, integer, hex, binary and IPv6-mapped", sample: "192.168.1.1", run: ({ text }) => { const s = text.trim(); const n = /^\d+$/.test(s) ? +s >>> 0 : /^0x[0-9a-f]+$/i.test(s) ? parseInt(s, 16) >>> 0 : ip2n(s); return { stats: [[km("Dotted"), n2ip(n)], [km("Integer"), n], [km("Hex"), `0x${n.toString(16).toUpperCase().padStart(8, "0")}`], [km("Binary"), n2ip(n).split(".").map((x) => (+x).toString(2).padStart(8, "0")).join(".")], [km("IPv6-mapped"), `::ffff:${n2ip(n)}`]] }; } }),
  d({ slug: "chmod-calculator", name: "Chmod Calculator", desc: "Unix permissions: octal, symbolic and the command", sample: "755", run: ({ text }) => {
    const s = text.trim();
    const oct = /^[0-7]{3,4}$/.test(s) ? s.slice(-3) : (() => { const m = s.replace(/^-/, "").padEnd(9, "-").slice(0, 9); return [0, 3, 6].map((i) => (m[i] === "r" ? 4 : 0) + (m[i + 1] === "w" ? 2 : 0) + (m[i + 2] === "x" ? 1 : 0)).join(""); })();
    const sym = [...oct].map((d0) => `${+d0 & 4 ? "r" : "-"}${+d0 & 2 ? "w" : "-"}${+d0 & 1 ? "x" : "-"}`).join("");
    const who = [km("Owner"), km("Group"), km("Others")];
    return { parts: [{ stats: [[km("Octal"), oct], [km("Symbolic"), sym], [km("Command"), `chmod ${oct} file`]] }, { table: { head: [km("Who"), km("Read"), km("Write"), km("Execute")], rows: [...oct].map((d0, i) => [who[i], +d0 & 4 ? "✓" : "", +d0 & 2 ? "✓" : "", +d0 & 1 ? "✓" : ""]) } }] };
  } }),
  d({ slug: "code-to-image", name: "Code to Image", desc: "A shareable image of your code in a window frame", sample: "function greet(name) {\n  return `Hello, ${name}!`;\n}\n\nconsole.log(greet(\"AllKit\"));", opts: [sel("theme", "Theme", [["dark", "Dark"], ["light", "Light"]]), col("bg", "Background", "#c4b5fd"), nm("pad", "Padding", 48, 0, 1000), tx("title", "Title", "index.js"), nm("fs", "Font size", 14, 6, 96, 1, "px")], run: ({ text, o }) => {
    const dark = o.theme === "dark";
    const L = text.replace(/\t/g, "  ").split("\n");
    // Monospace advance and line height scale with the font size (8.6 and 22 at 14 px).
    const fs = Math.min(96, Math.max(6, +o.fs || 14)), cw = fs * 0.615, lh = fs * 1.57, pad = +o.pad;
    const w = Math.max(320, Math.ceil(Math.max(...L.map((l) => l.length)) * cw) + 48), h = Math.ceil(42 + fs + (L.length - 1) * lh + Math.max(30, fs * 2.1));
    const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const KW = /\b(const|let|var|function|return|if|else|for|while|import|from|export|class|new|async|await|def|public|private|static|true|false|null|undefined|this)\b/g;
    const colorize = (l: string) => esc(l).replace(/(&quot;|"[^"]*"|'[^']*'|`[^`]*`)/g, `<tspan fill="${dark ? "#a6e3a1" : "#1a7f37"}">$1</tspan>`).replace(KW, `<tspan fill="${dark ? "#cba6f7" : "#8250df"}">$1</tspan>`).replace(/(\/\/.*)$/, `<tspan fill="${dark ? "#7f849c" : "#6e7781"}">$1</tspan>`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w + pad * 2}" height="${h + pad * 2}"><rect width="100%" height="100%" fill="${o.bg}"/><g transform="translate(${pad} ${pad})"><rect width="${w}" height="${h}" rx="12" fill="${dark ? "#1e1e2e" : "#ffffff"}"/><circle cx="20" cy="20" r="6" fill="#ff5f57"/><circle cx="40" cy="20" r="6" fill="#febc2e"/><circle cx="60" cy="20" r="6" fill="#28c840"/><text x="${w / 2}" y="24" font-family="system-ui,sans-serif" font-size="12" text-anchor="middle" fill="${dark ? "#9399b2" : "#57606a"}">${esc(String(o.title))}</text><text font-family="ui-monospace,Menlo,Consolas,monospace" font-size="${fs}" fill="${dark ? "#cdd6f4" : "#24292f"}" xml:space="preserve">${L.map((l, i) => `<tspan x="24" y="${42 + fs + i * lh}">${colorize(l) || " "}</tspan>`).join("")}</text></g></svg>`;
    return { svg, name: "code.svg" };
  } }),
  d({ slug: "line-ending-converter", name: "Line Ending Converter", desc: "Convert between LF, CRLF and CR line endings", sample: "one\ntwo\nthree", opts: [sel("to", "Convert to", [["lf", "LF (Unix, macOS)"], ["crlf", "CRLF (Windows)"], ["cr", "CR (classic Mac)"]]), sel("end", "Last line", [["keep", "As it is"], ["add", "Ends with a line break"], ["drop", "No line break at the end"]]), tog("trim", "Remove spaces at line ends")], run: ({ text, o }) => { let s = text.replace(/\r\n?|\n/g, "\n"); if (o.trim) s = s.replace(/[ \t]+$/gm, ""); if (o.end === "add" && s && !s.endsWith("\n")) s += "\n"; if (o.end === "drop") s = s.replace(/\n+$/, ""); const out = o.to === "crlf" ? s.replace(/\n/g, "\r\n") : o.to === "cr" ? s.replace(/\n/g, "\r") : s; return { text: out, name: "converted.txt" }; } }),
  d({ slug: "string-escape", name: "String Escaper", desc: "Escape text for JavaScript, JSON, SQL, CSV, regex or shell", sample: `It's "quoted"\nwith a tab\there`, opts: [sel("for", "Escape for", [["js", "JavaScript"], ["sql", "SQL"], ["csv", "CSV"], ["shell", "Shell (single quotes)"], ["xml", "XML"]])], run: ({ text, o }) => ({ js: JSON.stringify(text).slice(1, -1).replace(/'/g, "\\'"), sql: `'${text.replace(/'/g, "''")}'`, csv: `"${text.replace(/"/g, '""')}"`, shell: `'${text.replace(/'/g, "'\\''")}'`, xml: text.replace(/[&<>"']/g, (c) => ENTITIES[c].replace("&#39;", "&apos;")) })[o.for as "js"] }),
  d({ slug: "number-formatter-dev", name: "Number Base Converter (Dev)", desc: "Any integer in binary, octal, decimal, hex and base 36", sample: "255", opts: [own(sel("from", "Input base", [["10", "Decimal"], ["16", "Hex"], ["2", "Binary"], ["8", "Octal"], ["36", "Base 36"]]), { kind: "number", min: 2, max: 36, default: "3" })], run: ({ text, o }) => {
    const from = Math.round(Number(o.from)), t = text.trim();
    // Any base from 2 to 36, digit by digit (BigInt only reads 2, 8, 10 and 16, and base 36 never did).
    let v = BigInt(0);
    if (t) {
      if ([2, 8, 10, 16].includes(from)) v = BigInt(from === 10 ? t : `0${{ 16: "x", 2: "b", 8: "o" }[from as 16]}${t.replace(/^0[xbo]/i, "")}`);
      else {
        const neg = t.startsWith("-");
        for (const ch of (neg ? t.slice(1) : t).toLowerCase()) { const d = parseInt(ch, 36); if (!(d < from)) return { error: km("\"{ch}\" isn't a digit in base {base}.", { ch, base: from }) }; v = v * BigInt(from) + BigInt(d); }
        if (neg) v = -v;
      }
    }
    const extra: [string, string][] = [2, 8, 10, 16, 36].includes(from) ? [] : [[km("Base {n}", { n: from }), v.toString(from)]];
    return { stats: [[km("Decimal"), v.toString(10)], [km("Hex"), v.toString(16).toUpperCase()], [km("Binary"), v.toString(2)], [km("Octal"), v.toString(8)], [km("Base {n}", { n: 36 }), v.toString(36)], ...extra] };
  } }),
];

// Data formats are converted on the Data family's Convert Data (lib/kit/data.ts), which
// these do the work for; their pages are its pairs now.
const DATA_FORMATS = ["yaml-json", "json-to-yaml", "xml-to-json", "json-to-xml", "csv-to-sql", "json-to-sql"];
export const DATA_FORMAT_TOOLS: Record<string, KitTool> = Object.fromEntries(DATA_FORMATS.map((s) => [s, DEV_TOOLS.find((t) => t.slug === s)!]));
for (const s of DATA_FORMATS) DEV_TOOLS.splice(DEV_TOOLS.findIndex((t) => t.slug === s), 1);

// ── Convert Text & Codes: text to binary, hex, octal, decimal, code points or Unicode
// escapes and back, or one of those straight to another (read as text on the way). Each
// one's own tool does its part; their pages are this tool set to the pair.
const CODE_TOOLS = ["binary-converter", "ascii-converter", "octal-converter", "unicode-converter", "code-point-converter", "hex-encoder", "hex-decoder"];
const codeTool: Record<string, KitTool> = Object.fromEntries(CODE_TOOLS.map((s) => [s, DEV_TOOLS.find((t) => t.slug === s)!]));
const codeAt = DEV_TOOLS.findIndex((t) => t.slug === "hex-encoder");
for (const s of CODE_TOOLS) DEV_TOOLS.splice(DEV_TOOLS.findIndex((t) => t.slug === s), 1);
const CODES: [string, string][] = [["text", "Text"], ["binary", "Binary"], ["hex", "Hex"], ["octal", "Octal"], ["dec", "Decimal codes"], ["cp", "Code points (U+)"], ["esc", "Unicode escapes"]];
const step = async (slug: string, text: string, o: Vals): Promise<string> => {
  const t = codeTool[slug];
  const r = await t.run!({ text, text2: "", files: [], progress: () => {}, o: { ...Object.fromEntries((t.opts ?? []).map((x) => [x.key, x.default])), ...o } });
  if (typeof r === "string") return r;
  if (typeof r === "object" && "error" in r) throw new Error(r.error);
  if (typeof r === "object" && "text" in r) return r.text;
  throw new Error(km("That couldn't be read."));
};
const codeConv: KitTool = d({
  slug: "text-code-converter", name: "Convert Text & Codes", desc: "Text to binary, hex, octal, decimal codes, U+ code points or Unicode escapes, and back, or one straight to another", featured: true,
  keywords: "text to binary binary to text hex to text text to hex ascii octal unicode code point escape converter", sample: "Hi ✓",
  opts: [
    sel("from", "From", CODES, "text"), sel("to", "Convert to", CODES, "binary"),
    { ...sel("bsep", "Between bytes", [[" ", "Space"], ["", "Nothing"], ["\n", "New line"], [", ", "Comma"]]), when: { key: "to", is: ["binary"] } } as Opt,
    { ...sel("unit", "Group as", [["8", "Bytes of UTF-8 (8 bits)"], ["16", "UTF-16 code units (16 bits)"], ["cp", "Code points (as many bits as needed)"]]), when: { key: "to", is: ["binary"] } } as Opt,
    { ...tog("prefix", "Prefix each with 0b"), when: { key: "to", is: ["binary"] } } as Opt,
    { ...own(sel("hsep", "Separator", [[" ", "Space"], ["", "None"], [":", "Colon"], ["\\x", "\\x prefix"]]), { kind: "text", placeholder: "Any separator, like - or ,", default: "-" }), when: { key: "to", is: ["hex"] } } as Opt,
    { ...tog("upper", "Uppercase"), when: { key: "to", is: ["hex"] } } as Opt,
    { ...sel("efmt", "Format", [["js", "JavaScript \\u{…}"], ["json", "JSON \\uXXXX"], ["css", "CSS \\XXXX"], ["html", "HTML &#x…;"], ["py", "Python \\U…"]]), when: { key: "to", is: ["esc"] } } as Opt,
    { ...sel("enc", "Read the bytes as", [["utf-8", "UTF-8"], ["utf-16le", "UTF-16 LE"], ["utf-16be", "UTF-16 BE"], ["windows-1252", "Windows-1252 / Latin-1"]]), when: { key: "from", is: ["hex"] } } as Opt,
  ],
  run: async ({ text, o }) => {
    if (!text) return "";
    try {
      const from = String(o.from), to = String(o.to);
      const plain = from === "text" ? text
        : from === "binary" ? await step("binary-converter", text, { dir: "dec" })
        : from === "hex" ? await step("hex-decoder", text, { enc: o.enc, file: false })
        : from === "octal" ? await step("octal-converter", text, { dir: "dec" })
        : from === "dec" ? await step("ascii-converter", text, { dir: "dec" })
        : from === "cp" ? await step("code-point-converter", text, { dir: "dec" })
        : await step("unicode-converter", text, { fmt: "dec" });
      return to === "text" ? plain
        : to === "binary" ? step("binary-converter", plain, { dir: "enc", sep: o.bsep, unit: o.unit, prefix: o.prefix })
        : to === "hex" ? step("hex-encoder", plain, { sep: o.hsep, upper: o.upper })
        : to === "octal" ? step("octal-converter", plain, { dir: "enc" })
        : to === "dec" ? step("ascii-converter", plain, { dir: "enc" })
        : to === "cp" ? step("code-point-converter", plain, { dir: "enc" })
        : step("unicode-converter", plain, { fmt: o.efmt });
    } catch (e) { return { error: (e as Error).message }; }
  },
});
codeConv.convert = { from: "from", to: "to" };
DEV_TOOLS.splice(codeAt, 0, codeConv);
const codePair = (slug: string, set: Vals, sample?: string) => { const t = codeTool[slug]; return { ...pairOf(codeConv, slug, t.name, t.desc, set, t.keywords), ...(sample ?? t.sample ? { sample: sample ?? t.sample } : {}) }; };
DEV_TOOLS.push(
  codePair("binary-converter", { from: "text", to: "binary" }),
  codePair("ascii-converter", { from: "text", to: "dec" }),
  codePair("octal-converter", { from: "text", to: "octal" }),
  codePair("unicode-converter", { from: "text", to: "esc" }),
  codePair("code-point-converter", { from: "text", to: "cp" }),
  codePair("hex-encoder", { from: "text", to: "hex" }),
  codePair("hex-decoder", { from: "hex", to: "text" }),
);
