// What Split PDF will make, before it runs: default ranges that fit the
// file, and the files a choice of ranges or a page count gives. The
// workspace shows them under the options; split() names its parts the same way.

import { parseRanges } from "./common";

// Pages as a label, 1-based: "4", or "2-5" for a run.
export const rangeLabel = (pages: number[]) =>
  pages.length === 1 ? `${pages[0] + 1}` : `${pages[0] + 1}-${pages[pages.length - 1] + 1}`;

// Any pages as runs: "1-3, 5".
function runs(pages: number[]) {
  const out: string[] = [];
  for (let i = 0; i < pages.length; ) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    out.push(rangeLabel(pages.slice(i, j + 1)));
    i = j + 1;
  }
  return out.join(", ");
}

// A workflow saved before sizes came in KB or MB has its limit as maxMb.
export const sizeFromMb = (o: Record<string, unknown>) =>
  o.maxMb !== undefined && o.maxSize === undefined ? { maxSize: o.maxMb, sizeUnit: "MB" } : {};

// Two halves of the file ("1-2, 3" for three pages); one page stays whole.
export function defaultRanges(total: number) {
  if (total <= 1) return "1";
  const half = Math.ceil(total / 2);
  return `${rangeLabel(Array.from({ length: half }, (_, i) => i))}, ${rangeLabel(Array.from({ length: total - half }, (_, i) => half + i))}`;
}

// The page ranges of each file a split makes, or undefined when that's only
// known once it runs (by size or by bookmarks).
export function rangesPreview(o: { splitMode?: unknown; ranges?: unknown; every?: unknown; mergeRanges?: unknown; splitParts?: unknown; splitCounts?: unknown }, total: number): string[] | undefined {
  if (o.splitMode === "parts" || o.splitMode === "counts" || o.splitMode === "oddeven") {
    const run = (from: number, n: number) => Array.from({ length: n }, (_, k) => from + k);
    // Each file's pages joined with "+" ("1+3+5", "2+4+…+98"), so the two files can't run together.
    const every = (from: number) => { const p = run(0, total).filter((i) => i % 2 === from).map((i) => i + 1); return p.length > 4 ? `${p[0]}+${p[1]}+…+${p[p.length - 1]}` : p.join("+"); };
    if (o.splitMode === "oddeven") return total > 1 ? [every(0), every(1)] : ["1"];
    const out: number[][] = [];
    if (o.splitMode === "parts") {
      const n = Math.max(1, Math.min(total, Math.floor(Number(o.splitParts) || 2))), base = Math.floor(total / n), extra = total % n;
      for (let i = 0, at = 0; i < n; i++) { const len = base + (i < extra ? 1 : 0); out.push(run(at, len)); at += len; }
    } else {
      const v = String(o.splitCounts ?? "").split(/[,;\s]+/).filter(Boolean);
      if (!v.length || v.some((x) => !/^\d+$/.test(x) || +x < 1)) return [];
      let at = 0;
      for (const c of v.map(Number)) { if (at >= total) break; const len = Math.min(c, total - at); out.push(run(at, len)); at += len; }
      if (at < total) out.push(run(at, total - at));
    }
    return out.map(rangeLabel);
  }
  if (o.splitMode === "every") {
    const n = Math.max(1, Math.floor(Number(o.every) || 1));
    const out: string[] = [];
    for (let i = 0; i < total; i += n) {
      const last = Math.min(total, i + n) - 1;
      out.push(rangeLabel(last === i ? [i] : [i, last]));
    }
    return out;
  }
  if (o.splitMode !== "ranges" && o.splitMode !== undefined) return undefined;
  const groups = parseRanges(String(o.ranges ?? ""), total);
  if (o.mergeRanges) return groups.length ? [runs(groups.flat())] : [];
  return groups.map(rangeLabel);
}

// The pages (0-based) of each file a split makes, for the split preview, or
// undefined when that's only known once it runs (size, bookmarks, blank
// pages, text). Same plan as rangesPreview.
export function rangesGroups(o: { splitMode?: unknown; ranges?: unknown; every?: unknown; mergeRanges?: unknown; splitParts?: unknown; splitCounts?: unknown }, total: number): number[][] | undefined {
  const run = (from: number, n: number) => Array.from({ length: n }, (_, k) => from + k);
  const mode = o.splitMode ?? "ranges";
  if (mode === "oddeven") return total > 1 ? [0, 1].map((r) => run(0, total).filter((i) => i % 2 === r)) : [[0]];
  if (mode === "parts") {
    const n = Math.max(1, Math.min(total, Math.floor(Number(o.splitParts) || 2))), base = Math.floor(total / n), extra = total % n;
    const out: number[][] = [];
    for (let i = 0, at = 0; i < n; i++) { const len = base + (i < extra ? 1 : 0); out.push(run(at, len)); at += len; }
    return out;
  }
  if (mode === "counts") {
    const v = String(o.splitCounts ?? "").split(/[,;\s]+/).filter(Boolean);
    if (!v.length || v.some((x) => !/^\d+$/.test(x) || +x < 1)) return [];
    const out: number[][] = [];
    let at = 0;
    for (const c of v.map(Number)) { if (at >= total) break; const len = Math.min(c, total - at); out.push(run(at, len)); at += len; }
    if (at < total) out.push(run(at, total - at));
    return out;
  }
  if (mode === "every") {
    const n = Math.max(1, Math.floor(Number(o.every) || 1));
    const out: number[][] = [];
    for (let i = 0; i < total; i += n) out.push(run(i, Math.min(n, total - i)));
    return out;
  }
  if (mode !== "ranges") return undefined;
  let groups: number[][];
  try {
    groups = parseRanges(String(o.ranges ?? ""), total);
  } catch {
    return [];
  }
  return o.mergeRanges ? (groups.length ? [groups.flat()] : []) : groups;
}
