import { pm } from "@/lib/panels/words";
import { parseCsv } from "./csv";
type RecordRow = { data: Record<string, unknown>; start: number; end: number };
function records(text: string, format: string): RecordRow[] {
  if (format === "ndjson") {
    const rows: RecordRow[] = [];
    for (const line of text.matchAll(/[^\r\n]+/g)) {
      if (!line[0].trim()) continue;
      const data = JSON.parse(line[0]);
      if (!data || Array.isArray(data) || typeof data !== "object") throw Error();
      rows.push({ start: line.index, end: line.index + line[0].length, data });
    }
    return rows;
  }
  if (format === "json") {
    const value = JSON.parse(text);
    const rows = Array.isArray(value) ? value : [value];
    if (rows.some((x) => !x || Array.isArray(x) || typeof x !== "object")) throw Error();
    let start = 0,
      depth = 0,
      quoted = false;
    const result: RecordRow[] = [];
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted && c === "\\") {
        i++;
        continue;
      }
      if (c === '"') quoted = !quoted;
      if (quoted) continue;
      if (c === "{" && depth++ === 0) start = i;
      if (c === "}" && --depth === 0) result.push({ data: rows[result.length], start, end: i + 1 });
    }
    return result;
  }
  const [head, ...rows] = parseCsv(text, format === "tsv" ? "\t" : ",");
  if (!head || new Set(head).size !== head.length) throw Error();
  const spans: { start: number; end: number }[] = [];
  let start = 0,
    quoted = false;
  for (let i = 0; i <= text.length; i++) {
    if (text[i] === '"') quoted = !quoted;
    if (!quoted && (text[i] === "\n" || text[i] === "\r" || i === text.length)) {
      if (i > start && text.slice(start, i) !== '""') spans.push({ start, end: i });
      if (text[i] === "\r" && text[i + 1] === "\n") i++;
      start = i + 1;
    }
  }
  if (quoted || rows.some((row) => row.length !== head.length) || spans.length !== rows.length + 1) throw Error();
  return rows.map((row, i) => ({ ...spans[i + 1], data: Object.fromEntries(head.map((key, j) => [key, row[j]])) }));
}
const kind = (v: unknown) => (Array.isArray(v) ? "array" : v === null ? "null" : typeof v);
export function rowReview(a: string, b: string, from: string, to: string) {
  if (a.length + b.length > 2000000) throw Error();
  const left = records(a, from),
    right = records(b, to);
  const fields = (rows: RecordRow[]) => new Set(rows.flatMap((row) => Object.keys(row.data)));
  const before = fields(left),
    after = fields(right);
  let total = 0;
  // A unique shared identifier lets us compare reordered records without
  // assigning a deleted row's values to the next record.
  const candidate = [...before].find(
    (key) =>
      /^(id|uuid|sku|key|record_id)$/i.test(key) &&
      after.has(key) &&
      [left, right].every((rows) => {
        const values = rows.map((r) => r.data[key]);
        return (
          values.every((v) => (typeof v === "string" || typeof v === "number") && String(v).trim().length > 0) &&
          new Set(values.map(String)).size === values.length
        );
      }),
  );
  const lookup = candidate ? new Map(right.map((r) => [String(r.data[candidate]), r.data])) : null;
  const sourceIds = candidate ? new Set(left.map((r) => String(r.data[candidate]))) : null;
  const added =
    candidate && sourceIds
      ? right.filter((r) => !sourceIds.has(String(r.data[candidate]))).length
      : Math.max(0, right.length - left.length);
  const missing = left.length - right.length + added;
  const jumps: { start: number; end: number; label: string }[] = [];
  for (const [i, row] of left.entries()) {
    const dest = lookup && candidate ? lookup.get(String(row.data[candidate])) : right[i]?.data;
    for (const [key, value] of Object.entries(row.data)) {
      const other = dest?.[key];
      const change = !dest
        ? pm("missing row")
        : !Object.hasOwn(dest, key)
          ? pm("missing field")
          : kind(value) !== kind(other)
            ? kind(value) + " → " + kind(other)
            : JSON.stringify(value) !== JSON.stringify(other)
              ? pm("value changed")
              : "";
      if (change) {
        total++;
        if (jumps.length < 10000)
          jumps.push({ start: row.start, end: row.end, label: pm("Row {n}", { n: i + 1 }) + " · " + key + " · " + change });
      }
    }
  }
  return {
    summary: [
      pm("Records: {before} → {after}", { before: left.length, after: right.length }),
      pm("Added: {n}", { n: added }),
      pm("Missing: {n}", { n: missing }),
      pm("Source cell differences: {n}", { n: total }),
      pm("Matched by: {key}", { key: candidate || pm("position") }),
      pm("Added fields: {list}", { list: [...after].filter((k) => !before.has(k)).join(", ") || "—" }),
      pm("Missing fields: {list}", { list: [...before].filter((k) => !after.has(k)).join(", ") || "—" }),
    ].join(" · "),
    jumps,
  };
}
