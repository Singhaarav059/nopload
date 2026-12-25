import { type KitTool, type Out, type Ctx, type Vals, type Opt, fmt, sel, tog, nm, num, rg, tx, ta, own, jsonProblem, batchSome, pairOf } from "./types";
import { km } from "./msg";
import { table, toCsv, duplicateRows, parseCsv, inspectCsv, joinTables, columnType, isNum, toNum, stats, numbersIn, type Table } from "./lib/csv";
import { chart, histogram } from "./lib/chart";
import { quality, type Fixes } from "./lib/quality";
import { flatten, DATA_FORMAT_TOOLS } from "./developer";
import { formatJsonLossless, parseJsonLossless, printJsonLossless, type JsonNode } from "./lib/json-format";

const CSV = `id,name,city,age,salary,joined
1,Ada Lovelace,London,36,82000,2021-03-14
2,Lin Mei,Oslo,29,,2022-07-01
3,Mo Salah,Rome,41,91000,2019-11-23
4, Priya Shah ,Mumbai,33,64000,2023-01-09
2,Lin Mei,Oslo,29,,2022-07-01
5,Diego Silva,,27,58000,2024-05-30
6,Yuki Tanaka,Tokyo,38,99000,2020-02-17`;
const JSON_SAMPLE = `[{"id":1,"name":"Ada","city":"London","tags":["math","code"],"meta":{"active":true}},{"id":2,"name":"Lin","city":"Oslo","tags":[],"meta":{"active":false}}]`;

const c = (x: Omit<KitTool, "family" | "input" | "live"> & Partial<Pick<KitTool, "input" | "live">>): KitTool =>
  ({ family: "data", input: "text", live: true, sample: CSV, ...x });

const hdr = tog("header", "First row is the header", true);
const delimOpt = own(sel("delim", "Delimiter", [["", "Detect"], [",", "Comma"], ["\t", "Tab"], [";", "Semicolon"], ["|", "Pipe"]]), { kind: "text", placeholder: "Any character or text", default: ":" });
const T = (text: string, o: Record<string, unknown>): Table => table(text, String(o.delim ?? "") || undefined, o.header !== false);
function meanToken(raw: string, style: string): number | null {
  const v = raw.trim();
  const comma = style === "eu" || style === "plain-comma";
  const grouped = style === "us" || style === "eu";
  const decimal = comma ? "," : "\\.";
  const group = comma ? "\\." : ",";
  const integer = grouped ? "(?:\\d+|\\d{1,3}(?:" + group + "\\d{3})+)" : "\\d+";
  const pat = new RegExp("^[+-]?(?:" + integer + "(?:" + decimal + "\\d*)?|" + decimal + "\\d+)(?:[eE][+-]?\\d+)?$");
  if (!pat.test(v)) return null;
  const n = Number((grouped ? v.split(comma ? "." : ",").join("") : v).replace(comma ? "," : ".", "."));
  return Number.isFinite(n) ? n : null;
}
function numericLike(raw: string): boolean {
  const v = raw.trim();
  return /^[+-]?(?:\d|[.,]\d)[\d.,\s_\u2019']*(?:[eE][+-]?\d*)?$/.test(v) || /^[+-]?Infinity$/i.test(v);
}
function meanNumber(nums: number[]): number | null {
  if (!nums.length) return null;
  let scale=0;
  for (const n of nums) scale=Math.max(scale,Math.abs(n));
  if (!scale) return 0;
  let sum=0;
  for (const n of nums) sum+=n/scale;
  return Math.max(-1,Math.min(1,sum/nums.length))*scale;
}
// Merge CSV Files, join mode: the first file keeps all its columns, each later file adds its own beside the matching key.
function colAt(t: Table, spec: string): number {
  const s = spec.trim();
  if (!s) return -1;
  const byName = t.head.findIndex((h) => h.trim().toLowerCase() === s.toLowerCase());
  return byName >= 0 ? byName : /^\d+$/.test(s) ? +s - 1 : -1;
}
function joinFiles(files: File[], ts: Table[], o: Vals): Out {
  const k1 = String(o.key).trim() ? colAt(ts[0], String(o.key)) : 0;
  if (k1 < 0 || k1 >= ts[0].head.length) return { error: km("No column “{name}” in {file}. Columns: {cols}", { name: String(o.key), file: files[0].name, cols: ts[0].head.join(", ") }) };
  let acc = ts[0], unmatched = 0, fuzzy = 0, unused = 0;
  const report: string[][] = [], pairs: (string | number)[][] = [];
  const match = String(o.keyMatch ?? (o.fuzzy ? "fuzzy" : "exact")), duplicates = String(o.duplicates ?? (o.all ? "all" : "review"));
  const composite = Boolean(o.composite);
  const specs = (value: unknown) => String(value ?? "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const additional = composite ? specs(o.keys) : [];
  const additionalOther = composite ? specs(o.keys2) : [];
  if (composite && match === "fuzzy") return { error: km("Multiple key columns need Exact keys or normalized matching.") };
  if (composite && (!additional.length || (additionalOther.length > 0 && additionalOther.length !== additional.length))) return { error: km("Enter additional key columns in matching order. Both lists must have the same length, or leave the second list blank.") };
  const keyParts = additional.map((name) => colAt(ts[0], name));
  const invalidKeys = (keys: number[], header: string[]) => keys.some((i) => i < 0 || i >= header.length) || new Set(keys).size !== keys.length;
  const keyError = (name: string, cols: string[]) => ({ error: km("Check the key columns in {file}. Use distinct names or column numbers. Columns: {cols}", { file: name, cols: cols.join(", ") }) });
  if (invalidKeys([k1, ...keyParts], ts[0].head)) return keyError(files[0].name, ts[0].head);
  for (let i = 1; i < ts.length; i++) {
    const spec = String(o.key2).trim(), k2 = spec ? colAt(ts[i], spec) : colAt(ts[i], acc.head[k1]);
    if (k2 < 0 || k2 >= ts[i].head.length) return { error: km("No key column in {file}. Name it under “Key column in the other files”. Columns: {cols}", { file: files[i].name, cols: ts[i].head.join(", ") }) };
    const otherKeyParts = (additionalOther.length ? additionalOther : keyParts.map((j) => ts[0].head[j])).map((name) => colAt(ts[i], name));
    if (invalidKeys([k2, ...otherKeyParts], ts[i].head)) return keyError(files[i].name, ts[i].head);
    const label = (row: string[], primary: number, rest: number[]) => rest.length ? JSON.stringify([primary, ...rest].map((j) => row[j] ?? "")) : row[primary] ?? "";
    const j = joinTables(acc, ts[i], {
      key: k1, keyOther: k2, keyParts, otherKeyParts, kind: o.kind as "left" | "inner" | "full",
      exact: match === "exact", fuzzy: match === "fuzzy", threshold: Math.min(1, Math.max(0.5, num(o.confidence, 84) / 100)),
      all: duplicates === "all", reviewDuplicates: duplicates === "review", maxRows: 200_000,
    });
    if (j.rowLimitExceeded) return { error: km("Joining {file} would produce more than {n} rows. Use unique keys, first match only, or smaller batches.", { file: files[i].name, n: "200,000" }) };
    if (j.conflicts.length) {
      const head = [km("File"), km("Key"), km("Problem"), km("Matches"), km("Candidate keys")];
      const rows = j.conflicts.map(({ key, matches, reason, candidates }) => [
        files[i].name, key, reason === "tie" ? km("Equal similarity scores") : km("Duplicate matching key"), String(matches), candidates.join(" · "),
      ]);
      return { parts: [
        { stats: [[km("Join paused"), km("Resolve conflicting keys before exporting joined rows.")], [km("Conflicts"), rows.length]] },
        { table: { head, rows: rows.slice(0, 500) } },
        { text: toCsv([head, ...rows], String(o.delim)), name: "join-conflicts.csv" },
      ] };
    }
    unmatched += j.unmatched.length; unused += j.unused.length; fuzzy += j.fuzzyPairs.length;
    for (const r of j.unmatched) report.push([files[i].name, km("In the first file only"), label(r, k1, keyParts)]);
    for (const r of j.unused) report.push([files[i].name, km("In this file only"), label(r, k2, otherKeyParts)]);
    for (const p of j.fuzzyPairs) pairs.push([p.a, p.b, Math.round(p.score * 100) + "%", files[i].name]);
    acc = { head: j.head, rows: j.rows };
  }
  const parts: Out[] = [{ stats: [[km("Rows"), acc.rows.length], [km("Columns"), acc.head.length], [km("Not found"), unmatched], [km("Matched by similarity"), fuzzy], [km("Unused in the other files"), unused]] }];
  if (pairs.length) parts.push({ table: { head: [km("First file"), km("Matched to"), km("Similarity"), km("File")], rows: pairs.slice(0, 500) } });
  if (report.length) parts.push({ table: { head: [km("File"), km("Problem"), km("Key")], rows: report.slice(0, 500) } });
  parts.push({ table: { head: acc.head, rows: acc.rows.slice(0, 500) } }, { text: toCsv([acc.head, ...acc.rows], String(o.delim)), name: "joined.csv" });
  if (report.length) parts.push({ text: toCsv([[km("File"), km("Problem"), km("Key")], ...report], String(o.delim)), name: "not-matched.csv" });
  return { parts };
}
// A spreadsheet cell as CSV text. Dates (Excel keeps them as UTC) read
// "2024-03-05", or "2024-03-05 14:30:00" when they have a time; formulas give
// their result; rich text its plain text.
export function cellText(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) {
    if (isNaN(v.getTime())) return "";
    const [d, t] = v.toISOString().split("T");
    const time = t.slice(0, 8);
    return time === "00:00:00" ? d : `${d} ${time}`;
  }
  if (typeof v !== "object") return String(v);
  const c = v as { text?: unknown; result?: unknown; richText?: { text: string }[]; error?: string; hyperlink?: string };
  if (c.richText) return c.richText.map((r) => r.text).join("");
  if (c.text != null) return cellText(c.text);
  if ("result" in c) return cellText(c.result);
  if (c.error) return c.error;
  // A formula the file saved without a result reads as empty, not as JSON.
  const f = v as { formula?: string; sharedFormula?: string };
  return f.formula || f.sharedFormula ? "" : JSON.stringify(v);
}
const tableOut = (t: Table, name = "data.csv"): Out => ({ parts: [{ table: { head: t.head, rows: t.rows } }, { text: toCsv([t.head, ...t.rows]), name }] });
const colIndex = (t: Table, name: string) => { const i = colAt(t, name); if (i >= 0 && i < t.head.length) return i; throw new Error(km("No column \"{name}\". Columns: {cols}", { name, cols: t.head.join(", ") })); };
// Use portable names while retaining Unicode group/sheet names. ZIP and
// case-insensitive file systems must not overwrite separately selected data.
function uniqueCsvName(base: string, used: Set<string>): string {
  const safe = base.replace(/[\p{Cc}<>:"/\\|?*]+/gu, "_").replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 100) || "_";
  const stem = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(safe) ? "_" + safe : safe;
  let name = stem + ".csv", suffix = 2;
  const key = () => name.normalize("NFC").toLowerCase();
  while (used.has(key())) name = `${stem}-${suffix++}.csv`;
  used.add(key());
  return name;
}

function excelNumberOrText(value: string): string | number {
  const literal = value.trim();
  // Excel retains 15 significant digits. Don't coerce identifiers, values
  // rounded by Excel, or under-/overflowing numbers into unreliable numbers.
  if (!isNum(literal) || /^[-+]?0\d/.test(literal)) return value;
  const [mantissa] = literal.split(/[eE]/);
  const digits = mantissa.replace(/\D/g, "").replace(/^0+/, "").replace(/0+$/, "");
  const number = Number(literal.replace(/,/g, ""));
  return digits.length <= 15 && Number.isFinite(number)
    && (number === 0 ? !digits.length : Math.abs(number) >= 2.2250738585072014e-308)
    ? number : value;
}
const json = (s: string) => { try { return JSON.parse(s); } catch (e) { throw new Error(jsonProblem(e, s) ?? String(e)); } };
// A flattened value as a cell: an empty {} or [] stays JSON, not "[object Object]".
const cell = (v: unknown) => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

function profile(t: Table) {
  return t.head.map((h, i) => {
    const col = t.rows.map((r) => r[i] ?? "");
    const filled = col.filter((v) => v.trim() !== "");
    const type = columnType(col);
    const s = type === "integer" || type === "number" ? stats(filled.map(toNum)) : null;
    const uniq = new Set(filled).size;
    const top = [...filled.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])[0];
    return [h, type, filled.length, t.rows.length - filled.length, uniq, s ? fmt(s.min) : "", s ? fmt(s.max) : "", s ? fmt(s.mean) : "", s ? fmt(s.median) : "", top ? `${top[0].slice(0, 24)} (${top[1]})` : ""];
  });
}

function inferSchema(v: unknown): unknown {
  if (v === null) return { type: "null" };
  if (Array.isArray(v)) {
    const items = v.map(inferSchema);
    const merged = items.length ? items.reduce((a, b) => mergeSchema(a as Record<string, unknown>, b as Record<string, unknown>)) : {};
    return { type: "array", items: merged };
  }
  if (typeof v === "object") return { type: "object", properties: Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, inferSchema(x)])), required: Object.keys(v as object) };
  if (typeof v === "number") return { type: Number.isInteger(v) ? "integer" : "number" };
  if (typeof v === "string") return /^\d{4}-\d{2}-\d{2}T/.test(v) ? { type: "string", format: "date-time" } : /^\d{4}-\d{2}-\d{2}$/.test(v) ? { type: "string", format: "date" } : /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? { type: "string", format: "uuid" } : /^https?:\/\/\S+$/.test(v) ? { type: "string", format: "uri" } : /^[\w.+-]+@[\w-]+\.[\w.]+$/.test(v) ? { type: "string", format: "email" } : /^https?:\/\//.test(v) ? { type: "string", format: "uri" } : { type: "string" };
  return { type: typeof v };
}
function mergeSchema(a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> {
  if (JSON.stringify(a) === JSON.stringify(b)) return a;
  if (a.type === "object" && b.type === "object") {
    const pa = a.properties as Record<string, Record<string, unknown>>, pb = b.properties as Record<string, Record<string, unknown>>;
    const keys = [...new Set([...Object.keys(pa), ...Object.keys(pb)])];
    return { type: "object", properties: Object.fromEntries(keys.map((k) => [k, pa[k] && pb[k] ? mergeSchema(pa[k], pb[k]) : pa[k] ?? pb[k]])), required: (a.required as string[]).filter((k) => (b.required as string[]).includes(k)) };
  }
  const types = [...new Set([a.type, b.type].flat())];
  return { type: types.length === 1 ? types[0] : types };
}

type DiffOpts = { order?: boolean; ci?: boolean; num?: boolean };
// Arrays compared as sets when order doesn't matter; strings without case; "36" equal to 36.
function canon(v: unknown, o: DiffOpts): unknown {
  if (Array.isArray(v)) { const m = v.map((x) => canon(x, o)); return o.order ? m.map((x) => JSON.stringify(x)).sort().map((x) => JSON.parse(x)) : m; }
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon((v as Record<string, unknown>)[k], o)]));
  if (typeof v === "string") { if (o.num && v.trim() !== "" && Number.isFinite(+v)) return +v; return o.ci ? v.toLowerCase() : v; }
  return v;
}
function jsonDiff(a: unknown, b: unknown, path = "$", out: (string | number)[][] = []) {
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    for (const k of keys) {
      const p = Array.isArray(a) ? `${path}[${k}]` : `${path}.${k}`;
      if (!(k in (a as object))) out.push(["Added", p, "", JSON.stringify((b as Record<string, unknown>)[k])]);
      else if (!(k in (b as object))) out.push(["Removed", p, JSON.stringify((a as Record<string, unknown>)[k]), ""]);
      else jsonDiff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], p, out);
    }
    return out;
  }
  out.push(["Changed", path, JSON.stringify(a), JSON.stringify(b)]);
  return out;
}

