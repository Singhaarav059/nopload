// A data-quality report for a table: what is missing, what doesn't fit its
// column, outliers, duplicates, stray spaces and spelling variants, each with
// the lines it was found on, and a cleaned copy with the chosen fixes.
// Lines are numbered as in the file: with a header, the first data row is
// line 2. Everything works on the cell text; nothing is guessed from outside.
import { isDate, isNum, parseCsv, stats, toNum, type Table } from "./csv";
import { km } from "../msg";

export type Kind = "number" | "boolean" | "date" | "text";
export type Issue = { issue: string; column: string; count: number; lines: number[]; example: string; fix: string };
export type ColumnReport = { column: string; type: Kind | "empty"; filled: number; missing: number; unique: number; mismatches: number; outliers: number; variants: number };
export type Fixes = {
  trim: boolean; // stray spaces
  placeholders: boolean; // "N/A", "null"… become empty
  variants: boolean; // "delhi", "Delhi " → the most common spelling
  dupes: boolean; // drop repeated rows
  empty: boolean; // drop empty rows
  missing: "keep" | "drop" | "mean" | "median" | "mode";
  outliers: "keep" | "drop";
  flag: boolean; // an Issues column naming each row's problems
};
export type Report = { rows: number; cols: number; cells: number; clean: number; issues: Issue[]; columns: ColumnReport[]; ragged: number[]; fixed: Table; changes: number };

