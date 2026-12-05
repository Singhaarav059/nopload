// Which pages share a printed sheet, front and back (the preview beside the
// organize board). Uses the same booklet order as impose.ts's booklet().
import { bookletOrder } from "./impose";

export type SheetMode = "booklet" | "2up" | "4up";
// `cells`: board page numbers (1-based) per slot, row by row; null is blank.
export type SheetSide = { sheet: number; side: "front" | "back"; cols: number; rows: number; cells: (number | null)[] };

// `n` pages on the board. Booklet: 4 pages a sheet in saddle-stitch order (the
// last sheet padded with blanks); `binding` "right" reads right to left.
// 2up and 4up: pages in reading order, one side per sheet.
export function sheetPlan(n: number, mode: SheetMode, binding: "left" | "right" = "left"): SheetSide[] {
  if (n < 1) return [];
  const at = (p: number) => (p >= 1 && p <= n ? p : null);
  if (mode === "booklet") {
    const total = Math.ceil(n / 4) * 4;
    return bookletOrder(total).map(([a, b], k) => {
      const [l, r] = binding === "right" ? [b, a] : [a, b];
      return { sheet: Math.floor(k / 2) + 1, side: k % 2 ? "back" : "front", cols: 2, rows: 1, cells: [at(l), at(r)] };
    });
  }
  const per = mode === "2up" ? 2 : 4;
  const cols = 2, rows = per / 2;
  const out: SheetSide[] = [];
  for (let i = 0; i < n; i += per) {
    out.push({ sheet: i / per + 1, side: "front", cols, rows, cells: Array.from({ length: per }, (_, k) => at(i + k + 1)) });
  }
  return out;
}
