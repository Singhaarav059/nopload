// CSV the way spreadsheets write it (RFC 4180): quotes, doubled quotes,
// newlines inside quotes. The delimiter is guessed unless given.

export function guessDelimiter(s: string) {
  // Score complete records instead of physical lines, and never count
  // separators inside quotes. Bound the sample for very large files.
  const sample = s.replace(/^\ufeff/, "").slice(0, 64 * 1024);
  return [",", "\t", ";", "|"].map((d) => ({ d, n: scanCsv(sample, d, 5).rows.map((r) => r.length) }))
    .filter((x) => x.n[0] > 1).sort((a, b) => {
      const va = new Set(a.n).size, vb = new Set(b.n).size;
      return va - vb || b.n[0] - a.n[0];
    })[0]?.d ?? ",";
}

function scanCsv(s: string, d: string, limit = Infinity) {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false, started = false, closed = false;
  let misplacedQuotes = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; }
        else { quoted = false; closed = true; }
      } else cell += c;
    } else if (c === d[0] && s.startsWith(d, i)) {
      row.push(cell); cell = ""; started = closed = false; i += d.length - 1;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      // Ignore physical blank lines but keep explicitly quoted empty cells.
      if (started || row.length) { row.push(cell); rows.push(row); }
      if (rows.length === limit) return { rows, unclosedQuote: false, misplacedQuotes };
      row = []; cell = ""; started = closed = false;
    } else if (c === '"' && !started) {
      quoted = started = true;
    } else {
      if (closed || c === '"') misplacedQuotes = true;
      cell += c; started = true;
    }
  }
  if (started || row.length) { row.push(cell); rows.push(row); }
  return { rows, unclosedQuote: quoted, misplacedQuotes };
}

export function inspectCsv(s: string, delim?: string) {
  const text = s.replace(/^\ufeff/, ""); // Excel's UTF-8 BOM isn't part of the first header
  return scanCsv(text, delim || guessDelimiter(text));
}

export function parseCsv(s: string, delim?: string): string[][] {
  return inspectCsv(s, delim).rows;
}

