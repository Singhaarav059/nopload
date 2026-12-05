// YAML for config files: block maps and lists, flow [ ] and { }, quoted and
// plain scalars, | and > blocks, comments and --- documents. Not anchors,
// tags or complex keys. stringify writes YAML 1.2 that round-trips.
import { km } from "../msg";

type Y = unknown;

const scalar = (raw: string): Y => {
  const s = raw.trim();
  if (s === "" || s === "~" || s === "null" || s === "Null" || s === "NULL") return null;
  if (/^(true|True|TRUE)$/.test(s)) return true;
  if (/^(false|False|FALSE)$/.test(s)) return false;
  if (/^[-+]?(\d[\d_]*)(\.\d*)?([eE][-+]?\d+)?$/.test(s)) return Number(s.replace(/_/g, ""));
  if (/^0x[0-9a-fA-F]+$/.test(s)) return parseInt(s, 16);
  if (/^[-+]?\.(inf|Inf|INF)$/.test(s)) return s.startsWith("-") ? -Infinity : Infinity;
  if (s.startsWith('"')) return JSON.parse(s);
  if (s.startsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
  if (s.startsWith("[") || s.startsWith("{")) return flow(s);
  return s;
};

// Flow collections: turn them into JSON by quoting bare words.
function flow(s: string): Y {
  let out = "";
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '"') { const j = s.indexOf('"', i + 1); out += s.slice(i, j + 1); i = j + 1; continue; }
    if (c === "'") { const j = s.indexOf("'", i + 1); out += JSON.stringify(s.slice(i + 1, j)); i = j + 1; continue; }
    if ("[]{},:".includes(c) || /\s/.test(c)) { out += c; i++; continue; }
    let j = i;
    while (j < s.length && !"[]{},".includes(s[j]) && !(s[j] === ":" && /\s/.test(s[j + 1] ?? " "))) j++;
    out += JSON.stringify(scalar(s.slice(i, j)));
    i = j;
  }
  return JSON.parse(out);
}

