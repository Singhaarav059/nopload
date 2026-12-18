// Excel files in and out for the Spreadsheet Editor (lib/kit/lib/sheet.ts), with
// exceljs: values, formulas (with their last results, so other apps show numbers before
// recalculating), number formats, fonts, fills, alignment, borders, widths, heights and
// a frozen top row. CSV and TSV come in as one sheet.

import { addr, display, Engine, isErr, literal, parseAddr, toSerial, type Book, type Cell, type Fmt, type Sheet, type Style, type Val } from "./sheet";
import { parseCsv } from "./csv";
import { km } from "../msg";

const argb = (hex?: string) => (hex ? `FF${hex.replace("#", "").toUpperCase()}` : undefined);
const hexOf = (c?: { argb?: string; theme?: number }) => (c?.argb && /^[0-9A-F]{8}$/i.test(c.argb) ? `#${c.argb.slice(2).toLowerCase()}` : undefined);
const PX_PER_CHAR = 7;

// Excel number formats ↔ the editor's.
export function fmtOf(numFmt?: string): { fmt?: Fmt; dp?: number; cur?: string } {
  if (!numFmt || numFmt === "General") return {};
  const dp = (/\.(0+)/.exec(numFmt)?.[1].length) ?? 0;
  if (numFmt === "@") return { fmt: "text" };
  if (/%/.test(numFmt)) return { fmt: "percent", dp };
  const cur = /[$€£₹¥]/.exec(numFmt)?.[0];
  if (cur) return { fmt: "currency", dp, cur };
  if (/h+:mm|mm:ss/i.test(numFmt) && !/[dy]/i.test(numFmt)) return { fmt: "time" };
  if (/[dy]/i.test(numFmt) && /m/i.test(numFmt)) return { fmt: "date" };
  if (/#,##0/.test(numFmt)) return { fmt: "thousands", dp };
  if (/^0(\.0+)?$/.test(numFmt)) return { fmt: dp ? "number" : "int", dp };
  return {};
}
export function numFmtOf(s: Style | undefined, implicit?: Fmt): string | undefined {
  const f = s?.fmt && s.fmt !== "general" ? s.fmt : implicit;
  const d = (n: number) => (n ? `.${"0".repeat(n)}` : "");
  switch (f) {
    case "number": return `0${d(s?.dp ?? 2)}`;
    case "thousands": return `#,##0${d(s?.dp ?? 0)}`;
    case "int": return "#,##0";
    case "currency": return `"${s?.cur ?? "$"}"#,##0${d(s?.dp ?? 2)}`;
    case "percent": return `0${d(s?.dp ?? 0)}%`;
    case "date": return "yyyy-mm-dd";
    case "time": return "hh:mm";
    case "text": return "@";
  }
  return s?.dp !== undefined ? `0${d(s.dp)}` : undefined;
}

export async function readBook(file: File): Promise<Book> {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (ext === "csv" || ext === "tsv" || ext === "txt" || file.type === "text/csv") {
    const text = await file.text();
    const rows = parseCsv(text, ext === "tsv" || (!text.includes(",") && text.includes("\t")) ? "\t" : undefined);
    const cells: Record<string, Cell> = {};
    rows.forEach((r, ri) => r.forEach((v, ci) => { if (v !== "") cells[addr(ci, ri)] = { v: /^=/.test(v) ? `'${v}` : v }; }));
    return { sheets: [{ name: file.name.replace(/\.[^.]+$/, "").slice(0, 31) || "Sheet1", cells, widths: {}, heights: {} }] };
  }
  if (ext !== "xlsx" && ext !== "xlsm") throw new Error(km("Open an Excel workbook (.xlsx) or a CSV file. For .xls or .ods, save it as .xlsx first."));
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const sheets: Sheet[] = [];
  wb.eachSheet((ws) => {
    if (ws.state === "veryHidden") return;
    const cells: Record<string, Cell> = {}, widths: Record<number, number> = {}, heights: Record<number, number> = {};
    ws.eachRow({ includeEmpty: false }, (row, r) => {
      if (row.height) heights[r - 1] = Math.round(row.height * 1.333);
      row.eachCell({ includeEmpty: false }, (cell, c) => {
        const s: Style = {};
        const f = cell.font;
        if (f?.bold) s.b = 1;
        if (f?.italic) s.i = 1;
        if (f?.underline) s.u = 1;
        if (f?.strike) s.s = 1;
        if (f?.size && f.size !== 11) s.size = f.size;
        if (f?.name && f.name !== "Calibri") s.font = f.name;
        const fc = hexOf(f?.color as { argb?: string });
        if (fc && fc !== "#000000") s.color = fc;
        const fill = cell.fill as { type?: string; pattern?: string; fgColor?: { argb?: string } } | undefined;
        const bg = fill?.type === "pattern" && fill.pattern === "solid" ? hexOf(fill.fgColor) : undefined;
        if (bg && bg !== "#ffffff") s.fill = bg;
        const h = cell.alignment?.horizontal;
        if (h === "center" || h === "centerContinuous") s.align = "center"; else if (h === "right") s.align = "right"; else if (h === "left") s.align = "left";
        if (cell.alignment?.wrapText) s.wrap = 1;
        const bd = cell.border;
        if (bd && (bd.top?.style || bd.bottom?.style || bd.left?.style || bd.right?.style)) s.border = 1;
        Object.assign(s, Object.fromEntries(Object.entries(fmtOf(cell.numFmt)).filter(([, v]) => v !== undefined)));
        let v = "";
        // A merged range keeps its value in the top-left cell only.
        if (cell.isMerged && cell.master.address !== cell.address) { if (Object.keys(s).length) cells[addr(c - 1, r - 1)] = { v, s }; return; }
        const val = cell.value as unknown;
        const formula = (val as { formula?: string; sharedFormula?: string } | null)?.formula ?? (cell.formula || undefined);
        // Newer functions are stored with a prefix (_xlfn.XLOOKUP, _xlfn._xlws.FILTER): read as Excel shows them.
        if (formula) v = `=${formula.replace(/_xlfn\.(_xlws\.)?/gi, "")}`;
        else if (val instanceof Date) { v = String(toSerial(val.getUTCFullYear(), val.getUTCMonth() + 1, val.getUTCDate()) + (val.getUTCHours() * 3600000 + val.getUTCMinutes() * 60000 + val.getUTCSeconds() * 1000 + val.getUTCMilliseconds()) / 86400000); if (!s.fmt) s.fmt = "date"; }
        else if (typeof val === "number") v = String(val);
        else if (typeof val === "boolean") v = val ? "TRUE" : "FALSE";
        else if (typeof val === "string") v = asText(val);
        else if (val && typeof val === "object") {
          const o = val as { richText?: { text: string }[]; text?: string; result?: unknown; error?: string };
          if (o.richText) v = asText(o.richText.map((x) => x.text).join(""));
          else if (typeof o.text === "string") v = asText(o.text);
          else if (o.error) v = o.error;
          else if (o.result !== undefined) v = String(o.result);
        }
        if (v === "" && !Object.keys(s).length) return;
        cells[addr(c - 1, r - 1)] = Object.keys(s).length ? { v, s } : { v };
      });
    });
    ws.columns?.forEach((col, i) => { if (col.width && Math.abs(col.width - 9.14) > 0.3) widths[i] = Math.round(col.width * PX_PER_CHAR + 5); if (col.hidden) widths[i] = 0; });
    const view = ws.views?.[0] as { state?: string; ySplit?: number } | undefined;
    const merges = ((ws.model as { merges?: string[] }).merges ?? []).filter((m) => /^[A-Z]+\d+:[A-Z]+\d+$/.test(m));
    sheets.push({ name: ws.name, cells, widths, heights, ...(view?.state === "frozen" && view.ySplit === 1 ? { freeze: 1 as const } : {}), ...(merges.length ? { merges } : {}) });
  });
  if (!sheets.length) throw new Error(km("This workbook has no sheets to show."));
  return { sheets };
}

// As .xlsx. With `shown`, every cell is written as the text it shows (for the PDF,
// which is drawn from the workbook's text). `images` are pictures placed over a sheet (its
// charts, drawn as PNG): at a column and row (fractions go part-way into the cell), in px.
export type SheetImage = { si: number; png: string; col: number; row: number; w: number; h: number };
export async function writeBook(book: Book, opts: { shown?: boolean; images?: SheetImage[] } = {}): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "AllKit";
  const e = new Engine(book);
  book.sheets.forEach((sh, si) => {
    const ws = wb.addWorksheet(sh.name.slice(0, 31), sh.freeze ? { views: [{ state: "frozen", ySplit: 1 }] } : {});
    for (const [c, w] of Object.entries(sh.widths)) { const col = ws.getColumn(+c + 1); if (w === 0) col.hidden = true; else col.width = Math.max(1, (w - 5) / PX_PER_CHAR); }
    for (const [r, h] of Object.entries(sh.heights)) ws.getRow(+r + 1).height = h / 1.333;
    for (const m of sh.merges ?? []) { try { ws.mergeCells(m); } catch { /* overlapping range: skip */ } }
    for (const [a, cell] of Object.entries(sh.cells)) {
      const p = parseAddr(a)!, x = ws.getCell(a), s = cell.s;
      if (cell.v === "" && !s) continue;
      const lit = cell.v.startsWith("=") && cell.v.length > 1 ? null : literal(cell.v);
      const v: Val = e.value(si, p.c, p.r);
      if (opts.shown) {
        const t = display(v, s, lit?.fmt, lit?.cur);
        x.value = t;
        if (typeof v === "number" && !s?.align) x.alignment = { horizontal: "right" };
      } else if (lit) {
        if (s?.fmt === "text") x.value = cell.v;
        else x.value = lit.val === null ? null : typeof lit.val === "object" ? lit.val.code : lit.val;
      } else {
        const result = v === null ? undefined : isErr(v) ? { error: v.code } : v;
        x.value = { formula: xlfn(cell.v.slice(1)), result } as unknown as import("exceljs").CellValue;
      }
      if (!opts.shown) { const nf = numFmtOf(s, lit?.fmt); if (nf) x.numFmt = nf; }
      if (!s) continue;
      if (s.b || s.i || s.u || s.s || s.color || s.size || s.font) x.font = { name: s.font ?? "Calibri", size: s.size ?? 11, bold: !!s.b, italic: !!s.i, underline: !!s.u, strike: !!s.s, ...(s.color ? { color: { argb: argb(s.color) } } : {}) };
      if (s.fill) x.fill = { type: "pattern", pattern: "solid", fgColor: { argb: argb(s.fill) } };
      if (s.align || s.wrap) x.alignment = { ...(s.align ? { horizontal: s.align } : {}), ...(s.wrap ? { wrapText: true, vertical: "top" } : {}) };
      if (s.border) { const t = { style: "thin" as const, color: { argb: "FF7F7F7F" } }; x.border = { top: t, left: t, bottom: t, right: t }; }
    }
    for (const img of opts.images ?? []) {
      if (img.si !== si) continue;
      const id = wb.addImage({ base64: img.png, extension: "png" });
      ws.addImage(id, { tl: { col: img.col, row: img.row } as import("exceljs").Anchor, ext: { width: img.w, height: img.h } });
    }
  });
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

// Text from a workbook stays text: one that reads as a number, or starts with "=" (which here
// would make it a live formula) or "'", keeps a leading ' as typed text does.
const asText = (t: string) => (/^[='+@-]/.test(t) || typeof literal(t).val !== "string" ? `'${t}` : t);

// Functions newer than the 2007 file format are written with Excel's prefix, as Excel does:
// without it Excel shows #NAME? (words in quotes are left alone).
const FUTURE = /(^|[^A-Za-z0-9_.])(MAXIFS|MINIFS|IFNA|IFS|SWITCH|XOR|CONCAT|TEXTJOIN|DAYS|XLOOKUP)\(/gi;
export const xlfn = (f: string) => f.split(/("(?:[^"]|"")*")/).map((part, i) => (i % 2 ? part : part.replace(FUTURE, (_, pre, fn) => `${pre}_xlfn.${fn.toUpperCase()}(`))).join("");

// Spreadsheet apps run a CSV cell that starts with = + - @ (or a tab or return) as a formula:
// =HYPERLINK(…) or +cmd|… from an opened file would run in whoever opens the saved CSV. Such
// text goes out with a leading ', as Excel itself writes it; numbers (-5, +3%) stay numbers.
export const csvSafe = (rows: string[][]) => rows.map((r) => r.map((s) => (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s.replace(/[\s,%$€£¥₹]/g, ""))) ? `'${s}` : s)));

// The used part of one sheet as rows of shown text (CSV, HTML).
export function shownRows(book: Book, si: number): string[][] {
  const sh = book.sheets[si], e = new Engine(book);
  let mc = -1, mr = -1;
  for (const a of Object.keys(sh.cells)) { if (sh.cells[a].v === "") continue; const p = parseAddr(a)!; mc = Math.max(mc, p.c); mr = Math.max(mr, p.r); }
  const out: string[][] = [];
  for (let r = 0; r <= mr; r++) {
    const row: string[] = [];
    for (let c = 0; c <= mc; c++) { const cell = sh.cells[addr(c, r)]; const lit = cell && !cell.v.startsWith("=") ? literal(cell.v) : null; row.push(cell ? display(e.value(si, c, r), cell.s, lit?.fmt, lit?.cur) : ""); }
    out.push(row);
  }
  return out;
}