function tree(v: unknown, key?: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const k = key !== undefined ? `<span class="k">${esc(key)}</span>: ` : "";
  if (v && typeof v === "object") {
    const e = Object.entries(v);
    const sum = Array.isArray(v) ? `[${e.length}]` : `{${e.length}}`;
    return `<details open><summary>${k}<span class="m">${sum}</span></summary>${e.map(([kk, x]) => tree(x, kk)).join("")}</details>`;
  }
  const cls = typeof v === "string" ? "s" : typeof v === "number" ? "n" : "b";
  return `<div class="leaf">${k}<span class="${cls}">${esc(JSON.stringify(v))}</span></div>`;
}
const TREE_CSS = `<style>body{font:13.5px/1.6 ui-monospace,monospace;margin:0;padding:12px;color:#1d1d1b}details{margin-left:14px}summary{cursor:pointer;margin-left:-14px}.leaf{margin-left:14px}.k{color:#8250df}.s{color:#1a7f37}.n{color:#0550ae}.b{color:#cf222e}.m{color:#888}@media (prefers-color-scheme:dark){body{background:#1b1b1a;color:#eee}.k{color:#d2a8ff}.s{color:#7ee787}.n{color:#79c0ff}.b{color:#ff7b72}}</style>`;

// Keys written twice in the same object (JSON.parse quietly keeps the last), with their lines. `text` is valid JSON.
export function duplicateKeys(text: string): { key: string; line: number; path: string }[] {
  const out: { key: string; line: number; path: string }[] = [];
  const stack: { obj: boolean; keys: Set<string>; wantKey: boolean; name: string }[] = [];
  let line = 1, last = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\n") line++;
    else if (ch === '"') {
      let j = i + 1; while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      const raw = text.slice(i, j + 1), top = stack[stack.length - 1];
      if (top?.obj && top.wantKey) {
        let k = raw; try { k = JSON.parse(raw); } catch { /* as written */ }
        if (top.keys.has(k)) out.push({ key: k, line, path: [...stack.map((x) => x.name).filter(Boolean), k].join(".").replace(/\.\[\]/g, "[]") });
        top.keys.add(k); top.wantKey = false; last = k;
      }
      i = j;
    } else if (ch === "{" || ch === "[") { const top = stack[stack.length - 1]; stack.push({ obj: ch === "{", keys: new Set(), wantKey: ch === "{", name: top?.obj ? last : top ? "[]" : "" }); }
    else if (ch === "}" || ch === "]") stack.pop();
    else if (ch === ",") { const top = stack[stack.length - 1]; if (top?.obj) top.wantKey = true; }
  }
  return out;
}

function jsonError(text: string, e: Error): Out {
  const msg = jsonProblem(e, text) ?? e.message, lc = msg.match(/line (\d+), column (\d+)/);
  if (!lc) return { error: msg };
  const src = (text.split("\n")[+lc[1] - 1] ?? "").slice(0, 200);
  return { error: `${msg}\n\n${src}\n${" ".repeat(Math.max(0, Math.min(200, +lc[2] - 1)))}^` };
}