const stripComment = (l: string) => {
  let q: string | null = null;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (q) { if (c === "\\" && q === '"') i++; else if (c === q && q === "'" && l[i + 1] === "'") i++; else if (c === q) q = null; continue; }
    // A quote opens a string only at the start of a scalar: the ' in "it's" is a letter.
    if ((c === '"' || c === "'") && (i === 0 || /[\s:[{,-]/.test(l[i - 1]))) q = c;
    else if (c === "#" && (i === 0 || /\s/.test(l[i - 1]))) return l.slice(0, i);
  }
  return l;
};

export function parseYaml(src: string): Y {
  const docs = src.replace(/\r\n?/g, "\n").split(/^---\s*$/m).filter((d) => d.trim() && d.trim() !== "...");
  const parsed = docs.map(parseDoc);
  return parsed.length > 1 ? parsed : parsed[0] ?? null;
}

function parseDoc(src: string): Y {
  const raw = src.split("\n");
  const L: { ind: number; text: string; n: number }[] = [];
  raw.forEach((l, n) => {
    const t = stripComment(l).replace(/\s+$/, "");
    if (t.trim()) L.push({ ind: t.length - t.trimStart().length, text: t.trim(), n });
  });
  let i = 0;
  // A list item: "- x", or a bare "-" whose value is on the lines below.
  const item = (t: string) => t.startsWith("- ") || t === "-";
  const block = (ind: number): Y => {
    if (i >= L.length) return null;
    if (item(L[i].text)) return seq(L[i].ind);
    if (/^[^"'[{][^:]*:(\s|$)|^"[^"]*":(\s|$)|^'[^']*':(\s|$)/.test(L[i].text)) return map(L[i].ind);
    const v = scalar(L[i].text);
    i++;
    void ind;
    return v;
  };
  const multiline = (style: string, parentInd: number) => {
    const out: string[] = [];
    let ind = -1;
    const start = L[i]?.n ?? 0;
    let n = start;
    // Read the raw lines (blank lines count) until indentation drops.
    while (n < raw.length) {
      const l = raw[n];
      if (l.trim() === "") { out.push(""); n++; continue; }
      const li = l.length - l.trimStart().length;
      if (li <= parentInd) break;
      if (ind < 0) ind = li;
      out.push(l.slice(ind));
      n++;
    }
    while (i < L.length && L[i].n < n) i++;
    while (out.length && out[out.length - 1] === "") out.pop();
    const keep = style.includes("+"), strip = style.includes("-");
    let text = style.startsWith("|") ? out.join("\n") : out.join("\n").replace(/([^\n])\n(?!\n)/g, "$1 ");
    if (!strip) text += "\n";
    if (keep) text += "";
    return text;
  };
  const value = (rest: string, ind: number): Y => {
    if (rest === "") {
      if (i < L.length && (L[i].ind > ind || (L[i].ind === ind && item(L[i].text)))) return block(L[i].ind);
      return null;
    }
    if (/^[|>][+-]?$/.test(rest)) return multiline(rest, ind);
    return scalar(rest);
  };
  const map = (ind: number) => {
    const o: Record<string, Y> = {};
    while (i < L.length && L[i].ind === ind && !item(L[i].text)) {
      const m = L[i].text.match(/^("(?:[^"\\]|\\.)*"|'[^']*'|[^:]+?)\s*:(?:\s+(.*))?$/);
      if (!m) throw new Error(km("Line {n}: expected \"key: value\"", { n: L[i].n + 1 }));
      const key = String(scalar(m[1]));
      i++;
      o[key] = value((m[2] ?? "").trim(), ind);
    }
    return o;
  };
  const seq = (ind: number) => {
    const a: Y[] = [];
    while (i < L.length && L[i].ind === ind && item(L[i].text)) {
      const rest = L[i].text.slice(1).trim();
      if (/^[^"'[{][^:]*:(\s|$)/.test(rest)) {
        // "- key: value" starts a map indented at the dash's content.
        L[i] = { ...L[i], ind: ind + 2, text: rest };
        a.push(map(ind + 2));
      } else {
        i++;
        a.push(value(rest, ind));
      }
    }
    return a;
  };
  return block(0);
}

const needsQuote = (s: string) =>
  s === "" || /^[\s-?:,[\]{}#&*!|>'"%@`]|[:#]\s|\s#|:$|\s$|^(true|false|null|yes|no|on|off|~)$/i.test(s) || /^[-+]?(\d|\.\d)/.test(s) || s.includes("\n");

export function stringifyYaml(v: Y, ind = 0): string {
  const pad = " ".repeat(ind);
  if (v === null || v === undefined) return "null";
  if (typeof v === "string") {
    if (v.includes("\n") && !/^\s/.test(v)) return `|${v.endsWith("\n") ? "" : "-"}\n${v.replace(/\n$/, "").split("\n").map((l) => pad + "  " + l).join("\n")}`;
    return needsQuote(v) ? JSON.stringify(v) : v;
  }
  if (typeof v !== "object") return String(v);
  if (Array.isArray(v)) {
    if (!v.length) return "[]";
    return v.map((x) => {
      const s = stringifyYaml(x, ind + 2);
      return Array.isArray(x) && x.length ? `${pad}-\n${s}` : `${pad}- ${typeof x === "object" && x !== null && !Array.isArray(x) && Object.keys(x).length ? s.trimStart() : s}`;
    }).join("\n");
  }
  const e = Object.entries(v as Record<string, Y>);
  if (!e.length) return "{}";
  return e.map(([k, x]) => {
    const key = needsQuote(k) ? JSON.stringify(k) : k;
    if (x && typeof x === "object" && (Array.isArray(x) ? x.length : Object.keys(x).length)) return `${pad}${key}:\n${stringifyYaml(x, Array.isArray(x) ? ind : ind + 2)}`;
    return `${pad}${key}: ${stringifyYaml(x, ind + 2)}`;
  }).join("\n");
}