export function toCsv(rows: (string | number | boolean | null | undefined)[][], d = ",") {
  return rows.map((r) => r.map((c) => {
    const s = c == null ? "" : String(c);
    return (s === "" && r.length === 1) || s.includes(d) || /["\n\r]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(d)).join("\n");
}

export type Table = { head: string[]; rows: string[][] };
export function table(s: string, delim?: string, header = true): Table {
  const r = parseCsv(s.replace(/^﻿/, ""), delim);
  if (!r.length) return { head: [], rows: [] };
  const w = r.reduce((m, x) => Math.max(m, x.length), 0); // not Math.max(...r): that overflows the stack past ~120k rows
  const pad = (x: string[]) => Array.from({ length: w }, (_, i) => x[i] ?? "");
  if (!header) return { head: Array.from({ length: w }, (_, i) => `Column ${i + 1}`), rows: r.map(pad) };
  return { head: pad(r[0]).map((h, i) => h.trim() || `Column ${i + 1}`), rows: r.slice(1).map(pad) };
}

export const isNum = (v: string) => /^\s*-?(\d+([.,]\d{3})*|\d*)(\.\d+)?([eE][-+]?\d+)?\s*$/.test(v) && /\d/.test(v);
export const toNum = (v: string) => parseFloat(v.replace(/,(?=\d{3}\b)/g, ""));
export const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?/.test(v) || /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(v);

export function columnType(values: string[]) {
  const v = values.filter((x) => x.trim() !== "");
  if (!v.length) return "empty";
  if (v.every(isNum)) return v.every((x) => /^-?\d+$/.test(x.trim().replace(/,/g, ""))) ? "integer" : "number";
  if (v.every((x) => /^(true|false|yes|no|0|1)$/i.test(x.trim()))) return "boolean";
  if (v.every(isDate)) return "date";
  return "text";
}

export function stats(nums: number[]) {
  const n = nums.length;
  if (!n) return null;
  const s = [...nums].sort((a, b) => a - b);
  const sum = s.reduce((a, x) => a + x, 0);
  const mean = sum / n;
  const variance = n > 1 ? s.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1) : 0;
  const pvar = s.reduce((a, x) => a + (x - mean) ** 2, 0) / n;
  const q = (p: number) => { const i = (n - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
  const freq = new Map<number, number>();
  for (const x of s) freq.set(x, (freq.get(x) ?? 0) + 1);
  let top = 0; for (const c of freq.values()) top = Math.max(top, c); // no spread: 120k+ values overflow the stack
  const mode = top > 1 ? [...freq].filter(([, c]) => c === top).map(([x]) => x) : [];
  return { n, sum, mean, min: s[0], max: s[n - 1], range: s[n - 1] - s[0], median: q(0.5), q1: q(0.25), q3: q(0.75), variance, sd: Math.sqrt(variance), psd: Math.sqrt(pvar), pvariance: pvar, mode, sorted: s, q };
}

// Numbers pasted in any shape: lines, commas, spaces, tabs.
export const numbersIn = (s: string) => (s.replace(/(?<=\d),(?=\d{3}(?!\d))/g, "").match(/-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/gi) ?? []).map(Number).filter(Number.isFinite);

// ---- Join and lookup (Merge CSV Files) ----

const SUFFIX = new Set(["ltd", "limited", "inc", "incorporated", "llc", "llp", "corp", "corporation", "co", "company", "plc", "pvt", "private", "gmbh", "sa", "ag", "bv", "the"]);
// A key as people would call it the same: case, accents, punctuation and spaces ignored.
export const plainKey = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// Fuzzy: also without company endings ("Infosys Ltd" = "Infosys Limited").
export const fuzzyKey = (s: string) => plainKey(s).split(" ").filter((w) => !SUFFIX.has(w)).join(" ");
function editDistance(a: string, b: string) {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
export const similarity = (a: string, b: string) => { const m = Math.max(a.length, b.length); return m ? 1 - editDistance(a, b) / m : 1; };

export type JoinOptions = { key: number; keyOther: number; kind: "left" | "inner" | "full"; fuzzy: boolean; all: boolean; threshold?: number;
  keyParts?: number[]; otherKeyParts?: number[]; exact?: boolean; reviewDuplicates?: boolean; maxRows?: number };
export type Joined = { head: string[]; rows: string[][]; unmatched: string[][]; unused: string[][]; fuzzyPairs: { a: string; b: string; score: number }[];
  conflicts: { key: string; matches: number; reason: "duplicate" | "tie"; candidates: string[] }[]; rowLimitExceeded: boolean };

// Rows of `main` get the columns of `other` whose key matches. Exact (ignoring case and spacing) first; with `fuzzy`, the closest
// key above the threshold if there is no exact one. `all`: every matching row (rows repeat); otherwise the first, as VLOOKUP does.
export function joinTables(main: Table, other: Table, op: JoinOptions): Joined {
  const th = op.threshold ?? 0.84;
  const mainKeys = [op.key, ...(op.keyParts ?? [])], otherKeys = [op.keyOther, ...(op.otherKeyParts ?? [])];
  const composite = mainKeys.length > 1;
  const otherKeySet = new Set(otherKeys);
  const otherCols = other.head.map((_, i) => i).filter((i) => !otherKeySet.has(i));
  const taken = new Set(main.head);
  const addHead = otherCols.map((i) => { const base = other.head[i] || `Column ${i + 1}`; let h = base, n = 2; while (taken.has(h)) h = `${base} (${n++})`; taken.add(h); return h; });
  const head = [...main.head, ...addHead];
  const exact = new Map<string, number[]>(), loose = new Map<string, number[]>();
  const normalize = op.exact ? (value: string) => value.trim() : plainKey;
  const keyOf = (row: string[], keys: number[]) => {
    const parts = keys.map((i) => normalize(row[i] ?? ""));
    return composite ? (parts.every(Boolean) ? JSON.stringify(parts) : "") : parts[0];
  };
  const displayKey = (row: string[], keys: number[]) => composite ? JSON.stringify(keys.map((i) => row[i] ?? "")) : row[keys[0]] ?? "";
  const push = (m: Map<string, number[]>, k: string, i: number) => { const l = m.get(k); if (l) l.push(i); else m.set(k, [i]); };
  other.rows.forEach((r, i) => {
    const k = keyOf(r, otherKeys); if (!k) return;
    push(exact, k, i); if (!composite) push(loose, fuzzyKey(r[op.keyOther] ?? "") || k, i);
  });
  const looseKeys = [...loose.keys()];
  const used = new Set<number>(), rows: string[][] = [], unmatched: string[][] = [], fuzzyPairs: Joined["fuzzyPairs"] = [];
  const conflicts: Joined["conflicts"] = [];
  const capped = (): Joined => ({ head, rows: [], unmatched, unused: [], fuzzyPairs, conflicts, rowLimitExceeded: true });
  const report = (key: string, matches: number[], reason: "duplicate" | "tie") => {
    conflicts.push({ key, reason, matches: matches.length, candidates: matches.slice(0, 10).map((i) => displayKey(other.rows[i], otherKeys)) });
  };
  const blank = otherCols.map(() => "");
  for (const r of main.rows) {
    const raw = displayKey(r, mainKeys), k = keyOf(r, mainKeys);
    let fuzzyHit = false;
    let hit = k ? exact.get(k) : undefined;
    if (!hit && op.fuzzy && !composite && k) {
      const f = fuzzyKey(raw) || k;
      hit = loose.get(f);
      if (!hit) {
        let best: string[] = [], bs = th;
        for (const lk of looseKeys) {
          const score = similarity(f, lk);
          if (score > bs + 1e-10) { bs = score; best = [lk]; }
          else if (Math.abs(score - bs) <= 1e-10) best.push(lk);
        }
        if (best.length === 1) hit = loose.get(best[0]);
        if (best.length > 1) report(raw, best.flatMap((key) => loose.get(key) ?? []), "tie");
      }
      fuzzyHit = Boolean(hit);
    }
    if (hit && hit.length > 1 && op.reviewDuplicates) { report(raw, hit, "duplicate"); hit = undefined; }
    const matches = hit ? (op.all ? hit : hit.slice(0, 1)) : [];
    if (rows.length + (hit ? matches.length : op.kind === "inner" ? 0 : 1) > (op.maxRows ?? Infinity)) return capped();
    if (!hit) { unmatched.push(r); if (op.kind !== "inner") rows.push([...r, ...blank]); continue; }
    for (const i of matches) {
      used.add(i);
      rows.push([...r, ...otherCols.map((c) => other.rows[i][c] ?? "")]);
      if (fuzzyHit) {
        const b = other.rows[i][op.keyOther] ?? "";
        fuzzyPairs.push({ a: raw, b, score: Math.round(similarity(fuzzyKey(raw) || k, fuzzyKey(b) || plainKey(b)) * 100) / 100 });
      }
    }
  }
  const unused = other.rows.filter((_, i) => !used.has(i));
  if (op.kind === "full" && rows.length + unused.length > (op.maxRows ?? Infinity)) return capped();
  if (op.kind === "full") for (const r of unused) { const row = main.head.map(() => ""); mainKeys.forEach((key, i) => { row[key] = r[otherKeys[i]] ?? ""; }); rows.push([...row, ...otherCols.map((c) => r[c] ?? "")]); }
  return { head, rows, unmatched, unused, fuzzyPairs, conflicts, rowLimitExceeded: false };
}

// ---- Pivot table (CSV Studio) ----

export type Agg = "sum" | "count" | "avg" | "min" | "max";
export type Pivot = { head: string[]; rows: (string | number)[][]; cols: string[]; rowKeys: string[][]; grid: number[][]; rowTotals: number[]; colTotals: number[]; total: number };

// Group rows by one or two row fields (and optionally a column field) and add up a value field.
// Text in a number column is skipped. A group with no numbers is NaN (blank), except count.
export function pivotTable(t: Table, rowFields: number[], colField: number, valField: number, agg: Agg): Pivot {
  const blank = (v: string | undefined) => (v ?? "").trim() || "(blank)";
  const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const cks = colField >= 0 ? [...new Set(t.rows.map((r) => blank(r[colField])))].sort(coll.compare) : [""];
  const cIndex = new Map(cks.map((c, i) => [c, i]));
  type Cell = { n: number; sum: number; min: number; max: number };
  const fresh = (): Cell => ({ n: 0, sum: 0, min: Infinity, max: -Infinity });
  const add = (c: Cell, v: number) => { c.n++; c.sum += v; c.min = Math.min(c.min, v); c.max = Math.max(c.max, v); };
  const groups = new Map<string, { key: string[]; cells: Cell[]; all: Cell }>();
  const colAll = cks.map(fresh), grand = fresh();
  for (const r of t.rows) {
    const key = rowFields.map((f) => blank(r[f])), id = JSON.stringify(key);
    let g = groups.get(id);
    if (!g) { g = { key, cells: cks.map(fresh), all: fresh() }; groups.set(id, g); }
    const raw = valField >= 0 ? (r[valField] ?? "") : "";
    if (agg !== "count" && !isNum(raw)) continue;
    const v = agg === "count" ? 0 : toNum(raw), ci = colField >= 0 ? cIndex.get(blank(r[colField]))! : 0;
    for (const c of [g.cells[ci], g.all, colAll[ci], grand]) add(c, v);
  }
  const out = (c: Cell) => (agg === "count" ? c.n : !c.n ? NaN : agg === "sum" ? c.sum : agg === "avg" ? c.sum / c.n : agg === "min" ? c.min : c.max);
  const list = [...groups.values()].sort((a, b) => { for (let i = 0; i < a.key.length; i++) { const d = coll.compare(a.key[i], b.key[i]); if (d) return d; } return 0; });
  const grid = list.map((g) => g.cells.map(out)), rowTotals = list.map((g) => out(g.all));
  const fieldNames = rowFields.map((f) => t.head[f] || `Column ${f + 1}`);
  const head = [...fieldNames, ...(colField >= 0 ? [...cks, "Total"] : [agg])];
  const rows = list.map((g, i) => [...g.key, ...grid[i], ...(colField >= 0 ? [rowTotals[i]] : [])]);
  return { head, rows, cols: cks, rowKeys: list.map((g) => g.key), grid, rowTotals, colTotals: colAll.map(out), total: out(grand) };
}

/** Keep surviving rows in input order, including when selecting the last match. */
export function duplicateRows(source: string[][], idx: number[], mode: unknown) {
  const groups = new Map<string, { first: number; last: number; count: number }>();
  const key = (r: string[]) => JSON.stringify(idx.map((i) => (r[i] ?? "").trim().toLowerCase()));
  source.forEach((r, i) => {
    const k = key(r), g = groups.get(k);
    if (g) { g.last = i; g.count++; }
    else groups.set(k, { first: i, last: i, count: 1 });
  });
  const rows = source.filter((r, i) => {
    const g = groups.get(key(r))!;
    return mode === "dupes" ? g.count > 1 : i === (mode === "last" ? g.last : g.first);
  });
  return { rows, duplicates: source.length - groups.size };
}