export const DATA_TOOLS: KitTool[] = [
  c({ slug: "spreadsheet-editor", name: "Spreadsheet Editor", desc: "Work with spreadsheets like Excel: formulas, formatting, sorting, charts and several sheets; open and save Excel and CSV files, or save as PDF", keywords: "excel xlsx spreadsheet formulas sheets calc workbook table online free", input: "none", custom: "sheet", featured: true }),
  c({ slug: "csv-studio", name: "CSV Studio", desc: "Explore, sort, filter, profile, clean and export tabular data", input: "none", custom: "csv", featured: true }),
  c({ slug: "json-studio", name: "JSON Studio", desc: "Format, validate, explore and convert JSON", sample: JSON_SAMPLE, featured: true, opts: [sel("view", "Show", [["pretty", "Formatted"], ["tree", "Tree"], ["min", "Minified"], ["csv", "As CSV"], ["schema", "JSON Schema"]]), own(sel("ind", "Indent", [["2", "2 spaces"], ["4", "4 spaces"], ["t", "Tab"]]), { kind: "number", min: 0, max: 10, default: "3" })], run: ({ text, o }) => {
    if (o.view !== "tree" && o.view !== "schema" && o.view !== "csv") {
      try { return { text: formatJsonLossless(text, { indent: o.view === "min" ? 0 : o.ind === "t" ? "\t" : +o.ind }), name: "data.json" }; }
      catch (e) { return jsonError(text, e as Error); }
    }
    let v: unknown;
    try { v = json(text); } catch (e) { return jsonError(text, e as Error); }
    if (o.view === "tree") return { html: TREE_CSS + tree(v) };
    if (o.view === "schema") return { text: JSON.stringify({ $schema: "https://json-schema.org/draft/2020-12/schema", ...(inferSchema(v) as object) }, null, 2), name: "schema.json" };
    const rows = ([] as unknown[]).concat(v).map((x) => flatten(x)); const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))]; return tableOut({ head: cols, rows: rows.map((r) => cols.map((k) => cell(r[k]))) });
  } }),
  c({ slug: "json-formatter", name: "JSON Formatter", desc: "Pretty-print JSON with clear errors when it's broken", sample: JSON_SAMPLE, featured: true, opts: [own(sel("ind", "Indent", [["2", "2 spaces"], ["4", "4 spaces"], ["t", "Tab"]]), { kind: "number", min: 0, max: 10, default: "3" }), tog("sort", "Sort keys A to Z"), tog("ascii", "Escape non-English characters (é → \\u00e9)")], run: ({ text, o }) => { try { return { text: formatJsonLossless(text, { indent: o.ind === "t" ? "\t" : +o.ind, sort: !!o.sort, ascii: !!o.ascii }), name: "data.json" }; } catch (e) { return jsonError(text, e as Error); } } }),
  c({ slug: "json-validator", name: "JSON Validator", desc: "Check JSON and point to the exact line and column of an error", sample: `{"name": "Ada", "age": 36,}`, opts: [tog("dups", "Flag keys written twice", true)], run: ({ text, o }) => { try { const v = json(text); const dups = o.dups ? duplicateKeys(text) : []; if (dups.length) return { parts: [{ stats: [[km("Valid"), km("Yes, but with repeated keys")], [km("Repeated keys"), dups.length]] }, { table: { head: [km("Key"), km("Line"), km("Path")], rows: dups.slice(0, 500).map((d) => [d.key, d.line, d.path]) } }, km("Only the last value of a repeated key is kept when the JSON is read.")] }; return { stats: [[km("Valid"), km("Yes ✓")], [km("Type"), Array.isArray(v) ? `array (${v.length})` : typeof v], [km("Keys (top level)"), v && typeof v === "object" ? Object.keys(v).length : 0], [km("Size"), `${new TextEncoder().encode(text).length} B`]] }; } catch (e) { return jsonError(text, e as Error); } } }),
  c({ slug: "json-viewer", name: "JSON Viewer", desc: "Browse JSON as a collapsible tree", sample: JSON_SAMPLE, run: ({ text }) => { try { return { html: TREE_CSS + tree(json(text)) }; } catch (e) { return jsonError(text, e as Error); } } }),
  c({ slug: "json-schema", name: "JSON Schema Generator", desc: "Infer a JSON Schema from sample data: draft, required fields, formats and examples", sample: JSON_SAMPLE, opts: [sel("draft", "Draft", [["2020-12", "2020-12 (latest)"], ["07", "Draft 7 (widest support)"], ["04", "Draft 4"]]), sel("req", "Required fields", [["seen", "Fields present in every sample"], ["none", "None"]]), tog("formats", "Detect formats (email, date, URI, UUID)", true), tog("examples", "Add an example value to each field"), tog("strict", "No extra fields allowed (additionalProperties: false)"), tx("title", "Title", "")], run: ({ text, o }) => {
    const ex = (v: unknown) => (v === null || typeof v !== "object" ? v : undefined);
    const walk = (sc: unknown, sample: unknown): unknown => { if (!sc || typeof sc !== "object") return sc; const x = { ...(sc as Record<string, unknown>) }; if (!o.formats) delete x.format; if (o.examples && ex(sample) !== undefined) x.examples = [sample]; if (x.type === "object" && x.properties) { const props = x.properties as Record<string, unknown>; x.properties = Object.fromEntries(Object.entries(props).map(([k, v]) => [k, walk(v, sample && typeof sample === "object" ? (sample as Record<string, unknown>)[k] : undefined)])); if (o.req === "none") delete x.required; if (o.strict) x.additionalProperties = false; } if (x.type === "array" && x.items) x.items = walk(x.items, Array.isArray(sample) ? sample[0] : undefined); return x; };
    const data = json(text), root = walk(inferSchema(data), data) as Record<string, unknown>;
    const uri = o.draft === "2020-12" ? "https://json-schema.org/draft/2020-12/schema" : `http://json-schema.org/draft-${o.draft}/schema#`;
    return { text: JSON.stringify({ $schema: uri, ...(o.title ? { title: String(o.title) } : {}), ...root }, null, 2), lang: "json", name: "schema.json" };
  } }),
  c({ slug: "json-diff", name: "JSON Diff", desc: "Structural differences between two JSON documents: added, removed and changed, by path", input: "two", inputLabel: "Before", input2Label: "After", sample: `{"name":"Ada","age":36,"tags":["a","b"],"city":"London"}`, sample2: `{"name":"Ada","age":"37","tags":["b","a"],"country":"UK"}`, opts: [tog("order", "Ignore the order of array items"), tog("ci", "Ignore upper/lower case in text"), tog("num", "Treat \"37\" and 37 as the same"), sel("show", "Show", [["all", "Every difference"], ["Added", "Only added"], ["Removed", "Only removed"], ["Changed", "Only changed"]])], run: ({ text, text2, o }) => { const op = { order: !!o.order, ci: !!o.ci, num: !!o.num }; const all = jsonDiff(canon(json(text), op), canon(json(text2), op)); const rows = o.show === "all" ? all : all.filter((r) => r[0] === o.show); if (!all.length) return { stats: [[km("Differences"), km("None: the two are the same")]] }; const said: Record<string, string> = { Added: km("Added"), Removed: km("Removed"), Changed: km("Changed") }; return { parts: [{ stats: [[km("Differences"), all.length], [said.Added, all.filter((r) => r[0] === "Added").length], [said.Removed, all.filter((r) => r[0] === "Removed").length], [said.Changed, all.filter((r) => r[0] === "Changed").length]] }, { table: { head: [km("Change"), km("Path"), km("Before"), km("After")], rows: rows.map(([k, ...rest]) => [said[k] ?? k, ...rest]) }, csv: true }] }; } }),
  c({ slug: "csv-to-json", name: "CSV to JSON", desc: "Rows to an array of objects, with numbers typed", opts: [delimOpt, hdr, tog("types", "Detect numbers and booleans", true), sel("shape", "Shape", [["objects", "Array of objects"], ["arrays", "Array of arrays"], ["columns", "Object of columns"]])], run: ({ text, o }) => {
    const t = T(text, o);
    const val = (v: string) => !o.types ? v : v === "" ? null : isNum(v) && !/^0\d/.test(v.trim()) ? toNum(v) : /^(true|false)$/i.test(v) ? v.toLowerCase() === "true" : v;
    if (o.shape === "arrays") return { text: JSON.stringify([t.head, ...t.rows.map((r) => r.map(val))], null, 2), name: "data.json" };
    // JSON keys must be unique. Reserve source names before suffixing duplicates,
    // so an existing header like "Name (2)" keeps its original value and spelling.
    const reserved = new Set(t.head), nextSuffix = new Map<string, number>();
    const keys = t.head.map((header) => {
      let suffix = nextSuffix.get(header);
      if (suffix === undefined) { nextSuffix.set(header, 2); return header; }
      while (reserved.has(`${header} (${suffix})`)) suffix++;
      const key = `${header} (${suffix})`;
      reserved.add(key);
      nextSuffix.set(header, suffix + 1);
      return key;
    });
    const out = o.shape === "columns" ? Object.fromEntries(keys.map((h, i) => [h, t.rows.map((r) => val(r[i]))])) : t.rows.map((r) => Object.fromEntries(keys.map((h, i) => [h, val(r[i])])));
    return { text: JSON.stringify(out, null, 2), name: "data.json" };
  } }),
  c({ slug: "json-to-csv", name: "JSON to CSV", desc: "An array of objects to CSV, nested fields flattened, columns in the order you want", sample: JSON_SAMPLE, opts: [own(sel("delim", "Delimiter", [[",", "Comma"], ["\t", "Tab"], [";", "Semicolon"]]), { kind: "text", placeholder: "Any character or text", default: ":" }), tx("sep", "Nested field separator", "."), sel("arr", "Lists inside a record", [["flat", "One column per item (tags.0, tags.1)"], ["join", "Joined in one cell"], ["json", "As JSON in one cell"]]), { ...tx("joiner", "Join lists with", "; "), when: { key: "arr", is: ["join"] } }, tx("cols", "Columns (blank = all, in this order)", ""), tog("header", "Header row", true), tog("bom", "Excel-friendly (UTF-8 BOM)")], run: ({ text, o }) => {
    const sep = String(o.sep) || ".";
    let data: JsonNode;
    try { data = parseJsonLossless(text); } catch (e) { return jsonError(text, e as Error); }
    const entries = (node: { entries: { key: string; node: JsonNode }[] }) => Object.entries(Object.fromEntries(node.entries.map(({ key, node }) => [key, node])));
    // Match the converter's existing single-property unwrapping without a parse/stringify round-trip.
    let cur = data;
    for (let i = 0; i < 4 && "entries" in cur; i++) {
      const values = entries(cur);
      if (values.length !== 1) break;
      cur = values[0][1];
    }
    const firstList = "entries" in data ? entries(data).find(([, value]) => "array" in value)?.[1] : undefined;
    const list = "array" in cur ? cur.array : firstList && "array" in firstList ? firstList.array : [data];
    const scalar = (token: string): unknown => /^-?\d/.test(token) ? token : JSON.parse(token);
    const prep = (node: JsonNode): unknown => "token" in node ? scalar(node.token) :
      "entries" in node ? Object.fromEntries(entries(node).map(([key, value]) => [key, prep(value)])) :
      o.arr === "flat" ? node.array.map(prep) :
      o.arr === "join" ? node.array.map((x) => "token" in x ? String(scalar(x.token)) : printJsonLossless(x)).join(String(o.joiner)) :
      printJsonLossless(node);
    const rows = list.map((x) => ("token" in x ? { value: prep(x) } : flatten(prep(x), "", {}, sep))).map((r) =>
      Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/\[(\d+)\]/g, sep + "$1"), v])));
    const all = [...new Set(rows.flatMap((r) => Object.keys(r)))], want = String(o.cols).split(",").map((x) => x.trim()).filter(Boolean);
    const missing = want.filter((k) => !all.includes(k)); if (missing.length) return { error: km("No column called {names}. Columns: {cols}", { names: missing.map((m) => `“${m}”`).join(", "), cols: `${all.slice(0, 20).join(", ")}${all.length > 20 ? "…" : ""}` }) };
    const cols = want.length ? want : all, t = { head: cols, rows: rows.map((r) => cols.map((k) => cell(r[k]))) };
    const csv = toCsv(o.header ? [t.head, ...t.rows] : t.rows, String(o.delim));
    return { parts: [{ table: t }, { text: (o.bom ? "﻿" : "") + csv, name: "data.csv" }] };
  } }),
  c({ slug: "csv-analyzer", name: "CSV Analyzer", desc: "Column types, fill rate, unique values, min, max and mean", opts: [delimOpt, hdr], run: ({ text, o }) => { const t = T(text, o); return { parts: [{ stats: [[km("Rows"), t.rows.length], [km("Columns"), t.head.length], [km("Empty cells"), t.rows.flat().filter((x) => !x.trim()).length], [km("Duplicate rows"), t.rows.length - new Set(t.rows.map((r) => r.join("\u0001"))).size]] }, { table: { head: [km("Column"), km("Type"), km("Filled"), km("Empty"), km("Unique"), km("Min"), km("Max"), km("Mean"), km("Median"), km("Most common")], rows: profile(t) } }] }; } }),
  c({ slug: "csv-cleaner", name: "CSV Cleaner", desc: "Trim spaces, drop empty and duplicate rows, tidy headers", opts: [delimOpt, tog("trim", "Trim cells", true), tog("empty", "Drop empty rows", true), tog("dupes", "Drop duplicate rows", true), tog("snake", "snake_case headers"), tog("emptyCols", "Drop empty columns")], run: ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    let rows = t.rows.map((r) => (o.trim ? r.map((x) => x.trim().replace(/\s{2,}/g, " ")) : r));
    if (o.empty) rows = rows.filter((r) => r.some((x) => x.trim()));
    if (o.dupes) { const seen = new Set<string>(); rows = rows.filter((r) => { const k = JSON.stringify(r); if (seen.has(k)) return false; seen.add(k); return true; }); }
    let head = t.head.map((h, i) => (o.snake ? (h.trim().normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "_").replace(/^_|_$/g, "") || `column_${i + 1}`) : h.trim()));
    if (o.emptyCols) { const keep = head.map((_, i) => rows.some((r) => r[i]?.trim())); head = head.filter((_, i) => keep[i]); rows = rows.map((r) => r.filter((_, i) => keep[i])); }
    return { parts: [{ stats: [[km("Rows before"), t.rows.length], [km("Rows after"), rows.length]] }, ...([tableOut({ head, rows }, "clean.csv")] as Out[])] };
  } }),
  c({ slug: "csv-chart", name: "CSV Charts", desc: "Bar, line, area, scatter, pie and histogram charts from a CSV", opts: [delimOpt, sel("kind", "Chart", [["bar", "Bar"], ["line", "Line"], ["area", "Area"], ["scatter", "Scatter"], ["pie", "Pie"], ["donut", "Donut"], ["hist", "Histogram"]]), tx("x", "Label column", "name"), tx("y", "Value columns (comma separated)", "salary"), tx("title", "Title", ""), nm("bins", "Histogram bins", 10, 2, 60), nm("w", "Width", 840, 240, 8000, 10, "px"), nm("h", "Height", 460, 200, 8000, 10, "px")], run: ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    const ys = String(o.y).split(",").map((s) => s.trim()).filter(Boolean).map((n) => colIndex(t, n));
    if (o.kind === "hist") return { svg: histogram(t.rows.map((r) => toNum(r[ys[0]] ?? "")).filter(Number.isFinite), +o.bins, String(o.title), { w: +o.w, h: +o.h }), name: "chart.svg" };
    const xi = colIndex(t, String(o.x));
    return { svg: chart(String(o.kind), t.rows.map((r) => r[xi]), ys.map((i) => ({ name: t.head[i], values: t.rows.map((r) => toNum(r[i] ?? "") || 0) })), String(o.title), { w: +o.w, h: +o.h }), name: "chart.svg" };
  } }),
  c({ slug: "csv-duplicates", name: "CSV Duplicate Finder", desc: "Find and remove duplicate rows, by all or chosen columns", opts: [delimOpt, tx("cols", "Compare columns (empty = all)", "name,city"), sel("keep", "Output", [["unique", "Rows without duplicates"], ["last", "Keep last matching row"], ["dupes", "Only the duplicates"]])], run: ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    const idx = String(o.cols).trim() ? String(o.cols).split(",").map((s) => colIndex(t, s)) : t.head.map((_, i) => i);
    const { rows, duplicates } = duplicateRows(t.rows, idx, o.keep);
    return { parts: [{ stats: [[km("Rows"), t.rows.length], [km("Duplicate rows"), duplicates]] }, tableOut({ head: t.head, rows }, "deduped.csv")] };
  } }),
  c({ slug: "csv-missing", name: "CSV Missing Values", desc: "Find empty cells, and fill or drop them", opts: [delimOpt, sel("act", "Then", [["report", "Just report"], ["drop", "Drop rows with gaps"], ["fill", "Fill with a value"], ["mean", "Fill numbers with the column mean"]]), { ...sel("meanFormat", "Number format", [["us", "1,234.56"], ["eu", "1.234,56"], ["plain-dot", "1234.56"], ["plain-comma", "1234,56"]]), when: { key: "act", is: ["mean"] } }, tx("fill", "Fill value", "N/A")], run: ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    const missing = t.head.map((h, i) => [h, t.rows.filter((r) => !(r[i] ?? "").trim()).length, `${fmt((t.rows.filter((r) => !(r[i] ?? "").trim()).length / Math.max(1, t.rows.length)) * 100, 1)}%`]);
    const report: Out = { table: { head: [km("Column"), km("Missing"), km("Share")], rows: missing } };
    if (o.act === "report") return report;
    let rows = t.rows;
    if (o.act === "drop") rows = rows.filter((r) => r.every((x) => x.trim()));
    else if (o.act === "mean") {
      const requested = String(o.meanFormat ?? "us");
      const style = ["us", "eu", "plain-dot", "plain-comma"].includes(requested) ? requested : "us";
      const comma = style === "eu" || style === "plain-comma";
      const fills = t.head.map(() => String(o.fill));
      for (let i = 0; i < t.head.length; i++) {
        if (!rows.some((r) => !(r[i] ?? "").trim())) continue;
        const nums: number[] = [];
        let invalid = 0;
        for (const r of rows) {
          const raw = r[i] ?? "";
          if (!raw.trim()) continue;
          const parsed = meanToken(raw, style);
          if (parsed !== null) nums.push(parsed);
          else if (numericLike(raw)) invalid++;
        }
        if (invalid) return { error: km("Column {col}: {n} values do not match the selected number format. Check the number format.", { col: t.head[i], n: invalid }) };
        const mean = meanNumber(nums);
        if (mean !== null) {
          const rounded = String(+mean.toFixed(4));
          fills[i] = comma ? rounded.replace(".", ",") : rounded;
        }
      }
      rows = rows.map((r) => r.map((x, i) => x.trim() ? x : fills[i]));
    } else rows = rows.map((r) => r.map((x) => x.trim() ? x : String(o.fill)));
    return { parts: [report, tableOut({ head: t.head, rows }, "filled.csv")] };
  } }),
  // One report for everything that's wrong with a table, then a cleaned copy (src/lib/kit/lib/quality.ts).
  c({ slug: "data-quality-report", name: "Data Quality Report", desc: "Missing values, wrong types, outliers, duplicates, stray spaces and spelling variants in a CSV, with the lines and a cleaned copy",
    sample: `id,name,city,age,salary,joined
1,Ada Lovelace,London,36,82000,2021-03-14
2,Lin Mei,Oslo,29,N/A,2022-07-01
3,Mo Salah,Rome,41,91000,2019-11-23
4, Priya Shah ,Mumbai,33,64000,2023-01-09
2,Lin Mei,Oslo,29,N/A,2022-07-01
5,Diego Silva,,27,58000,2024-05-30
6,Yuki Tanaka,tokyo,thirty,99000,17/02/2020
7,Sara Ali,Tokyo,35,990000,2020-06-01
7,Omar Khan,london,31,61000,2021-09-12`,
    opts: [delimOpt, hdr,
      sel("out", "Show", [["report", "The report"], ["clean", "The report and a cleaned copy"]]),
      { ...tog("trim", "Trim spaces", true), group: "Fixes", when: { key: "out", is: ["clean"] } },
      { ...tog("placeholders", "Treat N/A, null, none and - as empty", true), when: { key: "out", is: ["clean"] } },
      { ...tog("variants", "Unify spellings that differ only in case or spaces", true), when: { key: "out", is: ["clean"] } },
      { ...tog("dupes", "Drop duplicate rows", true), when: { key: "out", is: ["clean"] } },
      { ...tog("empty", "Drop empty rows", true), when: { key: "out", is: ["clean"] } },
      { ...sel("missing", "Missing values", [["keep", "Leave empty"], ["drop", "Drop the row"], ["mean", "Fill: numbers with the mean, text with the most common"], ["median", "Fill: numbers with the median, text with the most common"], ["mode", "Fill with the most common value"]]), when: { key: "out", is: ["clean"] } },
      { ...sel("outliers", "Outliers", [["keep", "Keep"], ["drop", "Drop the row"]]), when: { key: "out", is: ["clean"] } },
      { ...tog("flag", "Add an Issues column naming each row's problems", false), when: { key: "out", is: ["clean"] } },
    ],
    run: ({ text, o }) => {
      const clean = o.out === "clean";
      const fixes: Fixes = clean
        ? { trim: !!o.trim, placeholders: !!o.placeholders, variants: !!o.variants, dupes: !!o.dupes, empty: !!o.empty, missing: String(o.missing) as Fixes["missing"], outliers: String(o.outliers) as Fixes["outliers"], flag: !!o.flag }
        : { trim: false, placeholders: false, variants: false, dupes: false, empty: false, missing: "keep", outliers: "keep", flag: false };
      const r = quality(text, { delim: String(o.delim ?? ""), header: o.header !== false, fixes, clean });
      if (!r.cols) return { error: km("There's no table here: paste a CSV or open a file.") };
      const found = r.issues.reduce((n, i) => n + i.count, 0);
      const parts: Out[] = [
        { stats: [[km("Rows"), r.rows], [km("Columns"), r.cols], [km("Cells without a problem"), `${fmt(r.clean * 100, 1)}%`], [km("Problems found"), found]], note: found ? undefined : km("Nothing to fix: every check passed.") },
      ];
      if (r.issues.length) parts.push({ table: { head: [km("Problem"), km("Column"), km("How many"), km("Lines"), km("Example"), clean ? km("Fix") : km("What to do")], rows: r.issues.map((i) => [i.issue, i.column, i.count, i.lines.join(", ") + (i.count > i.lines.length ? ", …" : ""), i.example, i.fix]) } });
      parts.push({ table: { head: [km("Column"), km("Type"), km("Filled"), km("Missing"), km("Unique"), km("Wrong type"), km("Outliers"), km("Spelling variants")], rows: r.columns.map((c) => [c.column, c.type, c.filled, c.missing, c.unique, c.mismatches, c.outliers, c.variants]) } });
      if (clean) parts.push({ stats: [[km("Rows before"), r.rows], [km("Rows after"), r.fixed.rows.length], [km("Cells and rows changed"), r.changes]] }, tableOut(r.fixed, "clean.csv"));
      return { parts };
    } }),
  c({ slug: "csv-split-column", name: "CSV Split Column", desc: "Split one column into several on a separator", sample: "id,full_name\n1,Ada Lovelace\n2,Lin Mei Chen", opts: [delimOpt, tx("col", "Column", "full_name"), tx("sep", "Split on", " "), tx("names", "New column names", "first,last"), tog("keep", "Keep the original column")], run: ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    const i = colIndex(t, String(o.col));
    const names = String(o.names).split(",").map((s) => s.trim());
    const parts = t.rows.map((r) => { const p = (r[i] ?? "").split(String(o.sep) || " "); return [...p.slice(0, names.length - 1), p.slice(names.length - 1).join(String(o.sep) || " ")]; });
    const head = [...t.head.slice(0, i + (o.keep ? 1 : 0)), ...names, ...t.head.slice(i + 1)];
    const rows = t.rows.map((r, k) => [...r.slice(0, i + (o.keep ? 1 : 0)), ...names.map((_, j) => parts[k][j] ?? ""), ...r.slice(i + 1)]);
    return tableOut({ head, rows }, "split.csv");
  } }),
  c({ slug: "csv-merge-columns", name: "CSV Merge Columns", desc: "Join several columns into one", sample: "id,first,last,city\n1,Ada,Lovelace,London\n2,Lin,Mei,Oslo", opts: [delimOpt, tx("cols", "Columns to merge", "first,last"), tx("sep", "Separator", " "), tx("name", "New column name", "name"), tog("drop", "Remove the merged columns", true)], run: ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    const idx = String(o.cols).split(",").map((s) => colIndex(t, s));
    const keep = t.head.map((_, i) => !(o.drop && idx.includes(i)));
    const head = [...t.head.filter((_, i) => keep[i]), String(o.name)];
    const rows = t.rows.map((r) => [...r.filter((_, i) => keep[i]), idx.map((i) => r[i]).filter((x) => x?.trim()).join(String(o.sep))]);
    return tableOut({ head, rows }, "merged.csv");
  } }),
  c({ slug: "csv-sort-filter", name: "CSV Sort and Filter", desc: "Sort by a column and keep rows that match a condition", opts: [delimOpt, tx("sort", "Sort by column", "age"), tog("desc", "Descending"), tx("fcol", "Filter column", "city"), sel("op", "Condition", [["contains", "contains"], ["eq", "equals"], ["neq", "does not equal"], ["gt", ">"], ["lt", "<"], ["empty", "is empty"], ["notempty", "is not empty"]], "notempty"), tx("fval", "Value", "")], run: ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    let rows = t.rows;
    if (String(o.fcol).trim()) {
      const i = colIndex(t, String(o.fcol)), v = String(o.fval).toLowerCase();
      rows = rows.filter((r) => { const x = (r[i] ?? "").trim(), xl = x.toLowerCase(); switch (o.op) { case "contains": return xl.includes(v); case "eq": return xl === v; case "neq": return xl !== v; case "gt": return isNum(x) && isNum(v) && toNum(x) > toNum(v); case "lt": return isNum(x) && isNum(v) && toNum(x) < toNum(v); case "empty": return !x; default: return !!x; } });
    }
    if (String(o.sort).trim()) { const i = colIndex(t, String(o.sort)); const ty = columnType(rows.map((r) => r[i])), num = ty === "integer" || ty === "number"; const coll = new Intl.Collator(undefined, { numeric: true });
      // Dates sort as y-m-d text (parseFloat would read only the year); d/m/y unless a middle part > 12 says m/d/y.
      const dmy = (v: string) => v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
      const mdy = rows.some((r) => +(dmy(r[i] ?? "")?.[2] ?? 0) > 12);
      const dk = (v: string) => { const m = dmy(v ?? ""); return m ? `${m[3].padStart(4, "20")}-${(mdy ? m[1] : m[2]).padStart(2, "0")}-${(mdy ? m[2] : m[1]).padStart(2, "0")}` : (v ?? "").trim(); };
      rows = [...rows].sort((a, b) => (num ? (toNum(a[i]) || 0) - (toNum(b[i]) || 0) : ty === "date" ? (dk(a[i]) < dk(b[i]) ? -1 : dk(a[i]) > dk(b[i]) ? 1 : 0) : coll.compare(a[i], b[i])) * (o.desc ? -1 : 1)); }
    return { parts: [{ stats: [[km("Rows kept"), rows.length], [km("Of"), t.rows.length]] }, tableOut({ head: t.head, rows }, "filtered.csv")] };
  } }),
  c({ slug: "tsv-to-csv", name: "TSV to CSV", desc: "Tab-separated to comma- or semicolon-separated, quoted properly", sample: "name\tcity\nAda\tLondon\nLin\tOslo, Norway", opts: [sel("to", "Separate with", [[",", "Commas"], [";", "Semicolons (European Excel)"]]), tog("all", "Quote every cell"), tog("trim", "Trim spaces in cells")], run: ({ text, o }) => { let r = parseCsv(text, "\t"); if (o.trim) r = r.map((x) => x.map((c) => c.trim())); const d = String(o.to); return { text: o.all ? r.map((x) => x.map((c) => `"${c.replace(/"/g, '""')}"`).join(d)).join("\n") : toCsv(r, d), name: "data.csv" }; } }),
  c({ slug: "csv-to-tsv", name: "CSV to TSV", desc: "Comma-separated to tab-separated (pastes straight into spreadsheets)", sample: "name,city\nAda,London\nLin,\"Oslo, Norway\"", opts: [delimOpt, tog("trim", "Trim spaces in cells"), tog("flat", "Turn line breaks inside cells into spaces", true)], run: ({ text, o }) => { let r = parseCsv(text, String(o.delim) || undefined); if (o.trim) r = r.map((x) => x.map((c) => c.trim())); if (o.flat) r = r.map((x) => x.map((c) => c.replace(/\s*\r?\n\s*/g, " ").replace(/\t/g, " "))); return { text: toCsv(r, "\t"), name: "data.tsv" }; } }),
  c({ slug: "csv-delimiter-converter", name: "CSV Delimiter Converter", desc: "Switch between comma, semicolon, tab and pipe", opts: [delimOpt, sel("to", "Convert to", [[";", "Semicolon"], [",", "Comma"], ["\t", "Tab"], ["|", "Pipe"]])], run: ({ text, o }) => ({ text: toCsv(parseCsv(text, String(o.delim) || undefined), String(o.to)), name: "data.csv" }) }),
  c({ slug: "csv-validator", name: "CSV Validator", desc: "Find rows with the wrong number of columns and broken quotes", sample: "a,b,c\n1,2,3\n4,5\n6,\"7,8\n9,10,11", opts: [delimOpt], run: ({ text, o }) => {
    const { rows, unclosedQuote, misplacedQuotes } = inspectCsv(text, String(o.delim) || undefined);
    const w = rows[0]?.length ?? 0;
    const bad = rows.map((r, i) => [i + 1, r.length, r.join(" | ").slice(0, 80)]).filter((r) => r[1] !== w);
    const quotes = unclosedQuote ? km("Unbalanced quotes: a quoted cell never closes") : misplacedQuotes ? km("Unexpected “{ch}”.", { ch: '"' }) : km("Balanced");
    return { parts: [{ stats: [[km("Rows"), rows.length], [km("Columns (header)"), w], [km("Rows with a different count"), bad.length], [km("Quotes"), quotes]] }, ...(bad.length ? [{ table: { head: [km("Row"), km("Columns"), km("Content")], rows: bad } } as Out] : [])] };
  } }),
  c({ slug: "csv-formatter", name: "CSV to Text Table", desc: "Line up a CSV as a readable plain-text, Markdown or HTML table", opts: [delimOpt, sel("as", "Format", [["ascii", "Plain text"], ["md", "Markdown"], ["html", "HTML"]])], run: ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    const all = [t.head, ...t.rows];
    if (o.as === "md") {
      const md = (s: string) => s.replace(/[&<>\\*_`\[\]~]/g, (ch) => "&#" + ch.charCodeAt(0) + ";").replace(/\|/g, "\\|").replace(/\r\n|\r|\n/g, "<br>");
      return { text: [`| ${t.head.map(md).join(" | ")} |`, `| ${t.head.map((_, i) => (columnType(t.rows.map((r) => r[i])) === "text" ? "---" : "--:")).join(" | ")} |`, ...t.rows.map((r) => `| ${r.map(md).join(" | ")} |`)].join("\n"), name: "table.md" };
    }
    if (o.as === "html") { const e = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;"); return { text: `<table>\n  <thead><tr>${t.head.map((h) => `<th>${e(h)}</th>`).join("")}</tr></thead>\n  <tbody>\n${t.rows.map((r) => `    <tr>${r.map((x) => `<td>${e(x)}</td>`).join("")}</tr>`).join("\n")}\n  </tbody>\n</table>`, name: "table.html" }; }
    const w = t.head.map((_, i) => all.reduce((m, r) => Math.max(m, [...(r[i] ?? "")].length), 0)); // no spread: big files overflow the stack
    const line = `+${w.map((x) => "-".repeat(x + 2)).join("+")}+`;
    const row = (r: string[]) => `| ${r.map((x, i) => (x ?? "").padEnd(w[i])).join(" | ")} |`;
    return [line, row(t.head), line, ...t.rows.map(row), line].join("\n");
  } }),
  c({ slug: "csv-transpose", name: "CSV Transpose", desc: "Swap rows and columns", opts: [delimOpt], run: ({ text, o }) => { const r = parseCsv(text, String(o.delim) || undefined); const w = r.reduce((m, x) => Math.max(m, x.length), 0); return { text: toCsv(Array.from({ length: w }, (_, i) => r.map((x) => x[i] ?? ""))), name: "transposed.csv" }; } }),
  c({ slug: "csv-column-extractor", name: "CSV Column Extractor", desc: "Keep only the columns you name, in your order", opts: [delimOpt, tx("cols", "Columns", "name,city")], run: ({ text, o }) => { const t = T(text, { ...o, header: true }); const idx = String(o.cols).split(",").map((s) => colIndex(t, s)); return tableOut({ head: idx.map((i) => t.head[i]), rows: t.rows.map((r) => idx.map((i) => r[i])) }, "columns.csv"); } }),
  c({ slug: "csv-merge-files", name: "Merge CSV Files", desc: "Stack several CSV files into one, or join them on a key column (VLOOKUP), with fuzzy matching and a report of what didn't match", input: "files", accept: ".csv,.tsv,.txt", opts: [sel("mode", "Combine", [["stack", "Stack the rows"], ["join", "Join on a key column"]]), { ...sel("match", "Match columns", [["name", "By header name"], ["pos", "By position (headers may differ)"]]), when: { key: "mode", is: ["stack"] } }, { ...tog("src", "Add a column with the file name"), when: { key: "mode", is: ["stack"] } }, { ...tog("dupes", "Drop duplicate rows"), when: { key: "mode", is: ["stack"] } }, { ...tx("key", "Key column in the first file", ""), when: { key: "mode", is: ["join"] }, help: "Its name, or its number counting from 1. The first file is kept; the others add their columns." }, { ...tx("key2", "Key column in the other files", ""), when: { key: "mode", is: ["join"] }, help: "Leave blank if it has the same name as the first." }, { ...tog("composite", "Match on multiple columns"), when: { key: "mode", is: ["join"] } }, { ...ta("keys", "Additional key columns in the first file", ""), when: { key: "composite", is: [true] }, help: "One column name or number per line, in matching order." }, { ...ta("keys2", "Additional key columns in the other files", ""), when: { key: "composite", is: [true] }, help: "Leave blank to use the same names as in the first file." }, { ...sel("kind", "Keep", [["left", "Every row of the first file"], ["inner", "Only rows that match"], ["full", "Rows of every file"]]), when: { key: "mode", is: ["join"] } }, { ...sel("keyMatch", "Key matching", [["exact", "Exact keys"], ["normalized", "Ignore case, accents and punctuation"], ["fuzzy", "Match by similarity"]]), when: { key: "mode", is: ["join"] } }, { ...rg("confidence", "Minimum similarity", 84, 50, 100, 1, "%"), when: { key: "keyMatch", is: ["fuzzy"] } }, { ...sel("duplicates", "When several rows match", [["review", "Pause and show conflicts"], ["first", "Use the first match"], ["all", "Keep all matches"]]), when: { key: "mode", is: ["join"] } }, sel("delim", "Save with", [[",", "Commas"], [";", "Semicolons"], ["\t", "Tabs"]])], run: async ({ files, o }) => {
    if (files.length < 2) return { error: km("Add two or more CSV files.") };
    const ts = await Promise.all(files.map(async (f) => table(await f.text())));
    if (o.mode === "join") return joinFiles(files, ts, o);
    // Pair duplicate labels by occurrence, just as unique labels are paired by name.
    const columns = ts.map(({ head }) => {
      const counts = new Map<string, number>();
      return head.map((name, i) => {
        const occurrence = counts.get(name) ?? 0;
        counts.set(name, occurrence + 1);
        return { name, key: JSON.stringify([name, occurrence]), i };
      });
    });
    const names = new Map<string, string>();
    for (const cols of columns) for (const col of cols) names.set(col.key, col.name);
    const head = o.match === "pos" ? ts[0].head.map((h, i) => h || `Column ${i + 1}`).concat(Array.from({ length: Math.max(0, ...ts.map((t) => t.head.length)) - ts[0].head.length }, (_, i) => `Column ${ts[0].head.length + i + 1}`)) : [...names.values()];
    let rows = ts.flatMap((t, fi) => {
      const byKey = new Map(columns[fi].map(({ key, i }) => [key, i]));
      const indices = o.match === "pos" ? head.map((_, i) => i) : [...names.keys()].map((key) => byKey.get(key) ?? -1);
      return t.rows.map((r) => [...indices.map((i) => r[i] ?? ""), ...(o.src ? [files[fi].name] : [])]);
    });
    const before = rows.length; if (o.dupes) { const seen = new Set<string>(); rows = rows.filter((r) => { const k = JSON.stringify(o.src ? r.slice(0, -1) : r); if (seen.has(k)) return false; seen.add(k); return true; }); }
    const H = o.src ? [...head, "Source file"] : head;
    return { parts: [{ stats: [[km("Files"), files.length], [km("Rows"), rows.length], ...(o.dupes ? [[km("Duplicates dropped"), before - rows.length] as [string, number]] : []), [km("Columns"), H.length]] }, { table: { head: H, rows: rows.slice(0, 500) } }, { text: toCsv([H, ...rows], String(o.delim)), name: "merged.csv" }] };
  } }),
  c({ slug: "csv-split-file", name: "Split CSV File", desc: "Cut a large CSV by rows, into a set number of files, or by the value in a column; the header goes on each", input: "file", accept: ".csv,.tsv,.txt", opts: [sel("by", "Split", [["rows", "Every N rows"], ["parts", "Into N equal files"], ["col", "By the value in a column"]]), { ...nm("n", "Rows per file", 1000, 1, 10000000), when: { key: "by", is: ["rows"] } }, { ...nm("k", "Number of files", 4, 2, 1000), when: { key: "by", is: ["parts"] } }, { ...tx("col", "Column", ""), when: { key: "by", is: ["col"] }, help: "Its name, or its number counting from 1." }, tog("header", "Header row on every file", true)], run: async ({ files, o }) => {
    const t = table(await files[0].text()), base = files[0].name.replace(/\.\w+$/, ""), csv = (rows: string[][]) => new Blob([toCsv(o.header ? [t.head, ...rows] : rows)], { type: "text/csv" });
    if (!t.rows.length) return { error: km("That CSV has a header but no rows.") };
    let groups: [string, string[][]][];
    if (o.by === "col") {
      const ci = colAt(t, String(o.col));
      if (ci < 0 || ci >= t.head.length) return { error: km("No column “{name}”. Columns: {cols}", { name: String(o.col), cols: t.head.join(", ") }) };
      const grouped = new Map<string, string[][]>();
      for (const r of t.rows) {
        const key = r[ci] ?? "", group = grouped.get(key);
        if (group) group.push(r);
        else grouped.set(key, [r]);
      }
      if (grouped.size > 2000) return { error: km("That column has {n} different values; pick one with fewer.", { n: grouped.size }) };
      groups = [...grouped].map(([k, rows]) => [`${base}-${(k || "blank").slice(0, 60)}`, rows]);
    } else {
      const parts = o.by === "parts", size = Math.max(1, Math.floor(num(o.n, 1000)));
      const count = parts ? Math.min(t.rows.length, Math.max(2, Math.min(1000, Math.floor(num(o.k, 4))))) : Math.ceil(t.rows.length / size);
      const perFile = Math.floor(t.rows.length / count), remainder = t.rows.length % count;
      let start = 0;
      groups = Array.from({ length: count }, (_, i) => {
        const end = start + (parts ? perFile + Number(i < remainder) : size);
        const rows = t.rows.slice(start, end);
        start = end;
        return [`${base}-part${String(i + 1).padStart(String(count).length, "0")}`, rows];
      });
    }
    const used = new Set<string>(), largest = groups.reduce((max, [, rows]) => Math.max(max, rows.length), 0);
    return { parts: [{ stats: [[km("Files"), groups.length], [km("Rows"), t.rows.length], [km("Largest file"), km("{n|one:# row|other:# rows}", { n: largest })]] }, { files: groups.map(([n, rows]) => ({ name: uniqueCsvName(n, used), blob: csv(rows) })), zip: `${base}-split.zip` }] };
  } }),
  c({ slug: "excel-to-csv", name: "Excel to CSV", desc: "Sheets of an .xlsx file as CSV: all of them or one, with the delimiter and dates you choose", input: "file", accept: ".xlsx", live: true, opts: [tx("sheet", "Sheet (blank = every sheet)", ""), sel("delim", "Delimiter", [[",", "Comma"], [";", "Semicolon"], ["\t", "Tab"]]), tog("skipEmpty", "Skip empty sheets", true), tog("bom", "Excel-friendly (UTF-8 BOM)")], run: async ({ files, o }) => {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(await files[0].arrayBuffer()); } catch { return { error: km("That file couldn't be read as .xlsx. Old .xls files: open and save them as .xlsx first.") }; }
    const out: { name: string; blob: Blob }[] = [], used = new Set<string>();
    let first: Table | null = null, singleText = "";
    const want = String(o.sheet ?? "").trim(), names = wb.worksheets.map((ws) => ws.name);
    // ExcelJS's internal sheet ID isn't its position in the tab order. An
    // exact name (including a numeric name) selects that tab unambiguously.
    const selected = names.findIndex((name) => name.toLowerCase() === want.toLowerCase());
    const index = want ? (selected >= 0 ? selected : /^\d+$/.test(want) ? +want - 1 : -1) : -1;
    if (want && (index < 0 || index >= names.length)) return { error: km("No sheet called “{name}”. Sheets: {names}", { name: want, names: names.join(", ") }) };
    for (const [i, ws] of wb.worksheets.entries()) {
      if (want && i !== index) continue;
      const rows: string[][] = [];
      ws.eachRow({ includeEmpty: false }, (row, number) => {
        // Preserve interior/leading gaps without walking an entirely empty tab.
        while (rows.length + 1 < number) rows.push([""]);
        rows.push(Array.from((row.values as unknown[]).slice(1), cellText));
      });
      if (!rows.length && o.skipEmpty) continue;
      if (!first && rows.length) first = { head: rows[0], rows: rows.slice(1) };
      const selectedRows = o.headRow === false ? rows.slice(1) : rows;
      const exportRows = o.trim ? selectedRows.map((r) => r.map((v) => v.trim())) : selectedRows;
      const d = String(o.delim), data = o.all
        ? exportRows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(d)).join("\n")
        : toCsv(exportRows, d);
      const content = (o.bom ? "\ufeff" : "") + data;
      if (!out.length) singleText = content;
      out.push({ name: uniqueCsvName(ws.name, used), blob: new Blob([content], { type: "text/csv" }) });
      if (o.firstSheet) break;
    }
    if (!out.length) return { error: km("Every sheet is empty.") };
    return { parts: [{ stats: [[km("Sheets"), km("{n} of {total}", { n: out.length, total: names.length })]] }, ...(first ? [{ table: first } as Out] : []), out.length === 1 ? { text: singleText, name: out[0].name } : { files: out, zip: "sheets.zip" }] };
  } }),
  c({ slug: "csv-to-excel", name: "CSV to Excel", desc: "Turn CSV into a formatted .xlsx with typed numbers", opts: [delimOpt, tx("sheet", "Sheet name", "Sheet1"), tog("bold", "Bold header and freeze it", true)], run: async ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(String(o.sheet) || "Sheet1");
    ws.addRow(t.head);
    for (const r of t.rows) ws.addRow(r.map(excelNumberOrText));
    if (o.bold) { ws.getRow(1).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: 1 }]; }
    ws.columns.forEach((col, i) => { col.width = Math.min(50, [t.head[i], ...t.rows.map((r) => r[i])].reduce((m, x) => Math.max(m, String(x ?? "").length + 2), 8)); });
    const buf = await wb.xlsx.writeBuffer();
    return { files: [{ name: "data.xlsx", blob: new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }) }] };
  } }),
  c({ slug: "statistics-calculator", name: "Statistics Calculator", desc: "Mean, median, mode, quartiles, variance and more for any list of numbers", sample: "12, 15, 15, 18, 21, 24, 24, 24, 30, 42, 95", opts: [nm("dp", "Decimal places", 6, 0, 12), { ...tx("pct", "Percentiles", "90, 95", "e.g. 10, 90, 99"), help: "Any numbers from 0 to 100, separated by commas." }, tog("outliers", "List outliers (beyond 1.5 × IQR from the quartiles)", true)], run: ({ text, o }) => { const s = stats(numbersIn(text)); if (!s) return { error: km("Enter some numbers.") }; const dp = Math.min(12, Math.max(0, Math.round(+o.dp || 0))); const pcts = String(o.pct ?? "").split(/[,\s]+/).filter(Boolean).map(Number).filter((p) => p >= 0 && p <= 100).slice(0, 20); const iqr = s.q3 - s.q1, lo = s.q1 - 1.5 * iqr, hi = s.q3 + 1.5 * iqr, outl = s.sorted.filter((x) => x < lo || x > hi); return { parts: [{ stats: [[km("Count"), s.n], [km("Sum"), fmt(s.sum, dp)], [km("Mean"), fmt(s.mean, dp)], [km("Median"), fmt(s.median, dp)], [km("Mode"), s.mode.length ? s.mode.map((x) => fmt(x, dp)).join(", ") : km("None")], [km("Min"), fmt(s.min, dp)], [km("Max"), fmt(s.max, dp)], [km("Range"), fmt(s.range, dp)], ["Q1", fmt(s.q1, dp)], ["Q3", fmt(s.q3, dp)], ["IQR", fmt(s.q3 - s.q1, dp)], [km("Std dev (sample)"), fmt(s.sd, dp)], [km("Std dev (population)"), fmt(s.psd, dp)], [km("Variance (sample)"), fmt(s.variance, dp)], [km("Geometric mean"), s.sorted.every((x) => x > 0) ? fmt(Math.exp(s.sorted.reduce((a, x) => a + Math.log(x), 0) / s.n), dp) : "—"], [km("Coefficient of variation"), s.mean ? `${fmt((s.sd / s.mean) * 100, 2)}%` : "—"], ...pcts.map((p) => [km("Percentile {p}", { p }), fmt(s.q(p / 100), dp)] as [string, string]), ...(o.outliers ? [[km("Outliers"), outl.length ? `${outl.length}: ${outl.slice(0, 30).map((x) => fmt(x, dp)).join(", ")}${outl.length > 30 ? "…" : ""}` : km("None")] as [string, string]] : [])] }, { svg: histogram(s.sorted, Math.min(12, Math.max(4, Math.round(Math.sqrt(s.n))))) }] }; } }),
  c({ slug: "standard-deviation", name: "Standard Deviation Calculator", desc: "Sample and population standard deviation, step by step", sample: "4, 8, 15, 16, 23, 42", run: ({ text }) => { const s = stats(numbersIn(text)); if (!s) return { error: km("Enter some numbers.") }; return { parts: [{ stats: [[km("Sample SD (s)"), fmt(s.sd, 6)], [km("Population SD (σ)"), fmt(s.psd, 6)], [km("Mean"), fmt(s.mean, 6)], [km("Sample variance"), fmt(s.variance, 6)], [km("Population variance"), fmt(s.pvariance, 6)], [km("Count"), s.n]] }, { table: { head: ["x", km("x − mean"), km("(x − mean)²")], rows: s.sorted.map((x) => [x, fmt(x - s.mean, 4), fmt((x - s.mean) ** 2, 4)]) } }] }; } }),
  c({ slug: "percentile-calculator", name: "Percentile Calculator", desc: "Any percentile of a data set, and a value's percentile rank", sample: "55 61 64 68 70 72 75 78 81 85 88 90 94", opts: [nm("p", "Percentile", 90, 0, 100), nm("v", "Percentile rank of value", 80)], run: ({ text, o }) => { const s = stats(numbersIn(text)); if (!s) return { error: km("Enter some numbers.") }; const rank = (s.sorted.filter((x) => x < +o.v).length + 0.5 * s.sorted.filter((x) => x === +o.v).length) / s.n * 100; return { parts: [{ stats: [[`P${o.p}`, fmt(s.q(+o.p / 100), 4)], [km("Rank of {v}", { v: String(o.v) }), km("{n}th", { n: fmt(rank, 1) })], ["P25", fmt(s.q1, 4)], [km("P50 (median)"), fmt(s.median, 4)], ["P75", fmt(s.q3, 4)]] }, { table: { head: [km("Percentile"), km("Value")], rows: [1, 5, 10, 25, 50, 75, 90, 95, 99].map((p) => [`P${p}`, fmt(s.q(p / 100), 4)]) } }] }; } }),
  c({ slug: "correlation-calculator", name: "Correlation and Regression", desc: "Pearson and Spearman correlation, R² and the best-fit line for any two columns, with a scatter chart", sample: "x,y\n1,2.1\n2,3.9\n3,6.2\n4,7.8\n5,10.1", opts: [delimOpt, tx("x", "X column (name or number)", "1"), tx("y", "Y column (name or number)", "2"), tog("header", "First row is a header", true), nm("dp", "Decimals", 4, 0, 12)], run: ({ text, o }) => {
    const t = T(text, { ...o, header: o.header !== false });
    const col = (v: unknown) => { const k = String(v ?? "").trim(); return /^\d+$/.test(k) ? +k - 1 : t.head.findIndex((h) => h.toLowerCase() === k.toLowerCase()); };
    const xi = col(o.x), yi = col(o.y);
    const invalid = (index: number) => index < 0 || index >= t.head.length;
    if (invalid(xi) || invalid(yi)) return { error: km("No column “{name}”. Columns: {cols}", { name: String(invalid(xi) ? o.x : o.y), cols: t.head.join(", ") }) };
    // A text code like "99px" is not a measurement of 99. Require the full
    // cell to be numeric, while still accepting grouped numbers and exponents.
    const strictNumber = (value = "") => isNum(value) ? Number(value.replace(/,/g, "")) : NaN;
    const pts = t.rows.map((r) => [strictNumber(r[xi]), strictNumber(r[yi])]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
    const n = pts.length; if (n < 2) return { error: km("Need at least two rows where both columns hold numbers.") };
    const dp = Math.round(+o.dp);
    const pear = (P: number[][]) => { const mx = P.reduce((a, p) => a + p[0], 0) / n, my = P.reduce((a, p) => a + p[1], 0) / n; const sxy = P.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0), sxx = P.reduce((a, p) => a + (p[0] - mx) ** 2, 0), syy = P.reduce((a, p) => a + (p[1] - my) ** 2, 0); return { r: sxy / Math.sqrt(sxx * syy), b: sxy / sxx, a: my - (sxy / sxx) * mx, sxx, syy }; };
    const rank = (v: number[]) => { const o2 = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]), r = new Array(v.length); for (let i = 0; i < o2.length;) { let j = i; while (j + 1 < o2.length && o2[j + 1][0] === o2[i][0]) j++; for (let k = i; k <= j; k++) r[o2[k][1]] = (i + j) / 2 + 1; i = j + 1; } return r as number[]; };
    const P = pear(pts); if (!P.sxx || !P.syy) return { error: km("One of the columns has the same value in every row, so there's nothing to correlate.") };
    const rx = rank(pts.map((p) => p[0])), ry = rank(pts.map((p) => p[1])), S = pear(rx.map((x, i) => [x, ry[i]]));
    const strength = (r: number) => {
      const a = Math.abs(r), i = a >= 0.9 ? 0 : a >= 0.7 ? 1 : a >= 0.4 ? 2 : a >= 0.2 ? 3 : 4;
      return (r >= 0
        ? [km("Very strong positive"), km("Strong positive"), km("Moderate positive"), km("Weak positive"), km("Little or no positive")]
        : [km("Very strong negative"), km("Strong negative"), km("Moderate negative"), km("Weak negative"), km("Little or no negative")])[i];
    };
    const tStat = P.r * Math.sqrt((n - 2) / Math.max(1e-12, 1 - P.r * P.r));
    const xs = pts.map((p) => p[0]), x0 = Math.min(...xs), x1 = Math.max(...xs), W = 640, H = 400, pad = 48, ys = pts.map((p) => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const sx = (x: number) => pad + ((x - x0) / (x1 - x0 || 1)) * (W - 2 * pad), sy = (y: number) => H - pad - ((y - y0) / (y1 - y0 || 1)) * (H - 2 * pad);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui,sans-serif" font-size="12"><rect width="100%" height="100%" fill="#fff"/><line x1="${pad}" y1="${H - pad}" x2="${W - pad}" y2="${H - pad}" stroke="#999"/><line x1="${pad}" y1="${pad}" x2="${pad}" y2="${H - pad}" stroke="#999"/>${pts.slice(0, 5000).map((p) => `<circle cx="${sx(p[0]).toFixed(1)}" cy="${sy(p[1]).toFixed(1)}" r="3.5" fill="#4f46e5" fill-opacity=".7"/>`).join("")}<line x1="${sx(x0)}" y1="${sy(P.a + P.b * x0)}" x2="${sx(x1)}" y2="${sy(P.a + P.b * x1)}" stroke="#e11d48" stroke-width="2"/><text x="${W / 2}" y="${H - 12}" text-anchor="middle" fill="#444">${(t.head[xi] ?? "x").replace(/[<&]/g, "")}</text><text x="14" y="${H / 2}" text-anchor="middle" fill="#444" transform="rotate(-90 14 ${H / 2})">${(t.head[yi] ?? "y").replace(/[<&]/g, "")}</text></svg>`;
    return { parts: [{ stats: [[km("Pearson r"), fmt(P.r, dp)], [km("Strength"), strength(P.r)], ["R²", fmt(P.r * P.r, dp)], [km("Spearman ρ (ranks)"), fmt(S.r, dp)], [km("Slope"), fmt(P.b, dp + 2)], [km("Intercept"), fmt(P.a, dp + 2)], [km("Line"), `y = ${fmt(P.b, dp)}x ${P.a < 0 ? "−" : "+"} ${fmt(Math.abs(P.a), dp)}`], [km("t statistic"), fmt(tStat, 3)], [km("Pairs"), n]] }, { svg, name: "scatter.svg" }] };
  } }),
  c({ slug: "frequency-table", name: "Frequency Table", desc: "Count how often each value appears, with shares, a running total and a chart", sample: "red\nblue\nred\ngreen\nblue\nred", opts: [sel("split", "Items are separated by", [["lines", "New lines and commas"], ["line", "New lines only"], ["words", "Spaces (count words)"]]), tog("ci", "Ignore case", true), tog("trim", "Ignore spaces and punctuation around items", true), sel("sort", "Order", [["count", "Most common first"], ["az", "A to Z"], ["first", "As they first appear"]]), nm("top", "Show at most (0 = all)", 0, 0, 100000), sel("chart", "Chart", [["bar", "Bars"], ["pie", "Pie"], ["none", "None"]])], run: ({ text, o }) => {
    const parts0 = o.split === "words" ? text.split(/\s+/) : o.split === "line" ? text.split(/\r?\n/) : text.split(/\r?\n|,/);
    const items = parts0.map((x) => (o.trim ? x.trim().replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, "") : x)).filter((x) => x.trim());
    if (!items.length) return { error: km("Paste a list of values first.") };
    const f = new Map<string, number>(); for (const x of items) { const k = o.ci ? x.toLowerCase() : x; f.set(k, (f.get(k) ?? 0) + 1); }
    let rows = [...f]; if (o.sort === "count") rows.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])); else if (o.sort === "az") rows.sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
    if (+o.top > 0) rows = rows.slice(0, +o.top);
    let run = 0; const tableRows = rows.map(([k, n]) => { run += n; return [k, n, `${fmt((n / items.length) * 100, 1)}%`, `${fmt((run / items.length) * 100, 1)}%`]; });
    const shown = rows.slice(0, 30);
    return { parts: [{ stats: [[km("Items"), items.length], [km("Different values"), f.size], [km("Most common"), `${[...f].sort((a, b) => b[1] - a[1])[0][0]} (${[...f].sort((a, b) => b[1] - a[1])[0][1]})`]] }, { table: { head: [km("Value"), km("Count"), km("Share"), km("Running total")], rows: tableRows }, csv: true }, ...(o.chart === "none" ? [] : [{ svg: chart(o.chart === "pie" ? "pie" : "bar", shown.map((r) => r[0]), [{ name: km("Count"), values: shown.map((r) => r[1]) }]), name: "frequency.svg" } as Out])] };
  } }),
];
// One-file tools that make files take many: each is done on its own with the same settings.
batchSome(DATA_TOOLS, ["csv-split-file"]);

