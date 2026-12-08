// Card grids that end on a whole row (bench.css, "rows that fill").
// The grid's column count follows its container's width, so the server can't
// know it; instead every item says at which column counts it hides (data-h)
// or spans two columns (data-w), and the CSS for each count applies those.
//
// - A bounded list (a few picks with a "See all" link beside it) shows only
//   whole rows: at most `rows` rows, or `narrow` items at one or two columns.
// - An unbounded list (a family's every tool) shows everything; where one card
//   would sit alone on the last row, the first card spans two columns instead,
//   so the last row holds two.
export const FILL_COLS = [1, 2, 3, 4, 5, 6] as const;

export type FillBound = { rows: number; narrow: number };

// - `whole` (the guide, licences and family pages): see fillCols below.
export function fillAttrs(i: number, n: number, bound?: FillBound, whole = false): { "data-h"?: string; "data-w"?: string; "data-p"?: string } {
  const h: number[] = [];
  const w: number[] = [];
  const pr: number[] = [];
  for (const c of FILL_COLS) {
    if (bound) {
      const cap = c <= 2 ? bound.narrow : bound.rows * c;
      const show = n <= c ? n : Math.floor(Math.min(n, cap) / c) * c;
      if (i >= show) h.push(c);
    } else if (whole) {
      // whole lists use fillCols on the list (same-width cards); at two columns,
      // where a column can't be dropped, an odd last card takes the full row
      if (c === 2 && n > 2 && n % 2 === 1 && i === n - 1) w.push(c);
      if (c === 3 && n > 4 && pick(n, 3) === null && i >= n - 4) pr.push(c);
    } else if (c > 2 && n > c && n % c === 1 && i === 0) w.push(c);
  }
  return { "data-h": h.length ? h.join(" ") : undefined, "data-w": w.length ? w.join(" ") : undefined, "data-p": pr.length ? pr.join(" ") : undefined };
}

// one fewer column first, then one more (cards stay wide enough), then two fewer;
// null when none avoids a lone card (only at three: the last four then pair up 2 + 2)
function pick(n: number, c: number): number | null {
  return [c, c - 1, c + 1, c - 2].find((k) => k >= 2 && k <= 6 && (n <= k || n % k !== 1)) ?? null;
}

/** For a `whole` list: the column count to use at each width's count c (3-6) so
 * no card sits alone on the last row. Drops a column (5 at four -> 3 + 2), or adds one where that can't help (13 at four -> 5 + 5 + 3) and
 * keeps every card in the group the same width; only emitted where it differs. */
export function fillCols(n: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of [3, 4, 5, 6]) {
    const e = pick(n, c);
    if (e === null) out[`data-e${c}`] = "t";
    else if (e !== c) out[`data-e${c}`] = String(e);
  }
  return out;
}