// What people type for "no value".
const PLACEHOLDER = /^(n\/?a|null|nil|none|nan|undefined|-+|\?+|missing|#n\/a)$/i;
const BOOL = /^(true|false|yes|no)$/i;
const kindOf = (v: string): Kind => (isNum(v) ? "number" : BOOL.test(v.trim()) ? "boolean" : isDate(v.trim()) ? "date" : "text");
const dateShape = (v: string) => (/^\d{4}-\d{2}-\d{2}/.test(v.trim()) ? "YYYY-MM-DD" : v.trim().replace(/\d/g, "9").replace(/9+/g, (m) => (m.length > 2 ? "YYYY" : "DD")));
const key = (v: string) => v.trim().replace(/\s+/g, " ").toLocaleLowerCase();
// Of a word's spellings, the most used; on a tie, the one with capitals
// where words start ("Tokyo" over "tokyo"), then the first seen.
const capped = (v: string) => (v.match(/(^|\s)\p{Lu}/gu) ?? []).length - (v === v.toLocaleUpperCase() && /\p{L}{2}/u.test(v) ? 1 : 0);
const byUse = <T>(a: [string, T], b: [string, T], n: (x: T) => number) => n(b[1]) - n(a[1]) || capped(b[0]) - capped(a[0]);
const LIMIT = 5;

// `clean`: a cleaned copy was asked for, so the fixes are switches beside the report.
export function quality(text: string, o: { delim?: string; header: boolean; fixes: Fixes; clean?: boolean }): Report {
  // What the Fix column says: done, the switch that does it, or that the cleaned copy can.
  const can = (on: boolean, done: string, label: string) => (on ? done : o.clean ? km("Turn on “{label}”", { label }) : km("Fixable: choose a cleaned copy ({label})", { label }));
  const raw = parseCsv(text.replace(/^﻿/, ""), o.delim || undefined);
  const width = o.header ? (raw[0]?.length ?? 0) : raw.reduce((m, r) => Math.max(m, r.length), 0);
  const first = o.header ? 1 : 0;
  const head = o.header ? Array.from({ length: width }, (_, i) => raw[0]?.[i]?.trim() || `Column ${i + 1}`) : Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
  const body = raw.slice(first);
  const lineOf = (i: number) => i + first + 1;
  // Rows with more or fewer cells than the header (a stray delimiter or a lost quote).
  const ragged = body.flatMap((r, i) => (r.length !== width && r.some((x) => x.trim()) ? [lineOf(i)] : []));
  const rows = body.map((r) => Array.from({ length: width }, (_, c) => r[c] ?? ""));
  const issues: Issue[] = [];
  const add = (issue: string, column: string, lines: number[], example: string, fix: string) => {
    if (lines.length) issues.push({ issue, column, count: lines.length, lines: lines.slice(0, LIMIT), example, fix });
  };
  // Which cells have which problems, by row, for the flag column and the score.
  const bad = rows.map(() => new Set<string>());
  const mark = (i: number, what: string) => bad[i].add(what);

  if (ragged.length) add(km("Wrong number of cells"), "", ragged, String(body[ragged[0] - first - 1]?.length ?? ""), km("Check the delimiter and quotes on these lines"));
  const blank = rows.flatMap((r, i) => (r.every((x) => !x.trim()) ? [i] : []));
  add(km("Empty rows"), "", blank.map(lineOf), "", can(o.fixes.empty, km("Dropped"), km("Drop empty rows")));
  const seen = new Map<string, number>();
  const dupes: number[] = [];
  rows.forEach((r, i) => {
    if (blank.includes(i)) return;
    const k = r.join("\u0001");
    if (seen.has(k)) {
      dupes.push(i);
      mark(i, "duplicate");
    } else seen.set(k, i);
  });
  add(km("Duplicate rows"), "", dupes.map(lineOf), dupes.length ? km("same as line {n}", { n: lineOf(seen.get(rows[dupes[0]].join("\u0001"))!) }) : "", can(o.fixes.dupes, km("Dropped, first kept"), km("Drop duplicate rows")));

  const columns: ColumnReport[] = head.map((name, c) => {
    const cells = rows.map((r) => r[c]);
    const isGap = (v: string) => !v.trim() || PLACEHOLDER.test(v.trim());
    const filledIdx = cells.flatMap((v, i) => (isGap(v) || blank.includes(i) ? [] : [i]));
    const live = rows.length - blank.length;
    const empty = cells.flatMap((v, i) => (!v.trim() && !blank.includes(i) ? [i] : []));
    const fake = cells.flatMap((v, i) => (v.trim() && PLACEHOLDER.test(v.trim()) ? [i] : []));
    for (const i of [...empty, ...fake]) mark(i, `${name} missing`);
    add(km("Missing values"), name, empty.map(lineOf), "", o.fixes.missing === "keep" ? (o.clean ? km("Choose a fill under “Missing values”") : km("Fixable: choose a cleaned copy (Missing values)")) : o.fixes.missing === "drop" ? km("Rows dropped") : o.fixes.missing === "mean" ? km("Filled with the mean") : o.fixes.missing === "median" ? km("Filled with the median") : km("Filled with the mode"));
    add(km("“No value” written as text"), name, fake.map(lineOf), cells[fake[0]] ?? "", can(o.fixes.placeholders, km("Made empty"), km("Treat N/A, null, none and - as empty")));

    const spaced = filledIdx.filter((i) => cells[i] !== cells[i].trim() || /\s{2,}/.test(cells[i]));
    for (const i of spaced) mark(i, `${name} spaces`);
    add(km("Extra spaces"), name, spaced.map(lineOf), JSON.stringify(cells[spaced[0]] ?? ""), can(o.fixes.trim, km("Trimmed"), km("Trim spaces")));

    // The column's type: what most of its values are.
    const kinds = new Map<Kind, number>();
    for (const i of filledIdx) kinds.set(kindOf(cells[i]), (kinds.get(kindOf(cells[i])) ?? 0) + 1);
    const [top, topN] = [...kinds].sort((a, b) => b[1] - a[1])[0] ?? ["text", 0];
    const type: Kind | "empty" = filledIdx.length ? top : "empty";
    let mismatch: number[] = [];
    if (type !== "text" && type !== "empty" && topN / filledIdx.length >= 0.6) mismatch = filledIdx.filter((i) => kindOf(cells[i]) !== type);
    for (const i of mismatch) mark(i, `${name} not a ${type}`);
    add(type === "number" ? km("Not a number") : type === "date" ? km("Not a date") : type === "boolean" ? km("Not a boolean") : `Not a ${type}`, name, mismatch.map(lineOf), cells[mismatch[0]] ?? "", o.fixes.flag ? km("Named in the Issues column") : km("Check these by hand"));
    if (type === "date") {
      const shapes = new Map<string, number[]>();
      for (const i of filledIdx) if (kindOf(cells[i]) === "date") shapes.set(dateShape(cells[i]), [...(shapes.get(dateShape(cells[i])) ?? []), i]);
      if (shapes.size > 1) {
        const [, ...rest] = [...shapes].sort((a, b) => b[1].length - a[1].length);
        const odd = rest.flatMap(([, is]) => is).sort((a, b) => a - b);
        for (const i of odd) mark(i, `${name} date format`);
        add(km("Mixed date formats ({formats})", { formats: [...shapes.keys()].join(", ") }), name, odd.map(lineOf), cells[odd[0]], km("Write them all one way"));
      }
    }

    // Outliers: Tukey's fences, 1.5 times the middle half beyond the quartiles.
    let outliers: number[] = [];
    const numIdx = type === "number" ? filledIdx.filter((i) => isNum(cells[i])) : [];
    const s = numIdx.length >= 5 ? stats(numIdx.map((i) => toNum(cells[i]))) : null;
    if (s && s.q3 > s.q1) {
      const lo = s.q1 - 1.5 * (s.q3 - s.q1);
      const hi = s.q3 + 1.5 * (s.q3 - s.q1);
      outliers = numIdx.filter((i) => toNum(cells[i]) < lo || toNum(cells[i]) > hi);
      for (const i of outliers) mark(i, `${name} outlier`);
      add(km("Outliers (outside {lo} to {hi})", { lo: +lo.toFixed(4), hi: +hi.toFixed(4) }), name, outliers.map(lineOf), cells[outliers[0]] ?? "", o.fixes.outliers === "drop" ? km("Rows dropped") : o.clean ? km("Check these by hand, or drop them under “Outliers”") : km("Check these by hand"));
    }

    // The same word spelled more than one way: case and spacing only.
    let variants = 0;
    if (type === "text") {
      const groups = new Map<string, Map<string, number[]>>();
      for (const i of filledIdx) {
        const g = groups.get(key(cells[i])) ?? new Map<string, number[]>();
        g.set(cells[i].trim(), [...(g.get(cells[i].trim()) ?? []), i]);
        groups.set(key(cells[i]), g);
      }
      for (const g of groups.values()) {
        if (g.size < 2) continue;
        variants++;
        const [main, ...others] = [...g].sort((a, b) => byUse(a, b, (x) => x.length));
        const odd = others.flatMap(([, is]) => is).sort((a, b) => a - b);
        for (const i of odd) mark(i, `${name} spelling`);
        add(km("Spelled more than one way"), name, odd.map(lineOf), `${others.map(([v]) => v).join(", ")} → ${main[0]}`, can(o.fixes.variants, km("All written “{value}”", { value: main[0] }), km("Unify spellings that differ only in case or spaces")));
      }
    }
    return { column: name, type, filled: filledIdx.length, missing: live - filledIdx.length, unique: new Set(filledIdx.map((i) => cells[i].trim())).size, mismatches: mismatch.length, outliers: outliers.length, variants };
  });

  // ID-like columns should not repeat.
  head.forEach((name, c) => {
    if (!/(^|[_\s-])(id|key|code|uuid)$|^(id|no\.?|number|#)$/i.test(name.trim())) return;
    const first = new Map<string, number>();
    const rep = rows.flatMap((r, i) => {
      const v = r[c].trim();
      if (!v || dupes.includes(i) || blank.includes(i)) return [];
      if (first.has(v)) return [i];
      first.set(v, i);
      return [];
    });
    for (const i of rep) mark(i, `${name} repeated`);
    add(km("Repeated ID"), name, rep.map(lineOf), rows[rep[0]]?.[c] ?? "", km("Check these by hand"));
  });

  // The cleaned copy.
  let changes = 0;
  const set = (r: string[], c: number, v: string) => {
    if (r[c] !== v) {
      r[c] = v;
      changes++;
    }
  };
  let out = rows.map((r) => [...r]);
  const keep = out.map((_, i) => !(o.fixes.empty && blank.includes(i)) && !(o.fixes.dupes && dupes.includes(i)));
  for (const r of out) {
    r.forEach((v, c) => {
      if (o.fixes.trim) set(r, c, r[c].trim().replace(/\s{2,}/g, " "));
      if (o.fixes.placeholders && PLACEHOLDER.test(r[c].trim())) set(r, c, "");
      void v;
    });
  }
  if (o.fixes.variants) {
    head.forEach((_, c) => {
      if (columns[c].type !== "text") return;
      const count = new Map<string, Map<string, number>>();
      out.forEach((r, i) => {
        if (!keep[i] || !r[c].trim()) return;
        const g = count.get(key(r[c])) ?? new Map<string, number>();
        g.set(r[c].trim(), (g.get(r[c].trim()) ?? 0) + 1);
        count.set(key(r[c]), g);
      });
      const best = new Map([...count].map(([k, g]) => [k, [...g].sort((a, b) => byUse(a, b, (x) => x))[0][0]]));
      out.forEach((r) => r[c].trim() && set(r, c, best.get(key(r[c])) ?? r[c]));
    });
  }
  const outlierRows = new Set(bad.flatMap((b, i) => ([...b].some((x) => x.endsWith(" outlier")) ? [i] : [])));
  for (let i = 0; i < out.length; i++) {
    if (o.fixes.outliers === "drop" && outlierRows.has(i)) keep[i] = false;
    if (o.fixes.missing === "drop" && out[i].some((v) => !v.trim() || PLACEHOLDER.test(v.trim()))) keep[i] = false;
  }
  if (["mean", "median", "mode"].includes(o.fixes.missing)) {
    head.forEach((_, c) => {
      const vals = out.filter((r, i) => keep[i] && r[c].trim() && !PLACEHOLDER.test(r[c].trim())).map((r) => r[c].trim());
      let fill = "";
      if (o.fixes.missing === "mode" || columns[c].type !== "number") {
        const n = new Map<string, number>();
        for (const v of vals) n.set(v, (n.get(v) ?? 0) + 1);
        fill = [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
      } else {
        const st = stats(vals.filter(isNum).map(toNum));
        if (st) fill = String(+(o.fixes.missing === "mean" ? st.mean : st.median).toFixed(4));
      }
      if (fill) out.forEach((r, i) => keep[i] && (!r[c].trim() || PLACEHOLDER.test(r[c].trim())) && set(r, c, fill));
    });
  }
  const outHead = o.fixes.flag ? [...head, "Issues"] : head;
  if (o.fixes.flag) out = out.map((r, i) => [...r, [...bad[i]].join("; ")]);
  out = out.filter((_, i) => keep[i]);
  changes += rows.length - out.length;

  const cells = (rows.length - blank.length) * width;
  const flagged = bad.reduce((n, b, i) => n + (blank.includes(i) ? 0 : b.has("duplicate") ? width : new Set([...b].map((x) => x.replace(/ (missing|spaces|not a \w+|date format|outlier|spelling|repeated)$/, ""))).size), 0);
  return { rows: rows.length, cols: width, cells, clean: cells ? Math.max(0, (cells - flagged) / cells) : 1, issues, columns, ragged, fixed: { head: outHead, rows: out }, changes };
}