// ── Convert Data: CSV, TSV, JSON, YAML, XML and Excel to each other, and to SQL ──
// Each pair's own converter does the work; a pair without one goes through JSON
// (tables to JSON objects, then on). Each old pair's page is this tool set to the pair.
const PAIR_TOOLS = ["csv-to-json", "json-to-csv", "tsv-to-csv", "csv-to-tsv", "csv-delimiter-converter", "excel-to-csv", "csv-to-excel"];
const own0: Record<string, KitTool> = Object.fromEntries(PAIR_TOOLS.map((s) => [s, DATA_TOOLS.find((t) => t.slug === s)!]));
for (const s of PAIR_TOOLS) DATA_TOOLS.splice(DATA_TOOLS.findIndex((t) => t.slug === s), 1);
const via: Record<string, KitTool> = { ...own0, ...DATA_FORMAT_TOOLS };
const TABLES = ["csv", "tsv", "xlsx"];
const XLSX = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const YAML_SAMPLE = "name: AllKit\nlocal: true\ntools:\n  - name: merge\n    pages: 12\n  - name: split\n";
const XML_SAMPLE = `<catalog><book id="b1"><title>Dune</title><year>1965</year></book><book id="b2"><title>Emma</title><year>1815</year></book></catalog>`;
const TSV_SAMPLE = "name\tcity\nAda\tLondon\nLin\tOslo, Norway";
// What typed data is, when "From" is left on Detect.
export function sniff(text: string): string {
  const t = text.trim(), first = t.split(/\r?\n/, 1)[0] ?? "";
  // One JSON value a line (JSON Lines), when the whole isn't JSON.
  if (/^[{[]/.test(t) && t.includes("\n")) { try { JSON.parse(t); } catch { try { t.split(/\r?\n/).filter((l) => l.trim()).forEach((l) => JSON.parse(l)); return "ndjson"; } catch { /* JSON with a mistake: said as JSON */ } } }
  if (/^[[{]/.test(t)) return "json";
  if (/^<(!doctype html|html|table|body|div)\b/i.test(t) || (t.startsWith("<") && /<table[\s>]/i.test(t))) return "html";
  if (t.startsWith("<")) return "xml";
  if (/^\|.*\|\s*\r?\n\|?\s*:?-{2,}/.test(t)) return "md";
  if (first.includes("\t") && !first.includes(",")) return "tsv";
  // YAML: skipping # comments, a "key:" line (its value may hold commas: "title: Hello, world"
  // when the next line is YAML too), a "- " item or "---". A comment or a comma in a value
  // made it CSV.
  const lines = t.split(/\r?\n/).filter((l) => l.trim() && !/^\s*#/.test(l)), [a = "", b] = lines;
  const yamlish = (l: string) => /^(---|\s*- |\s*[\w"'-][^,\t:]*:(\s|$))/.test(l);
  if (yamlish(a) && (!a.includes(",") || b === undefined || yamlish(b))) return "yaml";
  return "csv";
}
// One sub-converter's run with its own defaults under what's asked.
const call = async (slug: string, c: Ctx, text: string, o: Vals): Promise<Out> => {
  const t = via[slug];
  return t.run!({ ...c, text, o: { ...Object.fromEntries((t.opts ?? []).map((x) => [x.key, x.default])), ...o } });
};
// The text a sub-converter gave (or the first file it made), to pass on.
const textOf = async (r: Out): Promise<string> => {
  if (typeof r === "string") return r;
  if ("error" in r) throw new Error(r.error);
  if ("text" in r) return r.text;
  if ("parts" in r) { for (const p of [...r.parts].reverse()) { try { return await textOf(p); } catch { /* the next part */ } } }
  if ("files" in r && r.files[0]) return r.files[0].blob.text();
  throw new Error(km("Nothing came out to convert."));
};
// XML read as JSON is wrapped in its root (and often one more level): a table wants the list inside.
const listIn = (v: unknown): unknown => {
  let cur = v;
  for (let i = 0; i < 4 && cur && typeof cur === "object" && !Array.isArray(cur) && Object.keys(cur).length === 1; i++) cur = Object.values(cur)[0];
  return Array.isArray(cur) ? cur : v;
};
const DFROM: [string, string][] = [["auto", "Detect"], ["csv", "CSV"], ["tsv", "TSV"], ["json", "JSON"], ["ndjson", "JSON Lines (NDJSON)"], ["yaml", "YAML"], ["xml", "XML"], ["md", "Markdown table"], ["html", "HTML table"], ["xlsx", "Excel (.xlsx)"]];
const DTO: [string, string][] = [["json", "JSON"], ["csv", "CSV"], ["tsv", "TSV"], ["xlsx", "Excel (.xlsx)"], ["yaml", "YAML"], ["xml", "XML"], ["sql", "SQL"], ["ndjson", "JSON Lines (NDJSON)"], ["toml", "TOML"], ["md", "Markdown table"], ["html", "HTML table"]];

// ── The formats Convert Data reads and writes here, beside the pair converters.
// A Markdown table's rows (the |---| line under the header is left out).
function mdRows(text: string): string[][] {
  const rows = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith("|") || (l.includes("|") && !/^\s*$/.test(l)));
  const cells = (l: string) => l.replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
  return rows.filter((l) => !/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(l)).map(cells);
}
// The first <table>'s rows (header cells too), as text.
function htmlRows(text: string): string[][] {
  const doc = new DOMParser().parseFromString(text, "text/html"), t = doc.querySelector("table");
  if (!t) throw new Error(km("There's no <table> in this HTML."));
  return [...t.querySelectorAll("tr")].map((tr) => [...tr.querySelectorAll("th,td")].map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim()));
}
const mdCell = (v: string) => v.replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
const mdTable = (rows: string[][]) => {
  const w = Math.max(1, ...rows.map((r) => r.length)), pad = (r: string[]) => [...r, ...Array(w - r.length).fill("")];
  const [head = [], ...body] = rows;
  return [pad(head), Array(w).fill("---"), ...body.map(pad)].map((r) => `| ${r.map(mdCell).join(" | ")} |`).join("\n");
};
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const htmlTable = (rows: string[][]) => {
  const [head = [], ...body] = rows;
  return `<table>\n  <thead>\n    <tr>${head.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>\n  </thead>\n  <tbody>\n${body.map((r) => `    <tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("\n")}\n  </tbody>\n</table>`;
};
// TOML from JSON: a list at the top becomes [[items]] tables; null has no TOML form, so its key is left out.
export function toToml(v0: unknown): string {
  const v = Array.isArray(v0) ? { items: v0 } : v0 && typeof v0 === "object" ? v0 : { value: v0 };
  const key = (k: string) => (/^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k));
  const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
  const val = (x: unknown): string => {
    if (typeof x === "string") return JSON.stringify(x);
    if (typeof x === "number") return Number.isNaN(x) ? "nan" : !Number.isFinite(x) ? (x > 0 ? "inf" : "-inf") : String(x);
    if (typeof x === "boolean") return String(x);
    if (Array.isArray(x)) return `[${x.filter((y) => y !== null).map(val).join(", ")}]`;
    if (isObj(x)) return `{ ${Object.entries(x).filter(([, y]) => y !== null && y !== undefined).map(([k, y]) => `${key(k)} = ${val(y)}`).join(", ")} }`;
    return '""';
  };
  const out: string[] = [];
  const table = (o: Record<string, unknown>, path: string[]) => {
    const subs: [string, Record<string, unknown>][] = [], lists: [string, Record<string, unknown>[]][] = [];
    for (const [k, x] of Object.entries(o)) {
      if (x === null || x === undefined) continue;
      if (isObj(x)) subs.push([k, x]);
      else if (Array.isArray(x) && x.length && x.every(isObj)) lists.push([k, x as Record<string, unknown>[]]);
      else out.push(`${key(k)} = ${val(x)}`);
    }
    for (const [k, x] of subs) { const p = [...path, key(k)]; out.push("", `[${p.join(".")}]`); table(x, p); }
    for (const [k, xs] of lists) for (const x of xs) { const p = [...path, key(k)]; out.push("", `[[${p.join(".")}]]`); table(x, p); }
  };
  table(v as Record<string, unknown>, []);
  return `${out.join("\n").replace(/^\n+/, "")}\n`;
}
const on = (key: string, is: string[]) => ({ when: { key, is } });
const convData: KitTool = c({
  slug: "data-converter", name: "Convert Data", desc: "CSV, TSV, JSON, JSON Lines, YAML, XML, Markdown and HTML tables and Excel to each other, or to SQL and TOML: paste or open, pick what it should become", featured: true,
  keywords: "convert csv json excel xml yaml tsv sql toml ndjson jsonl markdown table html table format converter",
  opts: [
    sel("from", "From", DFROM, "auto"), sel("to", "Convert to", DTO, "json"),
    { ...delimOpt, ...on("from", ["auto", "csv"]) } as Opt,
    { ...hdr, ...on("to", ["json", "yaml", "xml", "toml", "ndjson"]) } as Opt,
    { ...tx("sheet", "Sheet", ""), ...on("from", ["xlsx"]) } as Opt,
    { ...tog("skipEmpty", "Skip empty sheets", true), ...on("from", ["xlsx"]) } as Opt,
    { ...tx("attr", "Attribute prefix", "@"), ...on("from", ["xml"]) } as Opt,
    { ...tx("textKey", "Key for mixed text", "#text"), ...on("from", ["xml"]) } as Opt,
    { ...tog("arrays", "Always use arrays for repeated-name elements"), ...on("from", ["xml"]) } as Opt,
    { ...tog("types", "Detect numbers and booleans", true), ...on("to", ["json", "yaml", "xml"]) } as Opt,
    { ...sel("shape", "Shape", [["objects", "Array of objects"], ["arrays", "Array of arrays"], ["columns", "Object of columns"]]), ...on("to", ["json"]) } as Opt,
    { ...tog("min", "Minify"), ...on("to", ["json"]) } as Opt,
    { ...tog("sort", "Sort keys A to Z"), ...on("to", ["json", "yaml"]) } as Opt,
    { ...tog("start", "Start with ---"), ...on("to", ["yaml"]) } as Opt,
    { ...sel("odelim", "Separate with", [[",", "Commas"], [";", "Semicolons (European Excel)"], ["\t", "Tab"], ["|", "Pipe"]]), ...on("to", ["csv"]) } as Opt,
    { ...tog("all", "Quote every cell"), ...on("to", ["csv"]) } as Opt,
    { ...tog("trim", "Trim spaces in cells"), ...on("to", ["csv", "tsv"]) } as Opt,
    { ...tog("flat", "Turn line breaks inside cells into spaces", true), ...on("to", ["tsv"]) } as Opt,
    { ...tog("bom", "Excel-friendly (UTF-8 BOM)"), ...on("to", ["csv"]) } as Opt,
    { ...tx("sep", "Nested field separator", "."), ...on("to", ["csv", "tsv", "xlsx", "md", "html"]) } as Opt,
    { ...sel("arr", "Lists inside a record", [["flat", "One column per item (tags.0, tags.1)"], ["join", "Joined in one cell"], ["json", "As JSON in one cell"]]), ...on("to", ["csv", "tsv", "xlsx", "md", "html"]) } as Opt,
    { ...tx("joiner", "Join lists with", "; "), ...on("arr", ["join"]) } as Opt,
    { ...tx("cols", "Columns (blank = all, in this order)", ""), ...on("to", ["csv", "tsv", "xlsx", "md", "html"]) } as Opt,
    { ...tog("headRow", "Header row", true), ...on("to", ["csv"]) } as Opt,
    { ...tx("sheetName", "Sheet name", "Sheet1"), ...on("to", ["xlsx"]) } as Opt,
    { ...tog("bold", "Bold header and freeze it", true), ...on("to", ["xlsx"]) } as Opt,
    { ...tx("root", "Root element", "root"), ...on("to", ["xml"]) } as Opt,
    { ...tx("jsonlPath", "Array path (optional)", "", "For example: /data/rows"), ...on("to", ["ndjson"]), help: "Leave blank to write each item in a top-level array as a line, or a whole object as one line. To export a nested array instead, enter its path." } as Opt,
    { ...tx("table", "Table", "people"), ...on("to", ["sql"]) } as Opt,
    { ...tog("create", "Add CREATE TABLE", true), ...on("to", ["sql"]) } as Opt,
    { ...tog("batch", "One multi-row INSERT", true), ...on("to", ["sql"]) } as Opt,
  ],
  run: async (c0) => {
    const { o } = c0, to = String(o.to);
    let from = String(o.from), text = c0.text, delim = String(o.delim ?? "");
    if (from === "xlsx") {
      if (!c0.files.length) return { error: km("Add an Excel file (.xlsx).") };
      const sheet = String(o.sheet ?? "").trim();
      if (to === "csv") return call("excel-to-csv", c0, "", {
        sheet, delim: o.odelim, skipEmpty: o.skipEmpty, bom: o.bom, all: o.all, trim: o.trim, headRow: o.headRow,
      });
      const r = await call("excel-to-csv", c0, "", { sheet, delim: ",", skipEmpty: o.skipEmpty, firstSheet: !sheet });
      if (typeof r === "object" && "error" in r) return r;
      text = await textOf(r); from = "csv"; delim = ",";
    } else if (!text.trim()) return { error: km("Paste or type some data.") };
    if (from === "auto") from = sniff(text);
    // Markdown and HTML tables are read as rows; JSON Lines as one JSON list.
    if (from === "md" || from === "html") {
      const rows = from === "md" ? mdRows(text) : htmlRows(text);
      if (!rows.length) return { error: from === "md" ? km("No Markdown table found (rows look like | a | b |).") : km("There's no <table> in this HTML.") };
      text = toCsv(rows, ","); from = "csv"; delim = ",";
    }
    if (from === "ndjson") {
      const items: unknown[] = [];
      for (const [i, l] of text.split(/\r?\n/).entries()) { if (!l.trim()) continue; try { items.push(JSON.parse(l)); } catch (e) { return { error: km("Line {n} isn't valid JSON: {why}", { n: i + 1, why: jsonProblem(e, l) ?? String((e as Error).message) }) }; } }
      text = JSON.stringify(items); from = "json";
    }
    // Rows straight to a Markdown or HTML table.
    if ((to === "md" || to === "html") && TABLES.includes(from)) {
      const rows = parseCsv(text, (from === "tsv" ? "\t" : delim) || undefined);
      return to === "md" ? { text: mdTable(rows), lang: "markdown", name: "table.md" } : { text: htmlTable(rows), lang: "html", name: "table.html" };
    }
    const d = from === "tsv" ? "\t" : delim;
    // A table, as rows.
    if (TABLES.includes(from)) {
      let rows = parseCsv(text, d || undefined);
      if (o.trim) rows = rows.map((x) => x.map((v) => v.trim()));
      const csv = toCsv(rows, ",");
      if (to === "csv" && o.headRow === false) rows = rows.slice(1);
      if (to === "csv") return { text: (o.bom ? "\ufeff" : "") + (o.all ? rows.map((x) => x.map((v) => `"${v.replace(/"/g, '""')}"`).join(String(o.odelim))).join("\n") : toCsv(rows, String(o.odelim))), name: "data.csv" };
      if (to === "tsv") return call("csv-to-tsv", c0, csv, { delim: ",", trim: o.trim, flat: o.flat });
      if (to === "xlsx") return call("csv-to-excel", c0, csv, { delim: ",", sheet: o.sheetName, bold: o.bold });
      if (to === "sql") return call("csv-to-sql", c0, csv, { table: o.table, create: o.create, batch: o.batch });
      const js = await call("csv-to-json", c0, csv, { delim: ",", header: o.header, types: o.types, shape: to === "json" ? o.shape : "objects" });
      if (to === "json") { if (!o.min && !o.sort) return js; text = await textOf(js); from = "json"; }
      else { text = await textOf(js); from = "json"; }
    }
    // A tree, as JSON.
    if (from === "yaml") { text = await textOf(await call("yaml-json", c0, text, {})); from = "json"; }
    if (from === "xml") { text = await textOf(await call("xml-to-json", c0, text, { attr: o.attr, textKey: o.textKey, arrays: o.arrays, nums: o.types !== false })); from = "json"; }
    if (to === "json") {
      let v: unknown; try { v = JSON.parse(text); } catch (e) { return { error: jsonProblem(e, text) ?? String(e) }; }
      const sorted = (x: unknown): unknown => Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted((x as Record<string, unknown>)[k])])) : x;
      return { text: JSON.stringify(o.sort ? sorted(v) : v, null, o.min ? undefined : 2), lang: "json", name: "data.json" };
    }
    if (to === "yaml") return call("json-to-yaml", c0, text, { sort: o.sort, start: o.start });
    if (to === "xml") return call("json-to-xml", c0, text, { root: o.root });
    if (to === "toml" || to === "ndjson") {
      let v: unknown; try { v = JSON.parse(text); } catch (e) { return { error: jsonProblem(e, text) ?? String(e) }; }
      if (to === "toml") return { text: toToml(v), lang: "toml", name: "data.toml" };
      const path = String(o.jsonlPath ?? "").trim();
      if (path) {
        if (!path.startsWith("/") || /~(?![01])/.test(path)) return { error: km("Use an array path starting with /, for example /data/rows.") };
        for (const segment of path.slice(1).split("/")) {
          const key = segment.replace(/~1/g, "/").replace(/~0/g, "~");
          v = v && typeof v === "object" && Object.hasOwn(v, key) ? (v as Record<string, unknown>)[key] : undefined;
        }
        if (!Array.isArray(v)) return { error: km("No array was found at {path}. Check the path or leave it blank to keep the whole object.", { path }) };
      }
      const rows = Array.isArray(v) ? v : [v];
      return { text: rows.length ? `${rows.map((x) => JSON.stringify(x)).join("\n")}\n` : "", lang: "ndjson", name: "data.jsonl" };
    }
    const flat = to === "csv" ? text : (() => { try { return JSON.stringify(listIn(JSON.parse(text))); } catch { return text; } })();
    if (to === "md" || to === "html") {
      const rows = parseCsv((await textOf(await call("json-to-csv", c0, flat, { sep: o.sep, arr: o.arr, joiner: o.joiner, cols: o.cols, header: true, delim: "," }))).replace(/^﻿/, ""), ",");
      return to === "md" ? { text: mdTable(rows), lang: "markdown", name: "table.md" } : { text: htmlTable(rows), lang: "html", name: "table.html" };
    }
    if (to === "sql") return call("json-to-sql", c0, flat, { table: o.table, batch: o.batch });
    const tab = { sep: o.sep, arr: o.arr, joiner: o.joiner, cols: o.cols, header: true };
    if (to === "csv") { const r = await call("json-to-csv", c0, flat, { ...tab, header: o.headRow !== false, delim: o.odelim, bom: o.bom }); return o.all ? { text: (o.bom ? "\ufeff" : "") + parseCsv((await textOf(r)).replace(/^\ufeff/, ""), String(o.odelim)).map((x) => x.map((v) => `"${v.replace(/"/g, '""')}"`).join(String(o.odelim))).join("\n"), name: "data.csv" } : r; }
    const csv = await textOf(await call("json-to-csv", c0, flat, { ...tab, delim: "," }));
    if (to === "tsv") return call("csv-to-tsv", c0, csv, { delim: ",", trim: o.trim, flat: o.flat });
    return call("csv-to-excel", c0, csv, { delim: ",", sheet: o.sheetName, bold: o.bold });
  },
});
convData.convert = { from: "from", to: "to", accept: { xlsx: XLSX }, files: ["xlsx"] };
DATA_TOOLS.splice(DATA_TOOLS.findIndex((t) => t.slug === "csv-studio") + 2, 0, convData);
// The old pairs' pages, by their old names, each with a sample of its own kind.
const pair = (t: KitTool, set: Vals, sample?: string) => ({ ...pairOf(convData, t.slug, t.name, t.desc, set, t.keywords), ...(sample ? { sample } : {}) });
DATA_TOOLS.push(
  pair(own0["csv-to-json"], { from: "csv", to: "json" }),
  pair(own0["json-to-csv"], { from: "json", to: "csv" }, JSON_SAMPLE),
  pair(own0["tsv-to-csv"], { from: "tsv", to: "csv" }, TSV_SAMPLE),
  pair(own0["csv-to-tsv"], { from: "csv", to: "tsv" }),
  pair(own0["csv-delimiter-converter"], { from: "csv", to: "csv", odelim: ";" }),
  pair(own0["excel-to-csv"], { from: "xlsx", to: "csv" }),
  pair(own0["csv-to-excel"], { from: "csv", to: "xlsx" }),
  pair(via["yaml-json"], { from: "yaml", to: "json" }, YAML_SAMPLE),
  pair(via["json-to-yaml"], { from: "json", to: "yaml" }, JSON_SAMPLE),
  pair(via["xml-to-json"], { from: "xml", to: "json" }, XML_SAMPLE),
  pair(via["json-to-xml"], { from: "json", to: "xml" }, JSON_SAMPLE),
  pair(via["csv-to-sql"], { from: "csv", to: "sql" }),
  pair(via["json-to-sql"], { from: "json", to: "sql", table: "items" }, via["json-to-sql"].sample),
  // Pairs the newer formats made possible.
  { ...pairOf(convData, "json-to-toml", "JSON to TOML", "Turn JSON into a TOML config file: tables, arrays of tables and inline values", { from: "json", to: "toml" }, "json to toml config convert"), sample: JSON_SAMPLE },
  { ...pairOf(convData, "csv-to-markdown-table", "CSV to Markdown Table", "Turn CSV, TSV or spreadsheet rows into a Markdown table for READMEs, docs and chats", { from: "csv", to: "md" }, "csv to markdown table convert") },
  { ...pairOf(convData, "csv-to-html-table", "CSV to HTML Table", "Turn CSV rows into a clean HTML <table> with a header row", { from: "csv", to: "html" }, "csv to html table convert") },
  { ...pairOf(convData, "html-table-to-csv", "HTML Table to CSV", "Paste a web page or an HTML <table> and get its rows as CSV, JSON or Excel", { from: "html", to: "csv" }, "html table to csv scrape convert"), sample: "<table>\n  <tr><th>name</th><th>city</th></tr>\n  <tr><td>Ada</td><td>London</td></tr>\n  <tr><td>Lin</td><td>Oslo</td></tr>\n</table>" },
  { ...pairOf(convData, "json-to-ndjson", "JSON to JSON Lines", "Write JSON values one per line, from a top-level array or a nested array you select", { from: "json", to: "ndjson" }, "json to ndjson jsonl json lines convert"), sample: '[{"name":"Ada","city":"London"},{"name":"Lin","city":"Oslo"}]' },
  { ...pairOf(convData, "ndjson-to-json", "JSON Lines to JSON", "Turn JSON Lines (NDJSON, .jsonl: one JSON value a line) into one JSON list, CSV or Excel", { from: "ndjson", to: "json" }, "ndjson jsonl json lines to json convert"), sample: '{"name":"Ada","city":"London"}\n{"name":"Lin","city":"Oslo"}' },
);
