// Finds pages that look identical: Merge's "same page twice" finder. Pages
// are compared as small grey pictures (GRID_W x GRID_H). Pure, so
// tests/pagehash.mjs runs it in Node; src/components/workspace/SplitPreview.tsx
// draws the pictures.
import { pageRuns } from "./split-plan";

export const GRID_W = 120;
export const GRID_H = 160;

// A page that's all one tone (a blank sheet) has nothing to repeat.
export const isFlat = (g: Uint8Array) => {
  let lo = 255, hi = 0;
  for (let i = 0; i < g.length; i++) { if (g[i] < lo) lo = g[i]; if (g[i] > hi) hi = g[i]; }
  return hi - lo < 24;
};

// A coarse picture (6 x 8 averages in 8 levels): identical pages always share
// a key, so only pages with the same key are compared cell by cell.
export function coarseKey(g: Uint8Array): string {
  const cw = GRID_W / 6, ch = GRID_H / 8;
  let key = "";
  for (let by = 0; by < 8; by++) for (let bx = 0; bx < 6; bx++) {
    let sum = 0;
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) sum += g[(by * ch + y) * GRID_W + bx * cw + x];
    key += ((sum / (cw * ch)) >> 5).toString(8);
  }
  return key;
}

// Two pages that look the same: hardly any cell differs much. A changed
// digit or name on an otherwise equal page differs in more cells than this allows.
export function sameLook(a: Uint8Array, b: Uint8Array): boolean {
  let big = 0, sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    sum += d;
    if (d > 40 && ++big > 3) return false;
  }
  return sum / a.length <= 2.5;
}

export type PageRef = { file: number; page: number };

// Every page that repeats an earlier one (earlier in file order, then page
// order), with the page it repeats.
export function findRepeats(grids: { ref: PageRef; grid: Uint8Array }[]): { page: PageRef; of: PageRef }[] {
  const buckets = new Map<string, { ref: PageRef; grid: Uint8Array }[]>();
  const out: { page: PageRef; of: PageRef }[] = [];
  for (const item of grids) {
    if (isFlat(item.grid)) continue;
    const key = coarseKey(item.grid);
    const list = buckets.get(key) ?? [];
    const first = list.find((o) => sameLook(o.grid, item.grid));
    if (first) out.push({ page: item.ref, of: first.ref });
    else list.push(item);
    buckets.set(key, list);
  }
  return out;
}

// Merge's "pages from each file" lines with the repeats left out: one line
// per file, from the pages each file keeps now (`base`, null = all of it).
// A file that is nothing but repeats can't be emptied (an empty line means
// the whole file), so it is kept and listed in `whole`.
export function linesWithout(counts: number[], base: (number[] | null)[], drop: PageRef[]): { lines: string[]; whole: number[] } {
  const gone = new Set(drop.map((d) => `${d.file}:${d.page}`));
  const whole: number[] = [];
  const lines = counts.map((n, fi) => {
    const all = base[fi] ?? Array.from({ length: n }, (_, i) => i);
    const pages = all.filter((p) => !gone.has(`${fi}:${p}`));
    if (pages.length === all.length) return base[fi] ? pageRuns(all) : "";
    if (!pages.length) { whole.push(fi); return base[fi] ? pageRuns(all) : ""; }
    return pageRuns(pages);
  });
  return { lines, whole };
}
