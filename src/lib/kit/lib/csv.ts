// CSV the way spreadsheets write it (RFC 4180): quotes, doubled quotes,
// newlines inside quotes. The delimiter is guessed unless given.

export function guessDelimiter(s: string) {
  const head = s.split(/\r?\n/).slice(0, 5).join("\n");
  const score = (d: string) => head.split("\n").map((l) => l.split(d).length - 1);
  return [",", "\t", ";", "|"].map((d) => ({ d, n: score(d) })).filter((x) => x.n[0] > 0).sort((a, b) => {
    const va = new Set(a.n).size, vb = new Set(b.n).size;
    return va - vb || b.n[0] - a.n[0];
  })[0]?.d ?? ",";
}

export function parseCsv(s: string, delim?: string): string[][] {
  s = s.replace(/^\ufeff/, ""); // Excel's UTF-8 BOM isn't part of the first header
  const d = delim || guessDelimiter(s);
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell === "") q = true;
    else if (c === d) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

export function toCsv(rows: (string | number | boolean | null | undefined)[][], d = ",") {
  return rows.map((r) => r.map((c) => {
    const s = c == null ? "" : String(c);
    return s.includes(d) || /["\n\r]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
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
