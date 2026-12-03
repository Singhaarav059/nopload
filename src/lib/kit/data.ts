import { type KitTool, type Out, fmt, sel, tog, nm, tx, own } from "./types";
import { table, toCsv, parseCsv, columnType, isNum, toNum, stats, numbersIn, type Table } from "./lib/csv";
import { chart, histogram } from "./lib/chart";
import { flatten } from "./developer";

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
const colIndex = (t: Table, name: string) => { const i = t.head.findIndex((h) => h.toLowerCase() === name.trim().toLowerCase()); if (i >= 0) return i; const n = parseInt(name, 10); if (n >= 1 && n <= t.head.length) return n - 1; throw new Error(`No column "${name}". Columns: ${t.head.join(", ")}`); };
const json = (s: string) => JSON.parse(s);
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
  if (typeof v === "string") return /^\d{4}-\d{2}-\d{2}T/.test(v) ? { type: "string", format: "date-time" } : /^\d{4}-\d{2}-\d{2}$/.test(v) ? { type: "string", format: "date" } : /^[\w.+-]+@[\w-]+\.[\w.]+$/.test(v) ? { type: "string", format: "email" } : /^https?:\/\//.test(v) ? { type: "string", format: "uri" } : { type: "string" };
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

function jsonError(text: string, e: Error): Out {
  const m = e.message.match(/position (\d+)/);
  if (!m) return { error: e.message };
  const pos = +m[1];
  const before = text.slice(0, pos);
  const line = before.split("\n").length, col = pos - before.lastIndexOf("\n");
  const src = text.split("\n")[line - 1] ?? "";
  return { error: `${e.message.replace(/ in JSON at position \d+.*/, "")} at line ${line}, column ${col}\n${src}\n${" ".repeat(Math.max(0, col - 1))}^` };
}

