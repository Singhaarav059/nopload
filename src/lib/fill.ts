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

export function fillAttrs(i: number, n: number, bound?: FillBound): { "data-h"?: string; "data-w"?: string } {
  const h: number[] = [];
  const w: number[] = [];
  for (const c of FILL_COLS) {
    if (bound) {
      const cap = c <= 2 ? bound.narrow : bound.rows * c;
      const show = n <= c ? n : Math.floor(Math.min(n, cap) / c) * c;
      if (i >= show) h.push(c);
    } else if (c > 2 && n > c && n % c === 1 && i === 0) w.push(c);
  }
  return { "data-h": h.length ? h.join(" ") : undefined, "data-w": w.length ? w.join(" ") : undefined };
}
