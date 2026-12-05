// Put pages in printed order: finds the page number each page prints and
// sorts by it. Pure, so tests/pageorder.mjs runs it in Node.
// src/lib/pdf/printed.ts reads the lines (text layer, OCR for scans).

// A line of text on a page, with its top and bottom as a share of the page height (0 top, 1 bottom).
export type PrintedLine = { text: string; top: number; bottom: number };
export type Reading = { lines: PrintedLine[]; turn?: number };

type Form = "whole" | "trailing" | "leading";
type Edge = "top" | "bottom";
const EDGE = 0.11;
const WORDS = "page|pg|p|seite|página|pagina|pág|sayfa|no|nr|#";

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

// The page number a line prints in one form, or undefined.
function numberIn(text: string, form: Form, max: number): number | undefined {
  const l = flat(text);
  const ok = (v: string | undefined) => (v && v.length <= 4 && +v >= 0 && +v <= max ? +v : undefined);
  if (form === "whole") {
    // "7", "- 7 -", "Page 7", "Page 7 of 12", "7 / 12"
    const m = new RegExp(`^[-–—\\s|•·]*(?:(?:${WORDS})\\.?\\s*)?(\\d{1,4})\\s*(?:(?:of|/|von|de)\\s*\\d{1,4})?[-–—\\s|•·]*$`, "i").exec(l);
    return ok(m?.[1]);
  }
  if (form === "trailing") {
    // "Acme Corp    7", "Annual report | Page 7"
    const m = new RegExp(`\\S\\s*(?:\\||•|·|-|–|—|\\s)\\s*(?:(?:${WORDS})\\.?\\s*)?(\\d{1,4})\\s*(?:(?:of|/|von|de)\\s*\\d{1,4})?$`, "i").exec(l);
    return ok(m?.[1]);
  }
  const m = new RegExp(`^(?:(?:${WORDS})\\.?\\s*)?(\\d{1,4})\\s*(?:(?:of|/|von|de)\\s*\\d{1,4})?\\s*(?:\\||•|·|-|–|—|\\s)\\s*\\S`, "i").exec(l);
  return ok(m?.[1]);
}

const FORMS: Form[] = ["whole", "trailing", "leading"];

// The number each page prints (null where none could be read), taken from
// the one place (top or bottom, one form of line) where most pages have a
// number and the numbers differ. Null for every page when no place does.
export function printedNumbers(pages: Reading[]): { numbers: (number | null)[]; edge?: Edge } {
  const n = pages.length;
  const none = { numbers: pages.map(() => null) };
  if (n < 2) return none;
  const max = Math.max(n * 3, 50);
  let best: { numbers: (number | null)[]; score: number; edge: Edge } | null = null;
  for (const edge of ["bottom", "top"] as Edge[]) {
    for (const form of FORMS) {
      const nums = pages.map((p) => {
        const inEdge = p.lines.filter((l) => (edge === "top" ? l.top < EDGE : l.bottom > 1 - EDGE));
        // The line closest to the edge first.
        inEdge.sort((a, b) => (edge === "top" ? a.top - b.top : b.bottom - a.bottom));
        for (const l of inEdge) {
          const v = numberIn(l.text, form, max);
          if (v !== undefined) return v;
        }
        return null;
      });
      const found = nums.filter((v): v is number => v !== null);
      const distinct = new Set(found).size;
      // Most pages numbered, and the numbers mostly different.
      if (found.length < Math.max(2, Math.ceil(n / 2)) || distinct < Math.max(2, Math.ceil(found.length * 0.7))) continue;
      // A whole-line number beats a trailing one at the same coverage.
      const score = distinct * 10 + (form === "whole" ? 3 : form === "trailing" ? 1 : 0) + (edge === "bottom" ? 0.5 : 0);
      if (!best || score > best.score) best = { numbers: nums, score, edge };
    }
  }
  return best ? { numbers: best.numbers, edge: best.edge } : none;
}

export type OrderPlan = {
  // New order, as indexes into the old one.
  order: number[];
  // Page numbers no page prints between the lowest and the highest.
  missing: number[];
  // Page numbers more than one page prints, with the old indexes of those pages.
  duplicates: { n: number; pages: number[] }[];
  // Pages no number was read from (they stay after the page before them).
  unread: number[];
  changed: boolean;
};

// Sorts by printed number. A page without a number stays right after the
// page that came before it, so a cover or an unnumbered insert isn't flung
// to the front; pages with the same number keep their order.
export function orderPlan(numbers: (number | null)[]): OrderPlan {
  const blocks: { n: number; idx: number[] }[] = [];
  numbers.forEach((v, i) => {
    if (v === null) {
      if (blocks.length) blocks[blocks.length - 1].idx.push(i);
      else blocks.push({ n: -Infinity, idx: [i] });
    } else blocks.push({ n: v, idx: [i] });
  });
  const sorted = blocks.map((b, i) => ({ b, i })).sort((x, y) => (x.b.n === y.b.n ? x.i - y.i : x.b.n < y.b.n ? -1 : 1)).map((x) => x.b);
  const order = sorted.flatMap((b) => b.idx);
  const seen = new Map<number, number[]>();
  numbers.forEach((v, i) => v !== null && seen.set(v, [...(seen.get(v) ?? []), i]));
  const values = [...seen.keys()].sort((a, b) => a - b);
  const missing: number[] = [];
  if (values.length) for (let v = values[0]; v <= values[values.length - 1] && missing.length < 200; v++) if (!seen.has(v)) missing.push(v);
  const duplicates = values.filter((v) => seen.get(v)!.length > 1).map((v) => ({ n: v, pages: seen.get(v)! }));
  const unread = numbers.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
  return { order, missing, duplicates, unread, changed: order.some((v, i) => v !== i) };
}

// "3, 4, 7-9" for a list of numbers.
export function numberRuns(list: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < list.length; ) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
    out.push(j - i >= 2 ? `${list[i]}-${list[j]}` : list.slice(i, j + 1).join(", "));
    i = j + 1;
  }
  return out.join(", ");
}