export const DATA_TOOLS: KitTool[] = [
  c({ slug: "csv-studio", name: "CSV Studio", desc: "Explore, sort, filter, profile, clean and export tabular data", input: "none", custom: "csv", featured: true }),
  c({ slug: "json-studio", name: "JSON Studio", desc: "Format, validate, explore and convert JSON", sample: JSON_SAMPLE, featured: true, opts: [sel("view", "Show", [["pretty", "Formatted"], ["tree", "Tree"], ["min", "Minified"], ["csv", "As CSV"], ["schema", "JSON Schema"]]), own(sel("ind", "Indent", [["2", "2 spaces"], ["4", "4 spaces"], ["t", "Tab"]]), { kind: "number", min: 0, max: 10, default: "3" })], run: ({ text, o }) => {
    let v: unknown;
    try { v = json(text); } catch (e) { return jsonError(text, e as Error); }
    if (o.view === "tree") return { html: TREE_CSS + tree(v) };
    if (o.view === "min") return JSON.stringify(v);
    if (o.view === "schema") return { text: JSON.stringify({ $schema: "https://json-schema.org/draft/2020-12/schema", ...(inferSchema(v) as object) }, null, 2), name: "schema.json" };
    if (o.view === "csv") { const rows = ([] as unknown[]).concat(v).map((x) => flatten(x)); const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))]; return tableOut({ head: cols, rows: rows.map((r) => cols.map((k) => cell(r[k]))) }); }
    return { text: JSON.stringify(v, null, o.ind === "t" ? "\t" : +o.ind), name: "data.json" };
  } }),
  c({ slug: "json-formatter", name: "JSON Formatter", desc: "Pretty-print JSON with clear errors when it's broken", sample: JSON_SAMPLE, featured: true, opts: [own(sel("ind", "Indent", [["2", "2 spaces"], ["4", "4 spaces"], ["t", "Tab"]]), { kind: "number", min: 0, max: 10, default: "3" })], run: ({ text, o }) => { try { return { text: JSON.stringify(json(text), null, o.ind === "t" ? "\t" : +o.ind), name: "data.json" }; } catch (e) { return jsonError(text, e as Error); } } }),
  c({ slug: "json-validator", name: "JSON Validator", desc: "Check JSON and point to the exact line and column of an error", sample: `{"name": "Ada", "age": 36,}`, run: ({ text }) => { try { const v = json(text); return { stats: [["Valid", "Yes ✓"], ["Type", Array.isArray(v) ? `array (${v.length})` : typeof v], ["Keys (top level)", v && typeof v === "object" ? Object.keys(v).length : 0], ["Size", `${new TextEncoder().encode(text).length} B`]] }; } catch (e) { return jsonError(text, e as Error); } } }),
  c({ slug: "json-viewer", name: "JSON Viewer", desc: "Browse JSON as a collapsible tree", sample: JSON_SAMPLE, run: ({ text }) => { try { return { html: TREE_CSS + tree(json(text)) }; } catch (e) { return jsonError(text, e as Error); } } }),
  c({ slug: "json-schema", name: "JSON Schema Generator", desc: "Infer a JSON Schema from sample data", sample: JSON_SAMPLE, run: ({ text }) => ({ text: JSON.stringify({ $schema: "https://json-schema.org/draft/2020-12/schema", ...(inferSchema(json(text)) as object) }, null, 2), name: "schema.json" }) }),
  c({ slug: "json-diff", name: "JSON Diff", desc: "Structural differences between two JSON documents", input: "two", sample: `{"name":"Ada","age":36,"tags":["a","b"],"city":"London"}`, sample2: `{"name":"Ada","age":37,"tags":["a"],"country":"UK"}`, run: ({ text, text2 }) => { const rows = jsonDiff(json(text), json(text2)); return { parts: [{ stats: [["Differences", rows.length], ["Added", rows.filter((r) => r[0] === "Added").length], ["Removed", rows.filter((r) => r[0] === "Removed").length], ["Changed", rows.filter((r) => r[0] === "Changed").length]] }, { table: { head: ["Change", "Path", "Before", "After"], rows } }] }; } }),
  c({ slug: "csv-to-json", name: "CSV to JSON", desc: "Rows to an array of objects, with numbers typed", opts: [delimOpt, hdr, tog("types", "Detect numbers and booleans", true), sel("shape", "Shape", [["objects", "Array of objects"], ["arrays", "Array of arrays"], ["columns", "Object of columns"]])], run: ({ text, o }) => {
    const t = T(text, o);
    const val = (v: string) => !o.types ? v : v === "" ? null : isNum(v) && !/^0\d/.test(v.trim()) ? toNum(v) : /^(true|false)$/i.test(v) ? v.toLowerCase() === "true" : v;
    const out = o.shape === "arrays" ? [t.head, ...t.rows.map((r) => r.map(val))] : o.shape === "columns" ? Object.fromEntries(t.head.map((h, i) => [h, t.rows.map((r) => val(r[i]))])) : t.rows.map((r) => Object.fromEntries(t.head.map((h, i) => [h, val(r[i])])));
    return { text: JSON.stringify(out, null, 2), name: "data.json" };
  } }),
  c({ slug: "json-to-csv", name: "JSON to CSV", desc: "An array of objects to CSV, nested fields flattened", sample: JSON_SAMPLE, opts: [own(sel("delim", "Delimiter", [[",", "Comma"], ["\t", "Tab"], [";", "Semicolon"]]), { kind: "text", placeholder: "Any character or text", default: ":" })], run: ({ text, o }) => { const rows = ([] as unknown[]).concat(json(text)).map((x) => (x && typeof x === "object" ? flatten(x) : { value: x })); const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))]; const t = { head: cols, rows: rows.map((r) => cols.map((k) => cell(r[k]))) }; return { parts: [{ table: t }, { text: toCsv([t.head, ...t.rows], String(o.delim)), name: "data.csv" }] }; } }),
  c({ slug: "csv-analyzer", name: "CSV Analyzer", desc: "Column types, fill rate, unique values, min, max and mean", opts: [delimOpt, hdr], run: ({ text, o }) => { const t = T(text, o); return { parts: [{ stats: [["Rows", t.rows.length], ["Columns", t.head.length], ["Empty cells", t.rows.flat().filter((x) => !x.trim()).length], ["Duplicate rows", t.rows.length - new Set(t.rows.map((r) => r.join("\u0001"))).size]] }, { table: { head: ["Column", "Type", "Filled", "Empty", "Unique", "Min", "Max", "Mean", "Median", "Most common"], rows: profile(t) } }] }; } }),
  c({ slug: "csv-cleaner", name: "CSV Cleaner", desc: "Trim spaces, drop empty and duplicate rows, tidy headers", opts: [delimOpt, tog("trim", "Trim cells", true), tog("empty", "Drop empty rows", true), tog("dupes", "Drop duplicate rows", true), tog("snake", "snake_case headers"), tog("emptyCols", "Drop empty columns")], run: ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    let rows = t.rows.map((r) => (o.trim ? r.map((x) => x.trim().replace(/\s{2,}/g, " ")) : r));
    if (o.empty) rows = rows.filter((r) => r.some((x) => x.trim()));
    if (o.dupes) { const seen = new Set<string>(); rows = rows.filter((r) => { const k = r.join("\u0001"); if (seen.has(k)) return false; seen.add(k); return true; }); }
    let head = t.head.map((h) => (o.snake ? h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") : h.trim()));
    if (o.emptyCols) { const keep = head.map((_, i) => rows.some((r) => r[i]?.trim())); head = head.filter((_, i) => keep[i]); rows = rows.map((r) => r.filter((_, i) => keep[i])); }
    return { parts: [{ stats: [["Rows before", t.rows.length], ["Rows after", rows.length]] }, ...([tableOut({ head, rows }, "clean.csv")] as Out[])] };
  } }),
  c({ slug: "csv-chart", name: "CSV Charts", desc: "Bar, line, area, scatter, pie and histogram charts from a CSV", opts: [delimOpt, sel("kind", "Chart", [["bar", "Bar"], ["line", "Line"], ["area", "Area"], ["scatter", "Scatter"], ["pie", "Pie"], ["donut", "Donut"], ["hist", "Histogram"]]), tx("x", "Label column", "name"), tx("y", "Value columns (comma separated)", "salary"), tx("title", "Title", ""), nm("bins", "Histogram bins", 10, 2, 60), nm("w", "Width", 840, 240, 8000, 10, "px"), nm("h", "Height", 460, 200, 8000, 10, "px")], run: ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    const ys = String(o.y).split(",").map((s) => s.trim()).filter(Boolean).map((n) => colIndex(t, n));
    if (o.kind === "hist") return { svg: histogram(t.rows.map((r) => toNum(r[ys[0]] ?? "")).filter(Number.isFinite), +o.bins, String(o.title), { w: +o.w, h: +o.h }), name: "chart.svg" };
    const xi = colIndex(t, String(o.x));
    return { svg: chart(String(o.kind), t.rows.map((r) => r[xi]), ys.map((i) => ({ name: t.head[i], values: t.rows.map((r) => toNum(r[i] ?? "") || 0) })), String(o.title), { w: +o.w, h: +o.h }), name: "chart.svg" };
  } }),
  c({ slug: "csv-duplicates", name: "CSV Duplicate Finder", desc: "Find and remove duplicate rows, by all or chosen columns", opts: [delimOpt, tx("cols", "Compare columns (empty = all)", "name,city"), sel("keep", "Output", [["unique", "Rows without duplicates"], ["dupes", "Only the duplicates"]])], run: ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    const idx = String(o.cols).trim() ? String(o.cols).split(",").map((s) => colIndex(t, s)) : t.head.map((_, i) => i);
    const count = new Map<string, number>();
    const key = (r: string[]) => idx.map((i) => (r[i] ?? "").trim().toLowerCase()).join("\u0001");
    for (const r of t.rows) count.set(key(r), (count.get(key(r)) ?? 0) + 1);
    const seen = new Set<string>();
    const rows = o.keep === "dupes" ? t.rows.filter((r) => count.get(key(r))! > 1) : t.rows.filter((r) => { const k = key(r); if (seen.has(k)) return false; seen.add(k); return true; });
    return { parts: [{ stats: [["Rows", t.rows.length], ["Duplicate rows", t.rows.length - count.size]] }, tableOut({ head: t.head, rows }, "deduped.csv")] };
  } }),
  c({ slug: "csv-missing", name: "CSV Missing Values", desc: "Find empty cells, and fill or drop them", opts: [delimOpt, sel("act", "Then", [["report", "Just report"], ["drop", "Drop rows with gaps"], ["fill", "Fill with a value"], ["mean", "Fill numbers with the column mean"]]), tx("fill", "Fill value", "N/A")], run: ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    const missing = t.head.map((h, i) => [h, t.rows.filter((r) => !(r[i] ?? "").trim()).length, `${fmt((t.rows.filter((r) => !(r[i] ?? "").trim()).length / Math.max(1, t.rows.length)) * 100, 1)}%`]);
    const report: Out = { table: { head: ["Column", "Missing", "Share"], rows: missing } };
    if (o.act === "report") return report;
    let rows = t.rows;
    if (o.act === "drop") rows = rows.filter((r) => r.every((x) => x.trim()));
    else rows = rows.map((r) => r.map((x, i) => { if (x.trim()) return x; if (o.act === "mean") { const s = stats(t.rows.map((rr) => rr[i]).filter((v) => v.trim() && isNum(v)).map(toNum)); return s ? String(+s.mean.toFixed(4)) : String(o.fill); } return String(o.fill); }));
    return { parts: [report, tableOut({ head: t.head, rows }, "filled.csv")] };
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
      rows = rows.filter((r) => { const x = (r[i] ?? "").trim(), xl = x.toLowerCase(); switch (o.op) { case "contains": return xl.includes(v); case "eq": return xl === v; case "neq": return xl !== v; case "gt": return toNum(x) > +v; case "lt": return toNum(x) < +v; case "empty": return !x; default: return !!x; } });
    }
    if (String(o.sort).trim()) { const i = colIndex(t, String(o.sort)); const ty = columnType(rows.map((r) => r[i])), num = ty === "integer" || ty === "number"; const coll = new Intl.Collator(undefined, { numeric: true });
      // Dates sort as y-m-d text (parseFloat would read only the year); d/m/y unless a middle part > 12 says m/d/y.
      const dmy = (v: string) => v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
      const mdy = rows.some((r) => +(dmy(r[i] ?? "")?.[2] ?? 0) > 12);
      const dk = (v: string) => { const m = dmy(v ?? ""); return m ? `${m[3].padStart(4, "20")}-${(mdy ? m[1] : m[2]).padStart(2, "0")}-${(mdy ? m[2] : m[1]).padStart(2, "0")}` : (v ?? "").trim(); };
      rows = [...rows].sort((a, b) => (num ? (toNum(a[i]) || 0) - (toNum(b[i]) || 0) : ty === "date" ? (dk(a[i]) < dk(b[i]) ? -1 : dk(a[i]) > dk(b[i]) ? 1 : 0) : coll.compare(a[i], b[i])) * (o.desc ? -1 : 1)); }
    return { parts: [{ stats: [["Rows kept", rows.length], ["Of", t.rows.length]] }, tableOut({ head: t.head, rows }, "filtered.csv")] };
  } }),
  c({ slug: "tsv-to-csv", name: "TSV to CSV", desc: "Tab-separated to comma-separated", sample: "name\tcity\nAda\tLondon\nLin\tOslo, Norway", run: ({ text }) => ({ text: toCsv(parseCsv(text, "\t")), name: "data.csv" }) }),
  c({ slug: "csv-to-tsv", name: "CSV to TSV", desc: "Comma-separated to tab-separated (pastes into spreadsheets)", run: ({ text }) => ({ text: toCsv(parseCsv(text, ","), "\t"), name: "data.tsv" }) }),
  c({ slug: "csv-delimiter-converter", name: "CSV Delimiter Converter", desc: "Switch between comma, semicolon, tab and pipe", opts: [delimOpt, sel("to", "Convert to", [[";", "Semicolon"], [",", "Comma"], ["\t", "Tab"], ["|", "Pipe"]])], run: ({ text, o }) => ({ text: toCsv(parseCsv(text, String(o.delim) || undefined), String(o.to)), name: "data.csv" }) }),
  c({ slug: "csv-validator", name: "CSV Validator", desc: "Find rows with the wrong number of columns and broken quotes", sample: "a,b,c\n1,2,3\n4,5\n6,\"7,8\n9,10,11", opts: [delimOpt], run: ({ text, o }) => {
    const rows = parseCsv(text, String(o.delim) || undefined);
    const w = rows[0]?.length ?? 0;
    const bad = rows.map((r, i) => [i + 1, r.length, r.join(" | ").slice(0, 80)]).filter((r) => r[1] !== w);
    const quotes = (text.match(/"/g) ?? []).length % 2 ? "Unbalanced quotes: a quoted cell never closes" : "Balanced";
    return { parts: [{ stats: [["Rows", rows.length], ["Columns (header)", w], ["Rows with a different count", bad.length], ["Quotes", quotes]] }, ...(bad.length ? [{ table: { head: ["Row", "Columns", "Content"], rows: bad } } as Out] : [])] };
  } }),
  c({ slug: "csv-formatter", name: "CSV to Text Table", desc: "Line up a CSV as a readable plain-text, Markdown or HTML table", opts: [delimOpt, sel("as", "Format", [["ascii", "Plain text"], ["md", "Markdown"], ["html", "HTML"]])], run: ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    const all = [t.head, ...t.rows];
    if (o.as === "md") return { text: [`| ${t.head.join(" | ")} |`, `| ${t.head.map((_, i) => (columnType(t.rows.map((r) => r[i])) === "text" ? "---" : "--:")).join(" | ")} |`, ...t.rows.map((r) => `| ${r.map((x) => x.replace(/\|/g, "\\|")).join(" | ")} |`)].join("\n"), name: "table.md" };
    if (o.as === "html") { const e = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;"); return { text: `<table>\n  <thead><tr>${t.head.map((h) => `<th>${e(h)}</th>`).join("")}</tr></thead>\n  <tbody>\n${t.rows.map((r) => `    <tr>${r.map((x) => `<td>${e(x)}</td>`).join("")}</tr>`).join("\n")}\n  </tbody>\n</table>`, name: "table.html" }; }
    const w = t.head.map((_, i) => all.reduce((m, r) => Math.max(m, [...(r[i] ?? "")].length), 0)); // no spread: big files overflow the stack
    const line = `+${w.map((x) => "-".repeat(x + 2)).join("+")}+`;
    const row = (r: string[]) => `| ${r.map((x, i) => (x ?? "").padEnd(w[i])).join(" | ")} |`;
    return [line, row(t.head), line, ...t.rows.map(row), line].join("\n");
  } }),
  c({ slug: "csv-transpose", name: "CSV Transpose", desc: "Swap rows and columns", opts: [delimOpt], run: ({ text, o }) => { const r = parseCsv(text, String(o.delim) || undefined); const w = r.reduce((m, x) => Math.max(m, x.length), 0); return { text: toCsv(Array.from({ length: w }, (_, i) => r.map((x) => x[i] ?? ""))), name: "transposed.csv" }; } }),
  c({ slug: "csv-column-extractor", name: "CSV Column Extractor", desc: "Keep only the columns you name, in your order", opts: [delimOpt, tx("cols", "Columns", "name,city")], run: ({ text, o }) => { const t = T(text, { ...o, header: true }); const idx = String(o.cols).split(",").map((s) => colIndex(t, s)); return tableOut({ head: idx.map((i) => t.head[i]), rows: t.rows.map((r) => idx.map((i) => r[i])) }, "columns.csv"); } }),
  c({ slug: "csv-merge-files", name: "Merge CSV Files", desc: "Stack several CSV files into one, matching columns by name", input: "files", accept: ".csv,.tsv,.txt", run: async ({ files }) => {
    const ts = await Promise.all(files.map(async (f) => table(await f.text())));
    const head = [...new Set(ts.flatMap((t) => t.head))];
    const rows = ts.flatMap((t) => t.rows.map((r) => head.map((h) => r[t.head.indexOf(h)] ?? "")));
    return { parts: [{ stats: [["Files", files.length], ["Rows", rows.length], ["Columns", head.length]] }, tableOut({ head, rows }, "merged.csv")] };
  } }),
  c({ slug: "csv-split-file", name: "Split CSV File", desc: "Cut a large CSV into parts with the header on each", input: "file", accept: ".csv,.tsv,.txt", opts: [nm("n", "Rows per file", 1000, 1)], run: async ({ files, o }) => {
    const t = table(await files[0].text());
    const size = Math.max(1, +o.n);
    const base = files[0].name.replace(/\.\w+$/, "");
    const parts = Array.from({ length: Math.ceil(t.rows.length / size) }, (_, i) => ({ name: `${base}-part${i + 1}.csv`, blob: new Blob([toCsv([t.head, ...t.rows.slice(i * size, (i + 1) * size)])], { type: "text/csv" }) }));
    return { files: parts, zip: `${base}-parts.zip` };
  } }),
  c({ slug: "excel-to-csv", name: "Excel to CSV", desc: "Each sheet of an .xlsx file as CSV", input: "file", accept: ".xlsx", live: true, run: async ({ files }) => {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await files[0].arrayBuffer());
    const out: { name: string; blob: Blob }[] = [];
    let first: Table | null = null;
    wb.eachSheet((ws) => {
      const rows: string[][] = [];
      ws.eachRow({ includeEmpty: false }, (row) => { const vals = Array.from((row.values as unknown[]).slice(1), cellText); /* Array.from: values is sparse where cells are empty */ rows.push(vals); });
      if (!first && rows.length) first = { head: rows[0], rows: rows.slice(1) };
      out.push({ name: `${ws.name.replace(/[^\w.-]+/g, "_")}.csv`, blob: new Blob([toCsv(rows)], { type: "text/csv" }) });
    });
    return { parts: [...(first ? [{ table: first } as Out] : []), { files: out, zip: "sheets.zip" }] };
  } }),
  c({ slug: "csv-to-excel", name: "CSV to Excel", desc: "Turn CSV into a formatted .xlsx with typed numbers", opts: [delimOpt, tx("sheet", "Sheet name", "Sheet1"), tog("bold", "Bold header and freeze it", true)], run: async ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(String(o.sheet) || "Sheet1");
    ws.addRow(t.head);
    for (const r of t.rows) ws.addRow(r.map((v) => (isNum(v) && !/^0\d/.test(v.trim()) ? toNum(v) : v)));
    if (o.bold) { ws.getRow(1).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: 1 }]; }
    ws.columns.forEach((col, i) => { col.width = Math.min(50, [t.head[i], ...t.rows.map((r) => r[i])].reduce((m, x) => Math.max(m, String(x ?? "").length + 2), 8)); });
    const buf = await wb.xlsx.writeBuffer();
    return { files: [{ name: "data.xlsx", blob: new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }) }] };
  } }),
  c({ slug: "statistics-calculator", name: "Statistics Calculator", desc: "Mean, median, mode, quartiles, variance and more for any list of numbers", sample: "12, 15, 15, 18, 21, 24, 24, 24, 30, 42", run: ({ text }) => { const s = stats(numbersIn(text)); if (!s) return { error: "Enter some numbers." }; return { parts: [{ stats: [["Count", s.n], ["Sum", fmt(s.sum, 6)], ["Mean", fmt(s.mean, 6)], ["Median", fmt(s.median, 6)], ["Mode", s.mode.length ? s.mode.map((x) => fmt(x, 6)).join(", ") : "None"], ["Min", fmt(s.min, 6)], ["Max", fmt(s.max, 6)], ["Range", fmt(s.range, 6)], ["Q1", fmt(s.q1, 6)], ["Q3", fmt(s.q3, 6)], ["IQR", fmt(s.q3 - s.q1, 6)], ["Std dev (sample)", fmt(s.sd, 6)], ["Std dev (population)", fmt(s.psd, 6)], ["Variance (sample)", fmt(s.variance, 6)], ["Geometric mean", s.sorted.every((x) => x > 0) ? fmt(Math.exp(s.sorted.reduce((a, x) => a + Math.log(x), 0) / s.n), 6) : "—"], ["Coefficient of variation", s.mean ? `${fmt((s.sd / s.mean) * 100, 2)}%` : "—"]] }, { svg: histogram(s.sorted, Math.min(12, Math.max(4, Math.round(Math.sqrt(s.n))))) }] }; } }),
  c({ slug: "standard-deviation", name: "Standard Deviation Calculator", desc: "Sample and population standard deviation, step by step", sample: "4, 8, 15, 16, 23, 42", run: ({ text }) => { const s = stats(numbersIn(text)); if (!s) return { error: "Enter some numbers." }; return { parts: [{ stats: [["Sample SD (s)", fmt(s.sd, 6)], ["Population SD (σ)", fmt(s.psd, 6)], ["Mean", fmt(s.mean, 6)], ["Sample variance", fmt(s.variance, 6)], ["Population variance", fmt(s.pvariance, 6)], ["Count", s.n]] }, { table: { head: ["x", "x − mean", "(x − mean)²"], rows: s.sorted.map((x) => [x, fmt(x - s.mean, 4), fmt((x - s.mean) ** 2, 4)]) } }] }; } }),
  c({ slug: "percentile-calculator", name: "Percentile Calculator", desc: "Any percentile of a data set, and a value's percentile rank", sample: "55 61 64 68 70 72 75 78 81 85 88 90 94", opts: [nm("p", "Percentile", 90, 0, 100), nm("v", "Percentile rank of value", 80)], run: ({ text, o }) => { const s = stats(numbersIn(text)); if (!s) return { error: "Enter some numbers." }; const rank = (s.sorted.filter((x) => x < +o.v).length + 0.5 * s.sorted.filter((x) => x === +o.v).length) / s.n * 100; return { parts: [{ stats: [[`P${o.p}`, fmt(s.q(+o.p / 100), 4)], [`Rank of ${o.v}`, `${fmt(rank, 1)}th`], ["P25", fmt(s.q1, 4)], ["P50 (median)", fmt(s.median, 4)], ["P75", fmt(s.q3, 4)]] }, { table: { head: ["Percentile", "Value"], rows: [1, 5, 10, 25, 50, 75, 90, 95, 99].map((p) => [`P${p}`, fmt(s.q(p / 100), 4)]) } }] }; } }),
  c({ slug: "correlation-calculator", name: "Correlation and Regression", desc: "Pearson r, R² and the best-fit line for paired data", sample: "x,y\n1,2.1\n2,3.9\n3,6.2\n4,7.8\n5,10.1", opts: [delimOpt], run: ({ text, o }) => {
    const t = T(text, { ...o, header: true });
    const pts = t.rows.map((r) => [toNum(r[0]), toNum(r[1])]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
    const n = pts.length; if (n < 2) return { error: "Need at least two x,y pairs." };
    const mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
    const sxy = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0), sxx = pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0), syy = pts.reduce((a, p) => a + (p[1] - my) ** 2, 0);
    const r = sxy / Math.sqrt(sxx * syy), b = sxy / sxx, a = my - b * mx;
    return { stats: [["Pearson r", fmt(r, 4)], ["R²", fmt(r * r, 4)], ["Slope", fmt(b, 6)], ["Intercept", fmt(a, 6)], ["Line", `y = ${fmt(b, 4)}x ${a < 0 ? "−" : "+"} ${fmt(Math.abs(a), 4)}`], ["Pairs", n]] };
  } }),
  c({ slug: "frequency-table", name: "Frequency Table", desc: "Count how often each value appears in a column or list", sample: "red\nblue\nred\ngreen\nblue\nred", opts: [tog("ci", "Ignore case", true)], run: ({ text, o }) => { const f = new Map<string, number>(); const items = text.split(/\r?\n|,/).map((x) => x.trim()).filter(Boolean); for (const x of items) { const k = o.ci ? x.toLowerCase() : x; f.set(k, (f.get(k) ?? 0) + 1); } const rows = [...f].sort((a, b) => b[1] - a[1]); return { parts: [{ table: { head: ["Value", "Count", "Share"], rows: rows.map(([k, n]) => [k, n, `${fmt((n / items.length) * 100, 1)}%`]) } }, { svg: chart("bar", rows.slice(0, 30).map((r) => r[0]), [{ name: "Count", values: rows.slice(0, 30).map((r) => r[1]) }]) }] }; } }),
];
