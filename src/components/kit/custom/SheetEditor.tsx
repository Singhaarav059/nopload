"use client";

// The Spreadsheet Editor: a workbook like Excel, on this device. Cells take numbers,
// text, dates and formulas (lib/kit/lib/sheet.ts: 100+ functions, references to other
// sheets); formatting, fill, sort, insert and delete keep formulas pointing at the right
// cells. Opens and saves Excel (.xlsx) and CSV, saves PDF; charts sit on the sheet and go
// into the saved file as pictures. The workbook is kept in this browser.

import { FormulaTrace } from "./FormulaTrace";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDownAZ, ArrowLeft, ArrowRight, ArrowUpZA, Baseline, BetweenHorizontalStart, BetweenVerticalStart, Bold, ChartColumn, Check, ClipboardPaste, Columns3, Copy, CopyPlus,
  DollarSign, Download, Eraser, FilePlus2, FileUp, FoldHorizontal, FoldVertical, Grid2x2, Italic, Minus, PaintBucket, Pencil, Percent, Plus, Redo2, Rows3, Scissors, Search, Snowflake, Strikethrough,
  TableCellsMerge, Trash2, Underline, Undo2, WrapText, X,
} from "lucide-react";
import type { KitTool, Out } from "@/lib/kit/types";
import { clearHandoff, peekHandoff } from "../handoff";
import { N_, useKitT } from "../words";
import { fontBase, fontFaces } from "@/lib/office/faces";
import { FONTS } from "@/lib/kit/lib/docs";
import { useEdFit } from "./ed/fit";
import { EdBar } from "./ed/Bar";
import { Menu, Pop, Saved, type MenuItem } from "./ed/Pop";
import { Swatch } from "./ed/Swatch";
import { useEdTips } from "./ed/tips";
import {
  addr, adjust, colName, display, Engine, FUNCTIONS, isErr, literal, parseAddr, renameIn, shift, used,
  type Book, type Cell, type Fmt, type Sheet, type SheetChart, type Style, type Val,
} from "@/lib/kit/lib/sheet";

const KEY = "allkit:sheet";
const W = 96, H = 24, RH = 44, CH = 24; // default column width, row height; row-header width, column-header height
// The drawn window moves in steps (rows and columns past the edges are drawn ahead), so
// scrolling between steps is the browser's alone: no re-render.
const QY = 240, QX = 384;
const FMTS: [Fmt, string][] = [["general", N_("General")], ["number", N_("Number")], ["thousands", N_("1,000 separator")], ["currency", N_("Currency")], ["percent", N_("Percent")], ["date", N_("Date")], ["time", N_("Time")], ["text", N_("Text")]];
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36];
const CHARTS: [string, string][] = [["bar", N_("Bars")], ["line", N_("Lines")], ["area", N_("Area")], ["scatter", N_("Scatter")], ["pie", N_("Pie")], ["donut", N_("Donut")]];
// Chart colours: the site's navy and tangerine first.
const PAL = ["#1F2B4D", "#F7941D", "#6B7FB3", "#C76A00", "#A9B4D0", "#F9C784", "#3D4763", "#8B5E34"];
// The chosen range, from where it was started (c, r) to where it was taken (c2, r2). `at`: the
// active cell when Enter or Tab has walked it through the range. `more`: ranges chosen before
// this one with Ctrl (⌘) held. A fresh selection has neither.
type Sel = { c: number; r: number; c2: number; r2: number; at?: { c: number; r: number }; more?: Box[] };
type Edit = { c: number; r: number; text: string; typed: boolean };
type Box = { c1: number; r1: number; c2: number; r2: number };
type Drag = { kind: "sel" | "fill" | "col" | "row" | "point"; start: number; size: number; i: number; moved?: boolean; ref?: { from: number; c: number; r: number } };
const box = (s: Sel): Box => ({ c1: Math.min(s.c, s.c2), r1: Math.min(s.r, s.r2), c2: Math.max(s.c, s.c2), r2: Math.max(s.r, s.r2) });
const inBox = (bx: Box, c: number, r: number) => c >= bx.c1 && c <= bx.c2 && r >= bx.r1 && r <= bx.r2;
// Ctrl adds a range; on a Mac that's ⌘ (Ctrl+click is the right button there).
const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const adding = (e: { metaKey: boolean; ctrlKey: boolean }) => (MAC ? e.metaKey : e.ctrlKey);
const blank = (name: string): Sheet => ({ name, cells: {}, widths: {}, heights: {} });
// Totals in the status bar: grouped, at most two decimals (as Excel shows them).
const aggNum = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: Math.abs(n) < 1 ? 4 : 2 });
const rangeOf = (bx: Box) => `${addr(bx.c1, bx.r1)}:${addr(bx.c2, bx.r2)}`;
const boxOf = (range: string): Box | null => { const [a, z] = range.split(":").map((x) => parseAddr(x.replace(/\$/g, ""))); return a && z ? { c1: Math.min(a.c, z.c), r1: Math.min(a.r, z.r), c2: Math.max(a.c, z.c), r2: Math.max(a.r, z.r) } : a ? { c1: a.c, r1: a.r, c2: a.c, r2: a.r } : null; };

const TEMPLATES: [string, string, () => Book][] = [
  ["blank", N_("Blank"), () => ({ sheets: [blank("Sheet1")] })],
  ["budget", N_("Monthly budget"), () => {
    const cells: Record<string, Cell> = {};
    const put = (a: string, v: string, s?: Style) => { cells[a] = s ? { v, s } : { v }; };
    const head: Style = { b: 1, fill: "#e4e8f2" };
    put("A1", "Monthly budget", { b: 1, size: 16 });
    put("A3", "Income", head); put("B3", "Amount", { ...head, align: "right" });
    [["Salary", "3200"], ["Other", "250"]].forEach(([k, v], i) => { put(`A${4 + i}`, k); put(`B${4 + i}`, v, { fmt: "currency" }); });
    put("A6", "Total income", { b: 1 }); put("B6", "=SUM(B4:B5)", { b: 1, fmt: "currency" });
    put("A8", "Spending", head); put("B8", "Amount", { ...head, align: "right" }); put("C8", "Share", { ...head, align: "right" });
    [["Rent", "1100"], ["Food", "450"], ["Transport", "120"], ["Bills", "180"], ["Fun", "200"], ["Savings", "600"]].forEach(([k, v], i) => { put(`A${9 + i}`, k); put(`B${9 + i}`, v, { fmt: "currency" }); put(`C${9 + i}`, `=B${9 + i}/$B$15`, { fmt: "percent" }); });
    put("A15", "Total spending", { b: 1 }); put("B15", "=SUM(B9:B14)", { b: 1, fmt: "currency" });
    put("A17", "Left over", { b: 1 }); put("B17", "=B6-B15", { b: 1, fmt: "currency", fill: "#fde7cc" });
    return { sheets: [{ name: "Budget", cells, widths: { 0: 140, 1: 110 }, heights: {} }] };
  }],
  ["invoice", N_("Invoice"), () => {
    const cells: Record<string, Cell> = {};
    const put = (a: string, v: string, s?: Style) => { cells[a] = s ? { v, s } : { v }; };
    put("A1", "INVOICE", { b: 1, size: 20 }); put("D1", "No. 001", { align: "right" });
    put("A2", "Your business · address · email"); put("D2", "=TODAY()", { fmt: "date", align: "right" });
    put("A4", "Bill to", { b: 1 }); put("A5", "Client name");
    const head: Style = { b: 1, fill: "#f4f4f2", border: 1 };
    ["Description", "Qty", "Price", "Amount"].forEach((h, i) => put(`${"ABCD"[i]}7`, h, i ? { ...head, align: "right" } : head));
    [["Design work", "10", "45"], ["Hosting (1 year)", "1", "120"], ["", "", ""]].forEach(([d, q, p], i) => {
      const r = 8 + i;
      put(`A${r}`, d, { border: 1 }); put(`B${r}`, q, { border: 1 }); put(`C${r}`, p, { border: 1, fmt: "currency" }); put(`D${r}`, `=IF(B${r}="","",B${r}*C${r})`, { border: 1, fmt: "currency" });
    });
    put("C12", "Subtotal", { align: "right" }); put("D12", "=SUM(D8:D10)", { fmt: "currency" });
    put("C13", "Tax rate", { align: "right" }); put("D13", "10%");
    put("C14", "Tax", { align: "right" }); put("D14", "=ROUND(D12*D13,2)", { fmt: "currency" });
    put("C15", "Total", { b: 1, align: "right" }); put("D15", "=D12+D14", { b: 1, fmt: "currency", fill: "#e4e8f2" });
    return { sheets: [{ name: "Invoice", cells, widths: { 0: 220, 3: 110 }, heights: {} }] };
  }],
];

function load(): { book: Book; name: string } | null {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"); return v?.book?.sheets?.length ? v : null; } catch { return null; }
}

// Snapshots of the workbook; cells are copied on write, so a snapshot is cheap.
class History {
  stack: Book[] = []; i = -1;
  reset(b: Book) { this.stack = [b]; this.i = 0; }
  push(b: Book) { this.stack.length = this.i + 1; this.stack.push(b); if (this.stack.length > 100) this.stack.shift(); this.i = this.stack.length - 1; }
  step(by: -1 | 1): Book | null { const j = this.i + by; if (j < 0 || j >= this.stack.length) return null; this.i = j; return this.stack[j]; }
}

// Prefix sums of sizes, for finding a row or column under a point and where one starts.
function offsets(n: number, size: (i: number) => number) { const o = new Float64Array(n + 1); for (let i = 0; i < n; i++) o[i + 1] = o[i] + size(i); return o; }
function indexAt(o: Float64Array, x: number) { let lo = 0, hi = o.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (o[m] <= x) lo = m; else hi = m - 1; } return lo; }
// Where a px offset falls as a column (or row) and how far into it: for placing a picture in a saved file.
function cellPos(sizes: Record<number, number>, def: number, px: number) { let i = 0, at = 0; while (i < 16384) { const s = sizes[i] ?? def; if (at + s > px) return i + (px - at) / Math.max(1, s); at += s; i++; } return i; }

// The theme, for cell colours a stylesheet can't pick (black text on the dark sheet).
const themeSub = (cb: () => void) => {
  const mq = matchMedia("(prefers-color-scheme: dark)"), mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  mq.addEventListener("change", cb);
  return () => { mo.disconnect(); mq.removeEventListener("change", cb); };
};
const themeDark = () => { const th = document.documentElement.dataset.theme; return th === "dark" || (th !== "light" && matchMedia("(prefers-color-scheme: dark)").matches); };
const lum = (hex?: string) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? ""); if (!m) return 1; const n = parseInt(m[1], 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };

// Text widths in a cell's font, for growing the edit box and fitting a column.
let ctx2d: CanvasRenderingContext2D | null = null;
const fontOf = (s?: Style) => `${s?.i ? "italic " : ""}${s?.b ? "700 " : ""}${s?.size ?? 11}pt ${s?.font ? `"${s.font}", ` : ""}Calibri, Carlito, Arial, sans-serif`;
const textW = (t: string, s?: Style) => { ctx2d ??= document.createElement("canvas").getContext("2d"); if (!ctx2d) return t.length * 7; ctx2d.font = fontOf(s); return Math.max(...t.split("\n").map((l) => ctx2d!.measureText(l).width)); };

// Clipboard as HTML, so formatting survives a trip to Excel or Google Sheets and back.
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cssOf = (s?: Style) => [s?.b && "font-weight:700", s?.i && "font-style:italic", (s?.u || s?.s) && `text-decoration:${[s?.u && "underline", s?.s && "line-through"].filter(Boolean).join(" ")}`, s?.color && `color:${s.color}`, s?.fill && `background:${s.fill}`, s?.align && `text-align:${s.align}`, s?.size && `font-size:${s.size}pt`, s?.font && `font-family:${s.font}`].filter(Boolean).join(";");
const hexOf = (c?: string) => {
  if (!c) return undefined;
  c = c.trim().toLowerCase();
  const h = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(c);
  if (h) return h[1].length === 3 ? `#${[...h[1]].map((x) => x + x).join("")}` : c;
  const m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?/.exec(c);
  if (!m || (m[4] !== undefined && parseFloat(m[4]) === 0)) return undefined;
  return `#${[m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, "0")).join("")}`;
};
type Clip = { v: string; s?: Style };
function fromHtml(html: string): Clip[][] | null {
  const doc = new DOMParser().parseFromString(html, "text/html"), table = doc.querySelector("table");
  if (!table) return null;
  // Excel puts formatting in class rules (.xl65 { font-weight:700 }); Google Sheets inline.
  const rules: Record<string, string> = {};
  doc.querySelectorAll("style").forEach((st) => { for (const m of (st.textContent ?? "").matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)) rules[m[1]] = `${rules[m[1]] ?? ""};${m[2]}`; });
  const out: Clip[][] = [], taken = new Set<string>();
  [...table.rows].forEach((tr, ri) => {
    let ci = 0;
    for (const td of [...tr.cells]) {
      while (taken.has(`${ri},${ci}`)) ci++;
      const decl = `${[...td.classList].map((k) => rules[k] ?? "").join(";")};${td.getAttribute("style") ?? ""}`;
      const prop = (n: string) => { let v: string | undefined; for (const m of decl.matchAll(new RegExp(`(?:^|;)\\s*${n}\\s*:\\s*([^;]+)`, "gi"))) v = m[1].trim(); return v; };
      const s: Style = {};
      const fw = prop("font-weight"); if (fw && (/bold/i.test(fw) || +fw >= 600)) s.b = 1;
      if (/italic/i.test(prop("font-style") ?? "")) s.i = 1;
      const deco = prop("text-decoration") ?? prop("text-decoration-line") ?? ""; if (/underline/i.test(deco)) s.u = 1; if (/line-through/i.test(deco)) s.s = 1;
      if (td.querySelector("b,strong")) s.b = 1;
      const fg = hexOf(prop("color")); if (fg && fg !== "#000000") s.color = fg;
      const bg = hexOf(prop("background-color") ?? prop("background")); if (bg && bg !== "#ffffff") s.fill = bg;
      const al = prop("text-align"); if (al === "left" || al === "center" || al === "right") s.align = al;
      const fs = /^([\d.]+)(pt|px)$/.exec(prop("font-size") ?? ""); if (fs) { const pt = Math.round(fs[2] === "px" ? +fs[1] * 0.75 : +fs[1]); if (pt && pt !== 11) s.size = pt; }
      const clone = td.cloneNode(true) as HTMLElement;
      clone.querySelectorAll("br").forEach((b) => b.replaceWith("\u2028"));
      let v = (clone.textContent ?? "").replace(/\s+/g, " ").trim().replace(/\s*\u2028\s*/g, "\n");
      // Google Sheets carries the number behind the text it shows.
      const gs = td.getAttribute("data-sheets-value");
      if (gs) { try { const o = JSON.parse(gs) as Record<string, unknown>; if (typeof o["3"] === "number") v = String(o["3"]); else if (typeof o["4"] === "number") v = o["4"] ? "TRUE" : "FALSE"; } catch { /* the shown text, then */ } }
      const cs = Math.max(1, +(td.getAttribute("colspan") ?? 1)), rs = Math.max(1, +(td.getAttribute("rowspan") ?? 1));
      for (let y = 0; y < rs; y++) for (let x = 0; x < cs; x++) if (y || x) taken.add(`${ri + y},${ci + x}`);
      (out[ri] ??= [])[ci] = Object.keys(s).length ? { v, s } : { v };
      ci += cs;
    }
  });
  return out.length ? out.map((r) => Array.from(r, (c) => c ?? { v: "" })) : null;
}

// A chart as a PNG data URL, for the saved file.
async function pngOf(svg: string, w: number, h: number) {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = w * 2; c.height = h * 2;
  const g = c.getContext("2d")!;
  g.scale(2, 2); g.drawImage(img, 0, 0, w, h);
  return c.toDataURL("image/png");
}

function Tb({ on, label, hint, run, children, disabled }: { on: boolean; label: string; hint?: string; run: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button type="button" aria-pressed={on} aria-label={label} title={hint ? `${label} (${hint})` : label} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={run}
      className="icon-btn h-8 w-8 shrink-0">{children}</button>
  );
}

export default function SheetEditor({ tool }: { tool: KitTool }) {
  const t = useKitT();
  const [book, setBookRaw] = useState<Book>(() => ({ sheets: [blank("Sheet1")] }));
  const [si, setSi] = useState(0);
  const [name, setName] = useState(() => t("Workbook"));
  const [sel, setSel] = useState<Sel>({ c: 0, r: 0, c2: 0, r2: 0 });
  const [edit, setEdit] = useState<Edit | null>(null);
  const [view, setView] = useState({ top: 0, left: 0, w: 800, h: 480, scrolled: false });
  const [panel, setPanel] = useState<"" | "find" | "new" | "chart">("");
  const [find, setFind] = useState({ q: "", r: "", n: -1, mode: "contents" as "contents" | "formulas" | "shown", matchCase: false, whole: false, replaced: false });
  const [chartKind, setChartKind] = useState("bar");
  const [rename, setRename] = useState<number | null>(null);
  const [save, setSave] = useState("xlsx");
  const [kept, setKept] = useState<"" | "yes" | "full">("");
  const [out, setOut] = useState<Out | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const [hist] = useState(() => new History());
  const root = useRef<HTMLDivElement>(null), phone = useEdFit(root);
  useEdTips(root);
  const dark = useSyncExternalStore(themeSub, themeDark, () => false);
  const grid = useRef<HTMLDivElement>(null), input = useRef<HTMLTextAreaElement>(null), bar = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const drag = useRef<Drag | null>(null);
  const [dragOn, setDragOn] = useState(false);
  const clip = useRef<{ text: string; si: number; c: number; r: number; cells: (Cell | undefined)[][]; cut: boolean } | null>(null);
  const [ants, setAnts] = useState<{ si: number; b: Box } | null>(null);
  const [flash, setFlash] = useState<{ b: Box; k: number } | null>(null);
  const [guide, setGuide] = useState<{ kind: "col" | "row"; at: number; label: string; y: number; x: number } | null>(null);
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; kind: "cell" | "col" | "row" | "tab"; i: number } | null>(null);
  const [nameBox, setNameBox] = useState<string | null>(null);
  const [fillTo, setFillTo] = useState<Sel | null>(null);
  const fillRef = useRef<typeof fillTo>(null);
  const opening = useRef(0);
  // The sheet whose cell is being typed in (a formula can point at cells on other sheets).
  const [editSi, setEditSi] = useState(0);
  // Where a run of Tabs started: Enter goes back to that column on the next row, as in Excel.
  const tabFrom = useRef<number | null>(null);
  // Charts: the drawing code (loaded when first needed) and the chosen chart.
  const [chartLib, setChartLib] = useState<typeof import("@/lib/kit/lib/chart") | null>(null);
  const [chartOn, setChartOn] = useState<string | null>(null);
  const chartDrag = useRef<{ id: string; mode: "move" | "size"; x0: number; y0: number; ch: SheetChart; moved: boolean } | null>(null);
  // Sheet tabs being dragged into a new order.
  const tabDrag = useRef<{ i: number; x0: number; mids: number[]; widths: number[]; moved: boolean } | null>(null);
  const [tabMove, setTabMove] = useState<{ i: number; dx: number; to: number; w: number } | null>(null);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);

  const sheet = book.sheets[si] ?? book.sheets[0];
  const engine = useMemo(() => new Engine(book), [book]);
  const u = useMemo(() => used(sheet), [sheet]);
  const nRows = Math.max(100, u.r + 30, Math.ceil((view.top + view.h + 1200) / H)), nCols = Math.max(26, u.c + 6);
  const colW = (c: number) => sheet.widths[c] ?? W, rowH = (r: number) => sheet.heights[r] ?? H;
  const xs = useMemo(() => offsets(nCols, (c) => sheet.widths[c] ?? W), [nCols, sheet.widths]);
  const ys = useMemo(() => offsets(nRows, (r) => sheet.heights[r] ?? H), [nRows, sheet.heights]);
  const b = box(sel);
  const one = b.c1 === b.c2 && b.r1 === b.r2;
  const act = sel.at ?? { c: sel.c, r: sel.r };
  const more = sel.more ?? [], all = [...more, b], many = more.length > 0;

  // ---------- changing the workbook ----------
  const persist = (bk: Book, nm: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify({ book: bk, name: nm })); setKept("yes"); } catch { setKept("full"); } }, 500);
  };
  // Every change is one undo step and goes into this browser; what was copied stops marching.
  const commit = (next: Book, keepAnts = false) => { setBookRaw(next); hist.push(next); persist(next, name); setOut(null); if (!keepAnts) setAnts(null); };
  const withSheet = (f: (cells: Record<string, Cell>, sh: Sheet) => Partial<Sheet> | void, keepAnts = false): Book => {
    const sh = book.sheets[si], cells = { ...sh.cells };
    const extra = f(cells, sh) ?? {};
    const next = { sheets: book.sheets.map((s, i) => (i === si ? { ...sh, cells, ...extra } : s)) };
    commit(next, keepAnts);
    return next;
  };
  const patchSheet = (p: (sh: Sheet) => Partial<Sheet>, record = true) => {
    const next = { sheets: book.sheets.map((s, i) => (i === si ? { ...s, ...p(s) } : s)) };
    if (record) commit(next, true); else setBookRaw(next);
    return next;
  };
  const start = (bk: Book, nm: string) => { setBookRaw(bk); hist.reset(bk); setSi(0); setName(nm); setSel({ c: 0, r: 0, c2: 0, r2: 0 }); setEdit(null); setOut(null); setErr(""); setAnts(null); setChartOn(null); clip.current = null; persist(bk, nm); grid.current?.scrollTo({ top: 0, left: 0 }); };
  const undo = (by: -1 | 1) => { const bk = hist.step(by); if (bk) { setBookRaw(bk); persist(bk, name); setAnts(null); if (si >= bk.sheets.length) setSi(bk.sheets.length - 1); } };
  const flashBox = (bx: Box) => setFlash((f) => ({ b: bx, k: (f?.k ?? 0) + 1 }));

  useEffect(() => {
    const now = () => { if (timer.current) { clearTimeout(timer.current); try { localStorage.setItem(KEY, JSON.stringify({ book, name })); } catch { /* full or blocked */ } } };
    const hidden = () => { if (document.visibilityState === "hidden") now(); };
    addEventListener("pagehide", now); document.addEventListener("visibilitychange", hidden);
    return () => { removeEventListener("pagehide", now); document.removeEventListener("visibilitychange", hidden); };
  }, [book, name]);

  // The visible window of the grid, in steps (see QY, QX).
  useEffect(() => {
    const g = grid.current;
    if (!g) return;
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const top = Math.floor(g.scrollTop / QY) * QY, left = Math.floor(g.scrollLeft / QX) * QX, w = g.clientWidth, h = g.clientHeight, scrolled = g.scrollTop > 0;
        setView((v) => (v.top === top && v.left === left && v.w === w && v.h === h && v.scrolled === scrolled ? v : { top, left, w, h, scrolled }));
      });
    };
    on();
    g.addEventListener("scroll", on, { passive: true });
    const ro = new ResizeObserver(on); ro.observe(g);
    return () => { g.removeEventListener("scroll", on); ro.disconnect(); cancelAnimationFrame(raf); };
  }, []);

  // The chart drawing code, once a sheet has a chart.
  const hasCharts = book.sheets.some((s) => s.charts?.length);
  useEffect(() => { if (hasCharts && !chartLib) void import("@/lib/kit/lib/chart").then((m) => setChartLib(m)); }, [hasCharts, chartLib]);

  // ---------- cells ----------
  const raw = (c: number, r: number) => sheet.cells[addr(c, r)]?.v ?? "";
  const shown = (c: number, r: number): { text: string; v: Val; s?: Style } => {
    const cell = sheet.cells[addr(c, r)];
    if (!cell) return { text: "", v: null };
    const v = engine.value(si, c, r), lit = cell.v.startsWith("=") ? null : literal(cell.v);
    return { text: display(v, cell.s, lit?.fmt, lit?.cur), v, s: cell.s };
  };
  // A cell's text colour: its own; dark on a light fill; black text drawn as the sheet's ink in the dark theme.
  const ink = (s: Style | undefined, v: Val) => {
    if (isErr(v)) return "var(--sx-err)";
    if (s?.fill) return s.color ?? (lum(s.fill) > 0.45 ? "#1b2030" : "#ffffff");
    if (dark && s?.color && lum(s.color) < 0.3) return undefined;
    return s?.color;
  };
  const setCell = (c: number, r: number, v: string) => withSheet((cells) => { const a = addr(c, r), old = cells[a]; if (!v && !old?.s) delete cells[a]; else cells[a] = { ...old, v }; });
  // Each chosen cell once, whole rows and columns only as far as the data goes (`far`: to their end when they're small).
  const eachSel = (f: (c: number, r: number) => void, far = false) => {
    const seen = many ? new Set<string>() : null;
    for (const x of all) {
      const full = far && x.r2 - x.r1 <= 5000 && x.c2 - x.c1 <= 500;
      const lastR = full ? x.r2 : Math.min(x.r2, Math.max(u.r, x.r1)), lastC = full ? x.c2 : Math.min(x.c2, Math.max(u.c, x.c1));
      for (let r = x.r1; r <= lastR; r++) for (let c = x.c1; c <= lastC; c++) { if (seen) { const a = addr(c, r); if (seen.has(a)) continue; seen.add(a); } f(c, r); }
    }
  };
  const styleSel = (f: (s: Style) => Style) => withSheet((cells) => eachSel((c, r) => {
    const a = addr(c, r), old = cells[a], s = f({ ...old?.s });
    for (const k of Object.keys(s) as (keyof Style)[]) if (s[k] === undefined) delete s[k];
    cells[a] = { v: old?.v ?? "", ...(Object.keys(s).length ? { s } : {}) };
    if (!cells[a].v && !cells[a].s) delete cells[a];
  }, true), true);
  const active = sheet.cells[addr(act.c, act.r)]?.s ?? {};
  const toggle = (k: "b" | "i" | "u" | "s" | "wrap" | "border") => { const on = !active[k]; styleSel((s) => ({ ...s, [k]: on ? 1 : undefined })); };
  const clear = () => withSheet((cells) => eachSel((c, r) => { const a = addr(c, r); if (cells[a]?.s) cells[a] = { v: "", s: cells[a].s }; else delete cells[a]; }));

  // ---------- typing ----------
  // Keys go to one input that's always there, sitting on the chosen cell: typed letters
  // land in it directly (no keystroke lost before it's ready; IME and phone keyboards work).
  const focusKeys = () => input.current?.focus({ preventScroll: true });
  // The caret goes after what was put in before the next key lands (a frame later, keys typed
  // quickly went in before the address: =B22* for =B2*2).
  const caretTo = useRef<{ at: number; focus: boolean; bar?: boolean } | null>(null);
  useLayoutEffect(() => {
    const to = caretTo.current;
    if (!to) return;
    caretTo.current = null;
    const i = to.bar ? bar.current : to.focus ? input.current ?? bar.current : input.current;
    if (to.focus) i?.focus();
    i?.setSelectionRange(to.at, to.at);
  }, [edit]);
  const begin = (text: string, typed: boolean) => { setEditSi(si); setEdit({ c: act.c, r: act.r, text, typed }); focusKeys(); caretTo.current = { at: text.length, focus: false }; };
  // The formula bar shows every line while it's typed in, growing over the sheet (which stays put).
  const barText = edit?.text;
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    el.style.height = "";
    if (barText !== undefined && document.activeElement === el) el.style.height = `${Math.max(32, Math.min(200, el.scrollHeight))}px`;
    else el.scrollTop = 0;
  }, [barText]);
  // Where Enter (down, or up with Shift) and Tab (right, or left) go next: through the chosen
  // cells when there are several (Enter by columns, Tab by rows, then round again), else on.
  const walks = !one || many;
  const after = (key: "Enter" | "Tab", back: boolean): [number, number] => {
    if (walks) {
      const d = back ? -1 : 1;
      let k = all.findLastIndex((x) => inBox(x, act.c, act.r)), { c, r } = act;
      if (k < 0) k = all.length - 1;
      const hidden = (c: number, r: number) => (sheet.merges ?? []).some((m) => { const x = boxOf(m); return !!x && inBox(x, c, r) && (c !== x.c1 || r !== x.r1); });
      for (let n = 0; n < 10000; n++) {
        const x = all[k];
        if (key === "Enter") { r += d; if (r > x.r2 || r < x.r1) { r = back ? x.r2 : x.r1; c += d; } }
        else { c += d; if (c > x.c2 || c < x.c1) { c = back ? x.c2 : x.c1; r += d; } }
        if (!inBox(x, c, r)) { k = (k + d + all.length) % all.length; const y = all[k]; c = back ? y.c2 : y.c1; r = back ? y.r2 : y.r1; }
        // Cells a merged one covers are passed over.
        if (!hidden(c, r)) break;
      }
      return [c, r];
    }
    if (key === "Tab") { tabFrom.current ??= act.c; return [act.c + (back ? -1 : 1), act.r]; }
    const c = tabFrom.current ?? act.c; tabFrom.current = null;
    return [c, act.r + (back ? -1 : 1)];
  };
  // The workbook with the edit in it, for a caller that needs it before the next render (Save).
  const finish = (to?: [number, number], walk = false): Book => {
    let next = book;
    if (edit) {
      let tx = edit.text;
      // Unclosed brackets are closed, as Excel offers to.
      if (tx.startsWith("=")) { const open = (tx.match(/\(/g) ?? []).length - (tx.match(/\)/g) ?? []).length; if (open > 0) tx += ")".repeat(open); tx = tx.replace(/^=\s*/, "="); }
      if (tx !== raw(edit.c, edit.r)) next = setCell(edit.c, edit.r, tx);
      setEdit(null);
    }
    if (to) go(to[0], to[1], false, true, walk);
    focusKeys();
    return next;
  };
  const go = (c: number, r: number, extend = false, keepTab = false, walk = false) => {
    if (!keepTab) tabFrom.current = null;
    c = Math.max(0, Math.min(16383, c)); r = Math.max(0, Math.min(1048575, r));
    setSel(walk && walks ? { ...sel, at: { c, r } } : extend ? { ...sel, at: undefined, c2: c, r2: r } : { c, r, c2: c, r2: r });
    setChartOn(null);
    // Keep it in view.
    const g = grid.current;
    if (!g) return;
    const x0 = xs[Math.min(c, nCols)] ?? xs[nCols], x1 = x0 + colW(c), y0 = ys[Math.min(r, nRows)] ?? ys[nRows], y1 = y0 + rowH(r);
    const top0 = sheet.freeze && r > 0 ? rowH(0) : 0;
    if (y0 - top0 < g.scrollTop) g.scrollTop = y0 - top0; else if (y1 + CH > g.scrollTop + g.clientHeight) g.scrollTop = y1 + CH - g.clientHeight;
    if (x0 < g.scrollLeft) g.scrollLeft = x0; else if (x1 + RH > g.scrollLeft + g.clientWidth) g.scrollLeft = x1 + RH - g.clientWidth;
  };
  // Ctrl+arrow: to the edge of the data, like Excel.
  const edge = (dc: number, dr: number) => {
    let c = sel.c2, r = sel.r2;
    const has = (x: number, y: number) => !!raw(x, y);
    const step = () => { c += dc; r += dr; };
    if (has(c, r) && has(c + dc, r + dr)) { while (c + dc >= 0 && r + dr >= 0 && has(c + dc, r + dr) && c < nCols && r < nRows) step(); }
    else { step(); while (c >= 0 && r >= 0 && !has(c, r) && c <= u.c && r <= u.r) step(); if (c < 0 || r < 0 || c > u.c || r > u.r) { c = dc ? (dc < 0 ? 0 : u.c) : c; r = dr ? (dr < 0 ? 0 : u.r) : r; } }
    return { c: Math.max(0, c), r: Math.max(0, r) };
  };
  const cellMenu = () => { const g = grid.current!, rc = g.getBoundingClientRect(); setMenu({ kind: "cell", i: 0, at: { x: rc.left + RH + xs[act.c] - g.scrollLeft + colW(act.c) / 2, y: rc.top + CH + ys[act.r] - g.scrollTop + rowH(act.r) } }); };

  // Tab moves to the next cell, as in Excel; Escape, then Tab, leaves the grid (Tab alone never
  // could: there are 16,384 columns to the right).
  const leaving = useRef(false);
  const onGridKey = (e: React.KeyboardEvent) => {
    if (edit) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key;
    const leave = leaving.current;
    if (k !== "Shift") leaving.current = false;
    if (k === "Tab" && leave) return;
    // A chosen chart: Delete removes it, Escape lets it go.
    if (chartOn && (k === "Delete" || k === "Backspace")) { e.preventDefault(); patchSheet((sh) => ({ charts: (sh.charts ?? []).filter((x) => x.id !== chartOn) })); setChartOn(null); return; }
    if (chartOn && k === "Escape") { setChartOn(null); return; }
    const arrows: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    if (arrows[k]) {
      e.preventDefault();
      const [dc, dr] = arrows[k];
      if (mod) { const p = edge(dc, dr); if (e.shiftKey) go(p.c, p.r, true); else go(p.c, p.r); }
      else if (e.shiftKey) go(sel.c2 + dc, sel.r2 + dr, true);
      else go(act.c + dc, act.r + dr);
      return;
    }
    if (k === "ContextMenu" || (k === "F10" && e.shiftKey)) { e.preventDefault(); cellMenu(); return; }
    if (k === " " && (e.shiftKey || mod)) { e.preventDefault(); setSel(e.shiftKey && !mod ? { c: 0, r: sel.r, c2: nCols - 1, r2: sel.r2 } : { c: sel.c, r: 0, c2: sel.c2, r2: nRows - 1 }); return; }
    if (mod && !e.altKey) {
      const key = k.toLowerCase();
      if (key === "z") { e.preventDefault(); undo(e.shiftKey ? 1 : -1); return; }
      if (key === "y") { e.preventDefault(); undo(1); return; }
      if (key === "b" || key === "i" || key === "u") { e.preventDefault(); toggle(key); return; }
      if (key === "a") { e.preventDefault(); setSel({ c: 0, r: 0, c2: Math.max(u.c, 0), r2: Math.max(u.r, 0) }); return; }
      if (key === "d") { e.preventDefault(); fill(b.r2 > b.r1 ? { ...b } : null, "down"); return; }
      if (key === "r") { e.preventDefault(); fill(b.c2 > b.c1 ? { ...b } : null, "right"); return; }
      if (key === "f") { e.preventDefault(); setPanel("find"); return; }
      if (key === "s") { e.preventDefault(); void saveAs(); return; }
      if (k === "Home") { e.preventDefault(); go(0, 0); return; }
      if (k === "End") { e.preventDefault(); go(u.c, u.r); return; }
      if (k === "PageDown" || k === "PageUp") { e.preventDefault(); showSheet(Math.max(0, Math.min(book.sheets.length - 1, si + (k === "PageDown" ? 1 : -1)))); return; }
      return;
    }
    if (k === "Enter" || k === "Tab") {
      e.preventDefault();
      const [c, r] = after(k, e.shiftKey);
      go(c, r, false, true, true);
      return;
    }
    if (k === "Home") { e.preventDefault(); go(0, act.r); return; }
    if (k === "PageDown" || k === "PageUp") { e.preventDefault(); const n = Math.max(1, Math.floor(view.h / H) - 1); go(act.c, act.r + (k === "PageDown" ? n : -n)); return; }
    if (k === "Delete" || k === "Backspace") { e.preventDefault(); clear(); return; }
    if (k === "F2") { e.preventDefault(); begin(raw(act.c, act.r), false); return; }
    if (k === "Escape") { if (ants) { setAnts(null); clip.current = clip.current && { ...clip.current, cut: false }; return; } setSel({ c: act.c, r: act.r, c2: act.c, r2: act.r }); leaving.current = true; return; }
    // Letters fall through to the input; its change starts the typing.
  };

  // While a formula is being typed, clicking a cell puts its address in.
  const pointable = (tx: string, pos: number) => tx.startsWith("=") && /[=(,+\-*/^&<>:;]\s*$/.test(tx.slice(0, pos));
  const insertRef = (ref: string, from: number, to: number) => {
    if (!edit) return;
    const tx = edit.text.slice(0, from) + ref + edit.text.slice(to);
    setEdit({ ...edit, text: tx, typed: false });
    caretTo.current = { at: from + ref.length, focus: true };
  };

  const onEditKey = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (!edit) return;
    const i = e.currentTarget;
    if (e.key === "Enter" && e.altKey) { e.preventDefault(); const p = i.selectionStart ?? edit.text.length; setEdit({ ...edit, text: `${edit.text.slice(0, p)}\n${edit.text.slice(i.selectionEnd ?? p)}` }); caretTo.current = { at: p + 1, focus: false, bar: i === bar.current }; return; }
    if (e.key === "Enter") { e.preventDefault(); finish(after("Enter", e.shiftKey), true); }
    else if (e.key === "Tab") {
      e.preventDefault();
      const m = suggest(edit.text, i.selectionStart ?? edit.text.length);
      if (m.length && !e.shiftKey) { pick(m[0]); return; }
      finish(after("Tab", e.shiftKey), true);
    }
    else if (e.key === "Escape") { e.preventDefault(); setEdit(null); focusKeys(); }
    else if (edit.typed && /^Arrow/.test(e.key) && !pointable(edit.text, i.selectionStart ?? 0)) { e.preventDefault(); const [dc, dr] = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[e.key]; finish([act.c + dc, act.r + dr]); }
  };
  // Function names that start with what's just been typed.
  const suggest = (tx: string, pos: number) => { if (!tx.startsWith("=")) return []; const m = /([A-Za-z][A-Za-z0-9.]*)$/.exec(tx.slice(0, pos)); if (!m || m[1].length < 1) return []; const q2 = m[1].toUpperCase(); return FUNCTIONS.filter((f) => f.startsWith(q2) && f !== q2).slice(0, 6); };
  const pick = (fn: string) => { if (!edit) return; const pos = input.current?.selectionStart ?? bar.current?.selectionStart ?? edit.text.length; const m = /([A-Za-z][A-Za-z0-9.]*)$/.exec(edit.text.slice(0, pos))!; insertRef(`${fn}(`, pos - m[1].length, pos); };

  // A formula on another sheet points here with the sheet's name in front.
  const q = (s: string) => (/^[A-Za-z_][\w.]*$/.test(s) ? s : `'${s.replace(/'/g, "''")}'`);
  const sheetPrefix = () => (edit && si !== editSi ? q(book.sheets[si].name) + "!" : "");

  // ---------- mouse ----------
  const cellAt =(e: { clientX: number; clientY: number }) => {
    const g = grid.current!, rc = g.getBoundingClientRect();
    const vy = e.clientY - rc.top - CH;
    const x = e.clientX - rc.left + g.scrollLeft - RH, y = vy + g.scrollTop;
    // The frozen top row, over whatever has scrolled under it.
    const r = sheet.freeze && g.scrollTop > 0 && vy >= 0 && vy < rowH(0) ? 0 : indexAt(ys, Math.max(0, y));
    return { c: indexAt(xs, Math.max(0, x)), r, x, y: vy < 0 ? -1 : y };
  };
  const lastEdge = useRef<{ key: string; at: number } | null>(null);
  const capture = (e: React.PointerEvent) => { try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* already gone */ } };
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const tg = e.target as HTMLElement;
    if (tg.closest("input,textarea,.sx-chart")) return;
    setChartOn(null);
    tabFrom.current = null;
    const p = cellAt(e);
    if (p.x < 0 && p.y < 0) { setSel({ c: 0, r: 0, c2: nCols - 1, r2: nRows - 1 }); focusKeys(); return; }
    // Formula being typed: the click puts in the cell's address.
    if (edit) {
      const i = input.current ?? bar.current, pos = i?.selectionStart ?? edit.text.length;
      if (pointable(edit.text, pos) && p.x >= 0 && p.y >= 0) {
        e.preventDefault();
        const ref = sheetPrefix() + addr(p.c, p.r);
        insertRef(ref, pos, pos);
        drag.current = { kind: "point", start: 0, size: 0, i: 0, ref: { from: pos, c: p.c, r: p.r } };
        capture(e);
        return;
      }
      finish();
    }
    // A second press on the same edge within a moment fits it to its contents (a dblclick
    // event can't be relied on: the first press captured the pointer).
    if (tg.dataset.resize) {
      const key = `${tg.dataset.resize}${tg.dataset.i}`, now = e.timeStamp, last = lastEdge.current;
      lastEdge.current = { key, at: now };
      if (last && last.key === key && now - last.at < 450) { lastEdge.current = null; if (tg.dataset.resize === "col") fitCols(+tg.dataset.i!); else fitRows(+tg.dataset.i!); return; }
    }
    if (tg.dataset.resize === "col") { const c = +tg.dataset.i!; drag.current = { kind: "col", start: e.clientX, size: colW(c), i: c }; capture(e); return; }
    if (tg.dataset.resize === "row") { const r = +tg.dataset.i!; drag.current = { kind: "row", start: e.clientY, size: rowH(r), i: r }; capture(e); return; }
    if (tg.dataset.fill) { drag.current = { kind: "fill", start: 0, size: 0, i: 0 }; setDragOn(true); capture(e); return; }
    const held = adding(e) && !e.shiftKey ? { more: all } : {};
    if (p.y < 0) { setSel(e.shiftKey ? { ...sel, at: undefined, c2: p.c, r: 0, r2: nRows - 1 } : { c: p.c, r: 0, c2: p.c, r2: nRows - 1, ...held }); drag.current = { kind: "sel", start: 0, size: 0, i: -1 }; }
    else if (p.x < 0) { setSel(e.shiftKey ? { ...sel, at: undefined, r2: p.r, c: 0, c2: nCols - 1 } : { c: 0, r: p.r, c2: nCols - 1, r2: p.r, ...held }); drag.current = { kind: "sel", start: 0, size: 0, i: -2 }; }
    else {
      // A second tap on the cell that's already chosen starts typing in it (phones).
      if (!e.shiftKey && e.pointerType !== "mouse" && act.c === p.c && act.r === p.r && sel.c2 === p.c && sel.r2 === p.r) { begin(raw(p.c, p.r), false); return; }
      setSel(e.shiftKey ? { ...sel, at: undefined, c2: p.c, r2: p.r } : { c: p.c, r: p.r, c2: p.c, r2: p.r, ...held });
      drag.current = { kind: "sel", start: 0, size: 0, i: 0 };
      // A long press on a phone opens the menu.
      if (e.pointerType === "touch") { const at = { x: e.clientX, y: e.clientY }; press.current = setTimeout(() => { drag.current = null; setMenu({ kind: "cell", i: 0, at }); }, 550); }
    }
    if (e.pointerType === "mouse") setDragOn(true);
    // A mouse brings the keys here; a tap doesn't, so a phone's keyboard stays down until a second tap.
    if (e.pointerType === "mouse") focusKeys(); else input.current?.blur();
    capture(e);
  };
  // Dragging past the edge scrolls the sheet, faster the further out.
  const lastPt = useRef<{ clientX: number; clientY: number } | null>(null);
  const autoRaf = useRef(0);
  const dragTo = (pt: { clientX: number; clientY: number }) => {
    const d = drag.current;
    if (!d) return;
    const p = cellAt(pt);
    if (d.kind === "sel") { if (d.i === -1) setSel((s) => ({ ...s, c2: p.c })); else if (d.i === -2) setSel((s) => ({ ...s, r2: p.r })); else setSel((s) => (s.c2 === p.c && s.r2 === Math.max(0, p.r) ? s : { ...s, c2: p.c, r2: Math.max(0, p.r) })); }
    else if (d.kind === "fill") {
      // Down or across, whichever the pointer has gone further.
      const down = Math.max(0, p.r - b.r2) - Math.max(0, b.r1 - p.r), across = Math.max(0, p.c - b.c2) - Math.max(0, b.c1 - p.c);
      const to = Math.abs(down) >= Math.abs(across)
        ? (down > 0 ? { c: b.c1, r: b.r1, c2: b.c2, r2: p.r } : down < 0 ? { c: b.c1, r: p.r, c2: b.c2, r2: b.r2 } : null)
        : (across > 0 ? { c: b.c1, r: b.r1, c2: p.c, r2: b.r2 } : { c: p.c, r: b.r1, c2: b.c2, r2: b.r2 });
      fillRef.current = to; setFillTo(to);
    } else if (d.kind === "point" && d.ref && edit) {
      const a = sheetPrefix() + addr(d.ref.c, d.ref.r), z = addr(p.c, p.r), now = a + (p.c !== d.ref.c || p.r !== d.ref.r ? `:${z}` : "");
      const cur = edit.text.slice(d.ref.from).match(/^[^,)+\-*/^&<>=;]*/)?.[0] ?? "";
      if (cur !== now) insertRef(now, d.ref.from, d.ref.from + cur.length);
    }
  };
  const dragToRef = useRef(dragTo);
  useLayoutEffect(() => { dragToRef.current = dragTo; });
  const autoScroll = () => {
    if (autoRaf.current) return;
    const step = () => {
      autoRaf.current = 0;
      const g = grid.current, pt = lastPt.current, d = drag.current;
      if (!g || !pt || !d || d.kind === "col" || d.kind === "row") return;
      const r = g.getBoundingClientRect();
      const speed = (v: number) => Math.sign(v) * Math.min(48, Math.ceil(Math.abs(v) / 2));
      const dx = d.i === -2 ? 0 : pt.clientX < r.left + RH ? speed(pt.clientX - r.left - RH) : pt.clientX > r.right - 8 ? speed(pt.clientX - r.right + 8) : 0;
      const dy = d.i === -1 ? 0 : pt.clientY < r.top + CH ? speed(pt.clientY - r.top - CH) : pt.clientY > r.bottom - 8 ? speed(pt.clientY - r.bottom + 8) : 0;
      if (!dx && !dy) return;
      g.scrollLeft += dx; g.scrollTop += dy;
      dragToRef.current(pt);
      autoRaf.current = requestAnimationFrame(step);
    };
    autoRaf.current = requestAnimationFrame(step);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (press.current && (Math.abs(e.movementX) + Math.abs(e.movementY) > 2)) { clearTimeout(press.current); press.current = null; }
    if (!d) return;
    if (d.kind === "col") {
      const w = Math.max(16, Math.round(d.size + e.clientX - d.start));
      d.moved = d.moved || w !== d.size;
      patchSheet((s) => ({ widths: { ...s.widths, [d.i]: w } }), false);
      setGuide({ kind: "col", at: xs[d.i] + w, label: `${w} px`, y: grid.current?.scrollTop ?? 0, x: 0 });
      return;
    }
    if (d.kind === "row") {
      const h = Math.max(12, Math.round(d.size + e.clientY - d.start));
      d.moved = d.moved || h !== d.size;
      patchSheet((s) => ({ heights: { ...s.heights, [d.i]: h } }), false);
      setGuide({ kind: "row", at: ys[d.i] + h, label: `${h} px`, y: 0, x: grid.current?.scrollLeft ?? 0 });
      return;
    }
    lastPt.current = { clientX: e.clientX, clientY: e.clientY };
    dragTo(lastPt.current);
    const r = grid.current!.getBoundingClientRect();
    if (e.clientX < r.left + RH || e.clientX > r.right - 8 || e.clientY < r.top + CH || e.clientY > r.bottom - 8) autoScroll();
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (press.current) { clearTimeout(press.current); press.current = null; }
    cancelAnimationFrame(autoRaf.current); autoRaf.current = 0;
    setDragOn(false); setGuide(null);
    if (!d) return;
    if ((d.kind === "col" || d.kind === "row") && d.moved) { hist.push(book); persist(book, name); }
    // From the ref: a button let go right after the last move comes before that move's render.
    if (d.kind === "fill") { const to = fillRef.current; fillRef.current = null; setFillTo(null); if (to) fill(box(to), null); }
  };

  // ---------- sizes: double-click a header's edge to fit ----------
  const fitCols = (c: number) => {
    const cols = b.r1 === 0 && b.r2 >= nRows - 1 && c >= b.c1 && c <= b.c2 ? Array.from({ length: Math.min(200, b.c2 - b.c1 + 1) }, (_, k) => b.c1 + k) : [c];
    const merged = new Set<string>(); for (const m of sheet.merges ?? []) { const bx = boxOf(m); if (bx) for (let r = bx.r1; r <= bx.r2; r++) for (let x = bx.c1; x <= bx.c2; x++) merged.add(addr(x, r)); }
    const most: Record<number, number> = {};
    for (const [a, cell] of Object.entries(sheet.cells)) {
      const p = parseAddr(a)!;
      if (!cols.includes(p.c) || merged.has(a) || cell.s?.wrap) continue;
      const tx = shown(p.c, p.r).text;
      if (tx) most[p.c] = Math.max(most[p.c] ?? 0, textW(tx, cell.s));
    }
    patchSheet((s) => { const widths = { ...s.widths }; for (const x of cols) { if (most[x]) widths[x] = Math.max(24, Math.ceil(most[x] + 14)); else delete widths[x]; } return { widths }; });
  };
  const fitRows = (r: number) => {
    const rows = b.c1 === 0 && b.c2 >= nCols - 1 && r >= b.r1 && r <= b.r2 ? Array.from({ length: Math.min(2000, b.r2 - b.r1 + 1) }, (_, k) => b.r1 + k) : [r];
    const tall: Record<number, number> = {};
    for (const [a, cell] of Object.entries(sheet.cells)) {
      const p = parseAddr(a)!;
      if (!rows.includes(p.r)) continue;
      const tx = shown(p.c, p.r).text, line = (cell.s?.size ?? 11) * 1.333 * 1.2;
      if (!tx) continue;
      const lines = cell.s?.wrap ? tx.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(textW(l, cell.s) / Math.max(8, colW(p.c) - 8))), 0) : tx.split("\n").length;
      tall[p.r] = Math.max(tall[p.r] ?? 0, Math.ceil(lines * line + 6));
    }
    patchSheet((s) => { const heights = { ...s.heights }; for (const y of rows) { if (tall[y] && tall[y] > H) heights[y] = tall[y]; else delete heights[y]; } return { heights }; });
  };

  // ---------- fill (handle drag, Ctrl+D, Ctrl+R) ----------
  // Numbers that step evenly carry on the step; anything else repeats, formulas moving
  // their relative references as they go.
  const fill = (to: Box | null, dir: "down" | "right" | null) => {
    let src = { ...b }, dst = to;
    if (dir === "down") { if (!dst || dst.r2 === dst.r1) { if (b.r1 === 0) return; src = { c1: b.c1, r1: b.r1 - 1, c2: b.c2, r2: b.r1 - 1 }; dst = { ...b }; } else { src = { ...b, r2: b.r1 }; } }
    if (dir === "right") { if (!dst || dst.c2 === dst.c1) { if (b.c1 === 0) return; src = { c1: b.c1 - 1, r1: b.r1, c2: b.c1 - 1, r2: b.r2 }; dst = { ...b }; } else { src = { ...b, c2: b.c1 }; } }
    if (!dst) return;
    const d = dst, vertical = d.c1 === src.c1 && d.c2 === src.c2;
    withSheet((cells) => {
      const lines = vertical ? src.c2 - src.c1 + 1 : src.r2 - src.r1 + 1, len = vertical ? src.r2 - src.r1 + 1 : src.c2 - src.c1 + 1;
      for (let k = 0; k < lines; k++) {
        const srcAt = (j: number) => (vertical ? [src.c1 + k, src.r1 + j] : [src.c1 + j, src.r1 + k]) as [number, number];
        const vals = Array.from({ length: len }, (_, j) => cells[addr(...srcAt(j))]);
        const nums = vals.map((v) => (v && !v.v.startsWith("=") ? literal(v.v).val : null));
        const series = len >= 2 && nums.every((n) => typeof n === "number") ? ((nums[len - 1] as number) - (nums[0] as number)) / (len - 1) : null;
        const from = vertical ? d.r1 : d.c1, to2 = vertical ? d.r2 : d.c2, s0 = vertical ? src.r1 : src.c1, s1 = vertical ? src.r2 : src.c2;
        for (let pos = from; pos <= to2; pos++) {
          if (pos >= s0 && pos <= s1) continue;
          const j = (((pos - s0) % len) + len) % len, from_ = vals[j], target = vertical ? addr(src.c1 + k, pos) : addr(pos, src.r1 + k);
          if (!from_) { delete cells[target]; continue; }
          let v = from_.v;
          if (series !== null) { const n = (nums[0] as number) + series * (pos - s0); v = String(Math.round(n * 1e10) / 1e10); }
          else if (v.startsWith("=")) { const [sc, sr] = srcAt(j); const [tc, tr] = vertical ? [src.c1 + k, pos] : [pos, src.r1 + k]; v = shift(v, tc - sc, tr - sr); }
          cells[target] = { ...from_, v };
        }
      }
    });
    setSel({ c: d.c1, r: d.r1, c2: d.c2, r2: d.r2 });
    flashBox(vertical ? (d.r1 < src.r1 ? { ...d, r2: src.r1 - 1 } : { ...d, r1: src.r2 + 1 }) : (d.c1 < src.c1 ? { ...d, c2: src.c1 - 1 } : { ...d, c1: src.c2 + 1 }));
  };

  // ---------- merge ----------
  // Merging keeps the top-left value, centred, like Excel's Merge & Center; the same
  // button on a merged range splits it again.
  const inMerge = (sheet.merges ?? []).find((m) => { const [p, q2] = m.split(":").map((x) => parseAddr(x)!); return act.c >= p.c && act.c <= q2.c && act.r >= p.r && act.r <= q2.r; });
  const mergeSel = () => withSheet((cells, sh) => {
    if (inMerge) return { merges: (sh.merges ?? []).filter((m) => m !== inMerge) };
    if (b.r1 === b.r2 && b.c1 === b.c2) return;
    const keep = (sh.merges ?? []).filter((m) => { const [p, q2] = m.split(":").map((x) => parseAddr(x)!); return q2.c < b.c1 || p.c > b.c2 || q2.r < b.r1 || p.r > b.r2; });
    for (let r = b.r1; r <= b.r2; r++) for (let c = b.c1; c <= b.c2; c++) if (c !== b.c1 || r !== b.r1) { const a = addr(c, r); if (cells[a]?.s) cells[a] = { v: "", s: cells[a].s }; else delete cells[a]; }
    const a0 = addr(b.c1, b.r1), old = cells[a0];
    cells[a0] = { v: old?.v ?? "", s: { ...old?.s, align: "center" } };
    return { merges: [...keep, `${a0}:${addr(b.c2, b.r2)}`] };
  });

  // ---------- rows and columns ----------
  const moveSheetKeys = <T,>(rec: Record<number, T>, at0: number, n: number) => { const outR: Record<number, T> = {}; for (const [k, v] of Object.entries(rec)) { const i = +k; if (i < at0) outR[i] = v; else if (n > 0) outR[i + n] = v; else if (i >= at0 - n) outR[i + n] = v; } return outR; };
  // A workbook with rows or columns put in (delta > 0) or taken out at a place, formulas following.
  const moved = (bk: Book, axis: "r" | "c", at0: number, delta: number): Book => {
    const target = bk.sheets[si].name;
    return { sheets: bk.sheets.map((sh, i) => {
      const cells: Record<string, Cell> = {};
      for (const [a, cell] of Object.entries(sh.cells)) {
        const v = cell.v.startsWith("=") ? adjust(cell.v, axis, at0, delta, target, sh.name) : cell.v;
        if (i !== si) { cells[a] = v === cell.v ? cell : { ...cell, v }; continue; }
        const p = parseAddr(a)!;
        let { c, r } = p;
        const x = axis === "r" ? r : c;
        if (delta < 0 && x >= at0 && x < at0 - delta) continue;
        if (x >= at0) { if (axis === "r") r += delta; else c += delta; }
        cells[addr(c, r)] = { ...cell, v };
      }
      const merges = sh.merges?.map((m) => adjust(`=${m}`, axis, at0, delta, target, sh.name).slice(1)).filter((m) => !m.includes("#") && m.includes(":"));
      return i === si ? { ...sh, cells, ...(merges ? { merges } : {}), ...(axis === "r" ? { heights: moveSheetKeys(sh.heights, at0, delta) } : { widths: moveSheetKeys(sh.widths, at0, delta) }) } : { ...sh, cells };
    }) };
  };
  const insDel = (axis: "r" | "c", n: number, below = false) => {
    if (n < 0 && many) {
      // Every chosen range's rows (columns), from the last back, as one step.
      const gone = new Set<number>(), last = axis === "r" ? u.r : u.c;
      for (const x of all) for (let i = axis === "r" ? x.r1 : x.c1; i <= Math.min(last, axis === "r" ? x.r2 : x.c2); i++) gone.add(i);
      let next = book;
      const list = [...gone].sort((p, q2) => q2 - p);
      for (let i = 0; i < list.length;) { let n2 = 1; while (list[i + n2] === list[i] - n2) n2++; next = moved(next, axis, list[i] - n2 + 1, -n2); i += n2; }
      commit(next);
      setSel({ c: b.c1, r: b.r1, c2: b.c1, r2: b.r1 });
      return;
    }
    const at0 = n > 0 && below ? (axis === "r" ? b.r2 + 1 : b.c2 + 1) : (axis === "r" ? b.r1 : b.c1), count = axis === "r" ? b.r2 - b.r1 + 1 : b.c2 - b.c1 + 1, delta = n > 0 ? count : -count;
    commit(moved(book, axis, at0, delta));
    if (n > 0) { const nb = axis === "r" ? { ...b, r1: at0, r2: at0 + count - 1 } : { ...b, c1: at0, c2: at0 + count - 1 }; flashBox(axis === "r" ? { ...nb, c1: 0, c2: Math.min(nCols - 1, Math.max(u.c, 12)) } : { ...nb, r1: 0, r2: Math.min(nRows - 1, Math.max(u.r, 40)) }); }
  };

  // ---------- sort ----------
  // The rows of the data around the cursor (or the chosen rows) by the cursor's column;
  // a first row of text over numbers stays on top as the heading.
  const sort = (desc: boolean) => {
    const multi = b.r2 > b.r1 && b.r2 < nRows - 1;
    const r1 = multi ? b.r1 : 0, r2 = multi ? Math.min(b.r2, u.r) : u.r, c1 = multi && b.c2 > b.c1 ? b.c1 : 0, c2 = multi && b.c2 > b.c1 ? Math.min(b.c2, u.c) : u.c;
    // A heading row: all text, over a row with a number in it (or bold over plain).
    const row = (r: number) => Array.from({ length: c2 - c1 + 1 }, (_, k) => engine.value(si, c1 + k, r));
    const top = row(r1), next = r2 > r1 ? row(r1 + 1) : [];
    const filled = top.filter((v) => v !== null && v !== "");
    const header = !multi && r2 > r1 && filled.length > 0 && filled.every((v) => typeof v === "string") && (next.some((v) => typeof v === "number") || (!!sheet.cells[addr(c1, r1)]?.s?.b && !sheet.cells[addr(c1, r1 + 1)]?.s?.b));
    const from = header ? r1 + 1 : r1;
    const rows = Array.from({ length: Math.max(0, r2 - from + 1) }, (_, k) => from + k);
    const key = (r: number) => engine.value(si, act.c, r);
    rows.sort((x, y) => {
      const a = key(x), bb = key(y);
      if (a === null || a === "") return bb === null || bb === "" ? 0 : 1;
      if (bb === null || bb === "") return -1;
      const d = typeof a === "number" && typeof bb === "number" ? a - bb : String(isErr(a) ? a.code : a).localeCompare(String(isErr(bb) ? bb.code : bb), undefined, { numeric: true, sensitivity: "base" });
      return desc ? -d : d;
    });
    withSheet((cells) => {
      const old = { ...cells };
      rows.forEach((srcR, k) => {
        const dstR = from + k;
        for (let c = c1; c <= c2; c++) {
          const a = addr(c, dstR), s = old[addr(c, srcR)];
          if (s) cells[a] = s.v.startsWith("=") ? { ...s, v: shift(s.v, 0, dstR - srcR) } : s; else delete cells[a];
        }
      });
    });
    if (rows.length) flashBox({ c1, r1: from, c2, r2: from + rows.length - 1 });
  };

  // ---------- sum and friends ----------
  const autoSum = (fn: string) => {
    if (b.r2 > b.r1 || b.c2 > b.c1) {
      // Totals under each chosen column.
      const r = Math.min(b.r2, u.r) + 1;
      withSheet((cells) => { for (let c = b.c1; c <= Math.min(b.c2, Math.max(b.c1, u.c)); c++) cells[addr(c, r)] = { ...cells[addr(c, r)], v: `=${fn}(${addr(c, b.r1)}:${addr(c, r - 1)})` }; });
      return;
    }
    // One cell: the numbers just above it, or to its left.
    let r0 = act.r - 1;
    while (r0 >= 0 && typeof engine.value(si, act.c, r0) === "number") r0--;
    if (r0 < act.r - 1) { setCell(act.c, act.r, `=${fn}(${addr(act.c, r0 + 1)}:${addr(act.c, act.r - 1)})`); return; }
    let c0 = act.c - 1;
    while (c0 >= 0 && typeof engine.value(si, c0, act.r) === "number") c0--;
    if (c0 < act.c - 1) { setCell(act.c, act.r, `=${fn}(${addr(c0 + 1, act.r)}:${addr(act.c - 1, act.r)})`); return; }
    begin(`=${fn}(`, false);
  };

  // ---------- clipboard ----------
  // Copy and cut put text (tab-separated, for any app) and an HTML table (formatting, for
  // Excel and Google Sheets). What was copied marches until Escape or the next change; a cut
  // moves on paste, as in Excel.
  const copyOut = (cut: boolean) => {
    const r2 = Math.min(b.r2, Math.max(u.r, b.r1)), c2 = Math.min(b.c2, Math.max(u.c, b.c1)), rows: string[] = [], html: string[] = [], cells: (Cell | undefined)[][] = [];
    for (let r = b.r1; r <= r2; r++) {
      const line: string[] = [], tds: string[] = [], row: (Cell | undefined)[] = [];
      for (let c = b.c1; c <= c2; c++) {
        const sh = shown(c, r), cell = sheet.cells[addr(c, r)];
        line.push(/[\t\n"]/.test(sh.text) ? `"${sh.text.replace(/"/g, '""')}"` : sh.text);
        const css = cssOf(cell?.s);
        tds.push(`<td${css ? ` style="${css}"` : ""}>${esc(sh.text).replace(/\n/g, "<br>")}</td>`);
        row.push(cell);
      }
      rows.push(line.join("\t")); html.push(`<tr>${tds.join("")}</tr>`); cells.push(row);
    }
    const text = rows.join("\n");
    clip.current = { text, si, c: b.c1, r: b.r1, cells, cut };
    setAnts({ si, b: { ...b, r2, c2 } });
    return { text, html: `<meta charset="utf-8"><table style="border-collapse:collapse">${html.join("")}</table>` };
  };
  const onCopy = (e: React.ClipboardEvent, cut = false) => {
    if (edit || (e.target as HTMLElement).closest(".sx-name,.ed-pop")) return;
    e.preventDefault();
    const d = copyOut(cut);
    e.clipboardData.setData("text/plain", d.text);
    e.clipboardData.setData("text/html", d.html);
  };
  const copyMenu = (cut: boolean) => {
    const d = copyOut(cut);
    focusKeys();
    try { void navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([d.text], { type: "text/plain" }), "text/html": new Blob([d.html], { type: "text/html" }) })]).catch(() => navigator.clipboard.writeText(d.text)); } catch { /* the copy marked here still pastes here */ }
  };
  const pasteData = (text: string, html: string) => {
    text = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
    const mine = clip.current && clip.current.text === text ? clip.current : null;
    let blockH: number, blockW: number;
    let from: Clip[][] | null = null;
    if (mine) { blockH = mine.cells.length; blockW = mine.cells[0]?.length ?? 1; }
    else {
      from = (html && /<table/i.test(html) ? fromHtml(html) : null) ?? (/[\t\n]/.test(text) ? (() => { const rows: string[][] = []; let rowA: string[] = [], cell = "", qd = false; for (let i = 0; i < text.length; i++) { const ch = text[i]; if (qd) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') qd = false; else cell += ch; } else if (ch === '"' && cell === "") qd = true; else if (ch === "\t") { rowA.push(cell); cell = ""; } else if (ch === "\n") { rowA.push(cell); rows.push(rowA); rowA = []; cell = ""; } else cell += ch; } rowA.push(cell); rows.push(rowA); return rows.map((r) => r.map((v) => ({ v }))); })() : [[{ v: text }]]);
      blockH = from.length; blockW = Math.max(1, ...from.map((r) => r.length));
    }
    if (!blockH) return;
    // One cell (or a block) pasted over a bigger choice that it divides fills all of it.
    const sh2 = b.r2 - b.r1 + 1, sw2 = b.c2 - b.c1 + 1;
    const tile = (sh2 > blockH || sw2 > blockW) && sh2 % blockH === 0 && sw2 % blockW === 0 && sh2 * sw2 <= 200000;
    const nh = tile ? sh2 : blockH, nw = tile ? sw2 : blockW;
    const sheets = book.sheets.map((s) => s);
    // A cut empties where it came from first (on its own sheet).
    if (mine?.cut) {
      const src = sheets[mine.si];
      if (src) { const cells = { ...src.cells }; mine.cells.forEach((row, i) => row.forEach((_, j) => { delete cells[addr(mine.c + j, mine.r + i)]; })); sheets[mine.si] = { ...src, cells }; }
    }
    const tgt = sheets[si], cells = { ...tgt.cells };
    for (let i = 0; i < nh; i++) for (let j = 0; j < nw; j++) {
      const a = addr(b.c1 + j, b.r1 + i);
      if (mine) {
        const cell = mine.cells[i % blockH]?.[j % blockW];
        if (!cell) { delete cells[a]; continue; }
        cells[a] = cell.v.startsWith("=") && !mine.cut ? { ...cell, v: shift(cell.v, b.c1 + j - mine.c - (j % blockW), b.r1 + i - mine.r - (i % blockH)) } : cell;
      } else {
        const src = from![i % blockH]?.[j % blockW] ?? { v: "" };
        if (src.v === "" && !src.s && !cells[a]?.s) { delete cells[a]; continue; }
        const s = src.s ? { ...cells[a]?.s, ...src.s } : cells[a]?.s;
        cells[a] = s ? { v: src.v, s } : { v: src.v };
      }
    }
    sheets[si] = { ...tgt, cells };
    commit({ sheets }, !mine?.cut);
    if (mine?.cut) { clip.current = null; setAnts(null); }
    const pb = { c1: b.c1, r1: b.r1, c2: b.c1 + nw - 1, r2: b.r1 + nh - 1 };
    setSel({ c: b.c1, r: b.r1, c2: pb.c2, r2: pb.r2 });
    flashBox(pb);
  };
  const onPaste = (e: React.ClipboardEvent) => {
    if (edit || (e.target as HTMLElement).closest(".sx-name,.ed-pop")) return;
    e.preventDefault();
    pasteData(e.clipboardData.getData("text/plain"), e.clipboardData.getData("text/html"));
  };
  const pasteMenu = async () => {
    focusKeys();
    try {
      const items = await navigator.clipboard.read();
      let text = "", html = "";
      for (const it of items) {
        if (it.types.includes("text/plain")) text = await (await it.getType("text/plain")).text();
        if (it.types.includes("text/html")) html = await (await it.getType("text/html")).text();
      }
      pasteData(text, html);
    } catch {
      try { pasteData(await navigator.clipboard.readText(), ""); } catch { setErr(t("This browser didn't let the menu read the clipboard: press Ctrl+V (⌘V on a Mac) to paste.")); }
    }
  };

  // ---------- sheets ----------
  const showSheet = (i: number) => { if (edit && edit.text.startsWith("=")) { setSi(i); return; } setEdit(null); setSi(i); setSel({ c: 0, r: 0, c2: 0, r2: 0 }); setChartOn(null); grid.current?.scrollTo({ top: 0, left: 0 }); };
  const freeName = (base: string) => { let n = 2, nm = base; while (book.sheets.some((s) => s.name.toLowerCase() === nm.toLowerCase())) nm = `${base} (${n++})`; return nm; };
  const addSheet = () => { let n = book.sheets.length + 1; while (book.sheets.some((s) => s.name === `Sheet${n}`)) n++; commit({ sheets: [...book.sheets, blank(`Sheet${n}`)] }); showSheet(book.sheets.length); };
  const dupSheet = (i: number) => { const src = book.sheets[i], copy = { ...src, name: freeName(src.name.replace(/ \(\d+\)$/, "")).slice(0, 31), charts: src.charts?.map((c, k) => ({ ...c, id: chartId(k) })) }; const sheets = [...book.sheets]; sheets.splice(i + 1, 0, copy); commit({ sheets }); showSheet(i + 1); };
  const moveSheet = (from: number, to: number) => {
    if (from === to || to < 0 || to >= book.sheets.length) return;
    const sheets = [...book.sheets], [s] = sheets.splice(from, 1);
    sheets.splice(to, 0, s);
    commit({ sheets }, true);
    setSi(si === from ? to : si > from && si <= to ? si - 1 : si < from && si >= to ? si + 1 : si);
  };
  const delSheet = (i: number) => {
    if (book.sheets.length < 2) return;
    const gone = book.sheets[i].name;
    const sheets = book.sheets.filter((_, k) => k !== i).map((sh) => ({ ...sh, cells: Object.fromEntries(Object.entries(sh.cells).map(([a, c]) => [a, c.v.startsWith("=") && c.v.toLowerCase().includes(gone.toLowerCase()) ? { ...c, v: renameIn(c.v, gone, "#REF") } : c])) }));
    commit({ sheets }); setSi(Math.max(0, Math.min(i <= si ? si - (i < si ? 1 : 0) : si, sheets.length - 1)));
  };
  const renameSheet = (i: number, to: string) => {
    to = to.replace(/[[\]:*?/\\]/g, "").slice(0, 31).trim();
    setRename(null);
    focusKeys();
    const from = book.sheets[i].name;
    if (!to || to === from || book.sheets.some((s, k) => k !== i && s.name.toLowerCase() === to.toLowerCase())) return;
    commit({ sheets: book.sheets.map((sh, k) => ({ ...sh, name: k === i ? to : sh.name, cells: Object.fromEntries(Object.entries(sh.cells).map(([a, c]) => [a, c.v.startsWith("=") ? { ...c, v: renameIn(c.v, from, to) } : c])) })) });
  };
  // Tabs: a press that moves sideways drags the tab; the others make room as it goes.
  const tabDown = (e: React.PointerEvent<HTMLButtonElement>, i: number) => {
    if (e.button !== 0) return;
    const tabs = [...(e.currentTarget.parentElement?.querySelectorAll<HTMLElement>("[role=tab]") ?? [])].map((x) => x.getBoundingClientRect());
    tabDrag.current = { i, x0: e.clientX, mids: tabs.map((r) => r.left + r.width / 2), widths: tabs.map((r) => r.width), moved: false };
  };
  const tabMoveTo = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = tabDrag.current;
    if (!d) return;
    const dx = e.clientX - d.x0;
    if (!d.moved && Math.abs(dx) < 5) return;
    if (!d.moved) { d.moved = true; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* fine */ } }
    const mid = d.mids[d.i] + dx;
    let to = 0;
    d.mids.forEach((m, k) => { if (k !== d.i && m < mid) to++; });
    setTabMove({ i: d.i, dx, to, w: d.widths[d.i] + 2 });
  };
  const tabUp = () => {
    const d = tabDrag.current, mv = tabMove;
    tabDrag.current = null;
    setTabMove(null);
    if (d?.moved && mv) moveSheet(d.i, mv.to);
  };
  const tabShift = (k: number) => { if (!tabMove || k === tabMove.i) return tabMove?.i === k ? tabMove.dx : 0; const { i, to, w } = tabMove; return i < k && k <= to ? -w : to <= k && k < i ? w : 0; };

  // ---------- find and replace ----------
  const findPattern = (global = false) => {
    const escaped = find.q.replace(/[.*+?^$\u007b\u007d()|[\]\\]/g, "\\$&");
    return new RegExp(find.whole ? "^(?:" + escaped + ")(?![\\s\\S])" : escaped, (global ? "g" : "") + (find.matchCase ? "" : "i"));
  };
  const hits = () => {
    if (!find.q) return [];
    const re = findPattern();
    return Object.keys(sheet.cells).filter((a) => {
      const v = sheet.cells[a].v;
      if (find.mode === "shown") {
        const p = parseAddr(a)!;
        return re.test(shown(p.c, p.r).text);
      }
      return (find.mode === "formulas" || !v.startsWith("=")) && re.test(v);
    }).map((a) => parseAddr(a)!).sort((x, y) => x.r - y.r || x.c - y.c);
  };
  const findNext = () => {
    const h = hits();
    if (!h.length) { setFind({ ...find, n: 0, replaced: false }); return; }
    const i = h.findIndex((p) => p.r > act.r || (p.r === act.r && p.c > act.c));
    const p = h[i < 0 ? 0 : i]; go(p.c, p.r);
    setFind({ ...find, n: h.length, replaced: false });
  };
  const replaceAll = () => {
    if (!find.q || find.mode === "shown") return;
    const re = findPattern(true), cells = { ...sheet.cells };
    let n = 0, changed = false;
    for (const a of Object.keys(cells)) {
      const cell = cells[a];
      if (find.mode === "contents" && cell.v.startsWith("=")) continue;
      const v = cell.v.replace(re, (matched) => { if (matched !== find.r) n++; return find.r; });
      if (v !== cell.v) { cells[a] = { ...cell, v }; changed = true; }
    }
    if (changed) commit({ sheets: book.sheets.map((s, i) => i === si ? { ...s, cells } : s) });
    setFind({ ...find, n, replaced: true });
  };

  // ---------- charts ----------
  // A new chart's id: one past the highest in the workbook (plus k, for several at once).
  const chartId = (k: number) => `c${book.sheets.reduce((m, s) => Math.max(m, ...(s.charts ?? []).map((c) => parseInt(c.id.slice(1), 10) || 0)), 0) + 1 + k}`;
  // The labels and series of a range: first column (or row) the labels, the rest the series.
  const chartData = (sIdx: number, bx: Box) => {
    const sh = book.sheets[sIdx], uu = sIdx === si ? u : used(sh);
    const r2 = Math.min(bx.r2, uu.r), c2 = Math.min(bx.c2, uu.c);
    if (r2 <= bx.r1 && c2 <= bx.c1) return null;
    const txt = (c: number, r: number) => { const cell = sh.cells[addr(c, r)]; if (!cell) return { text: "", v: null as Val }; const v = engine.value(sIdx, c, r), lit = cell.v.startsWith("=") ? null : literal(cell.v); return { text: display(v, cell.s, lit?.fmt, lit?.cur), v }; };
    const head = Array.from({ length: c2 - bx.c1 + 1 }, (_, k) => txt(bx.c1 + k, bx.r1));
    const titled = head.slice(1).some((h) => typeof h.v === "string");
    const first = titled ? bx.r1 + 1 : bx.r1;
    const labels: string[] = [], series = Array.from({ length: c2 - bx.c1 }, (_, k) => ({ name: titled ? head[k + 1].text : t("Series {n}", { n: k + 1 }), values: [] as number[] }));
    for (let r = first; r <= r2; r++) { labels.push(txt(bx.c1, r).text); series.forEach((s, k) => { const v = engine.value(sIdx, bx.c1 + k + 1, r); s.values.push(typeof v === "number" ? v : 0); }); }
    if (!series.length) return null;
    return { labels, series, title: titled ? head[0].text : "" };
  };
  const chartSvg = (sIdx: number, ch: SheetChart) => {
    const bx = boxOf(ch.range), d = bx && chartLib ? chartData(sIdx, bx) : null;
    return d && chartLib ? chartLib.chart(ch.kind, d.labels, d.series, d.title, { w: ch.w, h: ch.h }, PAL) : "";
  };
  const insertChart = async () => {
    const r2 = Math.min(b.r2, u.r), c2 = Math.min(b.c2, u.c);
    if (r2 <= b.r1 && c2 <= b.c1) { setErr(t("Choose the cells to chart first: labels in the first column, numbers beside them.")); return; }
    if (c2 <= b.c1) { setErr(t("Charts need a column of labels and at least one column of numbers.")); return; }
    if (!chartLib) setChartLib(await import("@/lib/kit/lib/chart"));
    setErr("");
    const id = chartId(0), g = grid.current;
    const x = Math.min(xs[Math.min(c2 + 1, nCols)] + 24, Math.max(0, (g?.scrollLeft ?? 0) + (g?.clientWidth ?? 800) - RH - 500)), y = Math.max(ys[b.r1], g?.scrollTop ?? 0) + 8;
    patchSheet((sh) => ({ charts: [...(sh.charts ?? []), { id, kind: chartKind, range: rangeOf({ c1: b.c1, r1: b.r1, c2, r2 }), x, y, w: 480, h: 300 }] }));
    setChartOn(id); setPanel(""); focusKeys();
  };
  const chartDown = (e: React.PointerEvent, ch: SheetChart, mode: "move" | "size") => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if ((e.target as HTMLElement).closest(".sx-chart-bar")) return;
    if (edit) finish();
    setChartOn(ch.id); focusKeys();
    chartDrag.current = { id: ch.id, mode, x0: e.clientX, y0: e.clientY, ch, moved: false };
    capture(e);
  };
  const chartMove = (e: React.PointerEvent) => {
    const d = chartDrag.current;
    if (!d) return;
    const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    d.moved = true;
    const nx = d.mode === "move" ? { x: Math.max(0, Math.round(d.ch.x + dx)), y: Math.max(0, Math.round(d.ch.y + dy)) } : { w: Math.max(240, Math.round(d.ch.w + dx)), h: Math.max(200, Math.round(d.ch.h + dy)) };
    patchSheet((sh) => ({ charts: (sh.charts ?? []).map((c) => (c.id === d.id ? { ...c, ...nx } : c)) }), false);
  };
  const chartUp = () => { const d = chartDrag.current; chartDrag.current = null; if (d?.moved) { hist.push(book); persist(book, name); } };
  // The charts as pictures in the saved file.
  const chartImages = async (bk: Book) => {
    const outI: import("@/lib/kit/lib/sheetio").SheetImage[] = [];
    if (!bk.sheets.some((s) => s.charts?.length)) return outI;
    const lib = chartLib ?? await import("@/lib/kit/lib/chart");
    for (const [i, sh] of bk.sheets.entries()) for (const ch of sh.charts ?? []) {
      const bx = boxOf(ch.range), d = bx ? chartData(i, bx) : null;
      if (!d) continue;
      try { outI.push({ si: i, png: await pngOf(lib.chart(ch.kind, d.labels, d.series, d.title, { w: ch.w, h: ch.h }, PAL), ch.w, ch.h), col: cellPos(sh.widths, W, ch.x), row: cellPos(sh.heights, H, ch.y), w: ch.w, h: ch.h }); } catch { /* left out */ }
    }
    return outI;
  };

  // ---------- files ----------
  async function openFile(f?: File | null) {
    if (!f) return;
    setErr(""); setOut(null);
    // Only the file opened last is shown, however long each takes to read.
    const ticket = ++opening.current;
    try { const { readBook } = await import("@/lib/kit/lib/sheetio"); const bk = await readBook(f); if (ticket === opening.current) start(bk, f.name.replace(/\.[^.]+$/, "")); }
    catch (e) { if (ticket === opening.current) setErr((e as Error).message || t("Couldn't open that file.")); }
  }
  async function saveAs() {
    // What is being typed (in the cell or the formula bar) goes in first: saved as it shows.
    const bk = edit ? finish() : book;
    setBusy(true); setErr(""); setOut(null);
    try {
      const io = await import("@/lib/kit/lib/sheetio"), file = name.trim() || t("Workbook");
      if (save === "xlsx") setOut({ files: [{ name: `${file}.xlsx`, blob: await io.writeBook(bk, { images: await chartImages(bk) }), detail: t("{n|one:# sheet|other:# sheets}", { n: bk.sheets.length }) }] });
      else if (save === "pdf") {
        const { officePdf } = await import("@/lib/office/topdf");
        const x = await io.writeBook(bk, { shown: true, images: await chartImages(bk) });
        const pdf = await officePdf(new Uint8Array(await x.arrayBuffer()), "xlsx", { orientation: "auto" }, file);
        setOut({ pdf: new Blob([pdf as BlobPart], { type: "application/pdf" }), name: `${file}.pdf` });
      } else if (save === "csv" || save === "tsv") {
        const { toCsv } = await import("@/lib/kit/lib/csv");
        setOut({ text: toCsv(io.csvSafe(io.shownRows(bk, si)), save === "tsv" ? "\t" : ","), name: `${file}${bk.sheets.length > 1 ? ` - ${sheet.name}` : ""}.${save}` });
      } else {
        const rows = io.shownRows(bk, si);
        setOut({ html: `<!doctype html><html><head><meta charset="utf-8"><title>${esc(file)}</title><style>body{font:14px system-ui,sans-serif;margin:24px}table{border-collapse:collapse}td{border:1px solid #ccc;padding:4px 8px}</style></head><body><table>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table></body></html>`, name: `${file}.html` });
      }
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  // The last workbook, or a dropped file.
  useEffect(() => {
    const f = peekHandoff()?.files[0];
    clearHandoff();
    const d = load();
    void Promise.resolve().then(() => {
      if (f) void openFile(f);
      else if (d) { setBookRaw(d.book); hist.reset(d.book); setName(d.name || t("Workbook")); }
      else hist.reset(book);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- the name box ----------
  const selName = !one && !sel.at ? `${addr(b.c1, b.r1)}:${addr(b.c2, Math.min(b.r2, 1048575))}` : addr(act.c, act.r);
  const jump = (text: string) => {
    const bx = boxOf(text.trim().toUpperCase().replace(/^.*!/, ""));
    if (!bx) return;
    go(bx.c2, bx.r2); go(bx.c1, bx.r1);
    setSel({ c: bx.c1, r: bx.r1, c2: bx.c2, r2: bx.r2 });
  };

  // ---------- menus ----------
  const menuItems = (): MenuItem[] => {
    if (!menu) return [];
    if (menu.kind === "tab") {
      const i = menu.i;
      return [
        { label: t("Rename"), icon: <Pencil size={14} />, run: () => setRename(i) },
        { label: t("Duplicate"), icon: <CopyPlus size={14} />, run: () => dupSheet(i) },
        { label: t("Move left"), icon: <ArrowLeft size={14} />, run: () => moveSheet(i, i - 1), disabled: i === 0 },
        { label: t("Move right"), icon: <ArrowRight size={14} />, run: () => moveSheet(i, i + 1), disabled: i >= book.sheets.length - 1 },
        "-",
        { label: t("Delete sheet"), icon: <Trash2 size={14} />, run: () => delSheet(i), disabled: book.sheets.length < 2, danger: true },
      ];
    }
    const mac = typeof navigator !== "undefined" && /Mac|iP(hone|ad)/.test(navigator.platform || navigator.userAgent), m = mac ? "⌘" : "Ctrl+";
    const clipItems: MenuItem[] = [
      { label: t("Cut"), hint: `${m}X`, icon: <Scissors size={14} />, run: () => copyMenu(true) },
      { label: t("Copy"), hint: `${m}C`, icon: <Copy size={14} />, run: () => copyMenu(false) },
      { label: t("Paste"), hint: `${m}V`, icon: <ClipboardPaste size={14} />, run: () => void pasteMenu() },
      "-",
    ];
    const nr = b.r2 - b.r1 + 1, nc = b.c2 - b.c1 + 1;
    const rowItems: MenuItem[] = [
      { label: nr > 1 ? t("Insert {n} rows above", { n: nr }) : t("Insert row above"), icon: <BetweenHorizontalStart size={14} />, run: () => insDel("r", 1) },
      { label: nr > 1 ? t("Insert {n} rows below", { n: nr }) : t("Insert row below"), icon: <BetweenHorizontalStart size={14} />, run: () => insDel("r", 1, true) },
      { label: nr > 1 ? t("Delete {n} rows", { n: nr }) : t("Delete row"), icon: <Trash2 size={14} />, run: () => insDel("r", -1) },
    ];
    const colItems: MenuItem[] = [
      { label: nc > 1 ? t("Insert {n} columns left", { n: nc }) : t("Insert column left"), icon: <BetweenVerticalStart size={14} />, run: () => insDel("c", 1) },
      { label: nc > 1 ? t("Insert {n} columns right", { n: nc }) : t("Insert column right"), icon: <BetweenVerticalStart size={14} />, run: () => insDel("c", 1, true) },
      { label: nc > 1 ? t("Delete {n} columns", { n: nc }) : t("Delete column"), icon: <Trash2 size={14} />, run: () => insDel("c", -1) },
    ];
    const clearItem: MenuItem = { label: t("Clear contents"), hint: "Del", icon: <Eraser size={14} />, run: clear };
    if (menu.kind === "col") return [...clipItems, ...colItems, clearItem, "-",
      { label: t("Sort sheet A to Z"), icon: <ArrowDownAZ size={14} />, run: () => sort(false) }, { label: t("Sort sheet Z to A"), icon: <ArrowUpZA size={14} />, run: () => sort(true) }, "-",
      { label: t("Fit width to contents"), icon: <FoldHorizontal size={14} />, run: () => fitCols(menu.i) }];
    if (menu.kind === "row") return [...clipItems, ...rowItems, clearItem, "-", { label: t("Fit height to contents"), icon: <FoldVertical size={14} />, run: () => fitRows(menu.i) }];
    return [...clipItems, ...rowItems.slice(0, 1), ...colItems.slice(0, 1), rowItems[2], colItems[2], "-", clearItem,
      { label: t("Sort A to Z"), icon: <ArrowDownAZ size={14} />, run: () => sort(false) }, { label: t("Sort Z to A"), icon: <ArrowUpZA size={14} />, run: () => sort(true) }, "-",
      { label: t("Insert chart"), icon: <ChartColumn size={14} />, run: () => void insertChart(), disabled: one }];
  };
  const onContext = (e: React.MouseEvent) => {
    const tg = e.target as HTMLElement;
    if (tg.closest("input,textarea,.sx-chart")) return;
    e.preventDefault();
    if (edit) finish();
    const p = cellAt(e);
    if (p.x < 0 && p.y < 0) return;
    const at = { x: e.clientX, y: e.clientY };
    if (p.y < 0) { if (!(b.r1 === 0 && b.r2 >= nRows - 1 && p.c >= b.c1 && p.c <= b.c2)) setSel({ c: p.c, r: 0, c2: p.c, r2: nRows - 1 }); setMenu({ kind: "col", i: p.c, at }); }
    else if (p.x < 0) { if (!(b.c1 === 0 && b.c2 >= nCols - 1 && p.r >= b.r1 && p.r <= b.r2)) setSel({ c: 0, r: p.r, c2: nCols - 1, r2: p.r }); setMenu({ kind: "row", i: p.r, at }); }
    else { if (!all.some((x) => inBox(x, p.c, p.r))) setSel({ c: p.c, r: p.r, c2: p.c, r2: p.r }); setMenu({ kind: "cell", i: 0, at }); }
    focusKeys();
  };

  // ---------- what's drawn ----------
  const r0 = indexAt(ys, Math.max(0, view.top - QY)), r9 = Math.min(nRows - 1, indexAt(ys, view.top + view.h + 2 * QY) + 1);
  const c0 = indexAt(xs, Math.max(0, view.left - QX)), c9 = Math.min(nCols - 1, indexAt(xs, view.left + view.w + 2 * QX) + 1);
  const span = new Map<string, { c2: number; r2: number }>(), covered = new Set<string>();
  for (const m of sheet.merges ?? []) {
    const [p, q2] = m.split(":").map((x) => parseAddr(x)!);
    if (!p || !q2) continue;
    span.set(addr(p.c, p.r), { c2: q2.c, r2: q2.r });
    for (let r = p.r; r <= q2.r; r++) for (let c = p.c; c <= q2.c; c++) if (c !== p.c || r !== p.r) covered.add(addr(c, r));
  }
  const cellEl = (c: number, r: number, top: number) => {
    const cell = sheet.cells[addr(c, r)];
    if (!cell || covered.has(addr(c, r))) return null;
    const sp = span.get(addr(c, r));
    const { text, v, s } = shown(c, r);
    if (!text && !s?.fill && !s?.border) return null;
    const num = typeof v === "number";
    const align = s?.align ?? (num || typeof v === "boolean" || isErr(v) ? (num ? "right" : "center") : "left");
    return <div key={`${c},${r}`} className="sx-cell" data-num={num || undefined} style={{
      left: xs[c], top, width: sp ? xs[Math.min(sp.c2 + 1, nCols)] - xs[c] : colW(c), height: sp ? ys[Math.min(sp.r2 + 1, nRows)] - ys[r] : rowH(r), zIndex: sp ? 1 : undefined, textAlign: align, justifyContent: align === "right" ? "flex-end" : align === "center" ? "center" : "flex-start",
      fontWeight: s?.b ? 700 : undefined, fontStyle: s?.i ? "italic" : undefined, textDecoration: [s?.u && "underline", s?.s && "line-through"].filter(Boolean).join(" ") || undefined,
      color: ink(s, v), background: s?.fill, fontSize: s?.size ? `${s.size}pt` : undefined, fontFamily: s?.font ? `"${s.font}", Carlito, Arial, sans-serif` : undefined, whiteSpace: s?.wrap ? "pre-wrap" : "pre", alignItems: s?.wrap ? "flex-start" : undefined,
      boxShadow: s?.border ? `inset 0 0 0 1px ${dark ? "#6b7385" : "#7f8796"}` : undefined, overflow: s?.wrap || text.length < 2 || num ? "hidden" : undefined,
    }}>{text}</div>;
  };
  const cells: React.ReactNode[] = [];
  for (let r = r0; r <= r9; r++) for (let c = c0; c <= c9; c++) { const el = cellEl(c, r, ys[r]); if (el) cells.push(el); }
  const selBox = { left: xs[b.c1], top: ys[Math.min(b.r1, nRows)], width: xs[Math.min(b.c2 + 1, nCols)] - xs[b.c1], height: ys[Math.min(b.r2 + 1, nRows)] - ys[Math.min(b.r1, nRows)] };
  // The active cell's frame covers a merged range it starts.
  const actSpan = span.get(addr(act.c, act.r));
  const actBox = { left: xs[act.c], top: ys[Math.min(act.r, nRows)], width: actSpan ? xs[Math.min(actSpan.c2 + 1, nCols)] - xs[act.c] : colW(act.c), height: actSpan ? ys[Math.min(actSpan.r2 + 1, nRows)] - ys[act.r] : rowH(act.r) };
  const fb = fillTo ? box(fillTo) : null;
  const rowOn = (r: number) => { const on = all.filter((x) => r >= x.r1 && r <= x.r2); return on.length ? (on.some((x) => x.c1 === 0 && x.c2 >= nCols - 1) ? "on all" : "on") : ""; };
  const agg = (() => {
    if (one && !many) return null;
    const vals: number[] = []; let n = 0;
    eachSel((c, r) => { const v = engine.value(si, c, r); if (v !== null && v !== "") n++; if (typeof v === "number") vals.push(v); });
    const sum = vals.reduce((x, y) => x + y, 0);
    return { n, sum, avg: vals.length ? sum / vals.length : null };
  })();
  const cur = raw(act.c, act.r);
  const editText = edit?.text ?? cur;
  const sugg = edit ? suggest(edit.text, edit.text.length) : [];
  const fmtNow = active.fmt ?? "general";

  const sep = (k: string) => <span key={k} className="ed-sep" aria-hidden="true" />;
  const charts = sheet.charts ?? [];

  return (
    <div ref={root} className="ed sheet" data-phone={phone || undefined}>
      <style>{fontFaces(fontBase())}</style>
      <div className="ed-head">
        <input aria-label={t("Workbook name")} className="field ed-name h-9 font-semibold" value={name} onChange={(e) => { setName(e.target.value); persist(book, e.target.value); }} />
        <span className="ed-kept ed-hide-phone" aria-live="polite">{kept === "yes" ? t("Kept in this browser") : kept === "full" ? t("Too big to keep in this browser: save it as a file") : ""}</span>
        <span className="ed-grow" />
        <button type="button" className="btn h-9 px-3" aria-label={t("New")} aria-pressed={panel === "new"} onClick={() => setPanel(panel === "new" ? "" : "new")}><FilePlus2 size={16} /><span className="ed-hide-phone">{t("New")}</span></button>
        <label className="btn h-9 cursor-pointer px-3" title={t("Open")}><FileUp size={16} /><span className="ed-hide-phone">{t("Open")}</span><input type="file" className="sr-only" accept=".xlsx,.xlsm,.csv,.tsv,.txt" aria-label={t("Open a workbook")} onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
        <select aria-label={t("Save as")} title={t("Save as")} className="field h-9 w-28 px-2 py-0 text-[13px] md:w-40" value={save} onChange={(e) => setSave(e.target.value)}><option value="xlsx">Excel (.xlsx)</option><option value="pdf">PDF</option><option value="csv">{t("CSV (this sheet)")}</option><option value="tsv">{t("TSV (this sheet)")}</option><option value="html">{t("Web page (this sheet)")}</option></select>
        <button type="button" className="btn btn-primary h-9 px-3" aria-label={t("Save")} title={`${t("Save")} (Ctrl+S)`} onClick={saveAs} disabled={busy}><Download size={16} /><span className="ed-hide-phone">{busy ? t("Saving…") : t("Save")}</span></button>
      </div>
      <EdBar label={t("Formatting")}>
        <Tb on={false} label={t("Undo")} run={() => undo(-1)} hint="Ctrl+Z"><Undo2 size={15} /></Tb>
        <Tb on={false} label={t("Redo")} run={() => undo(1)} hint="Ctrl+Y"><Redo2 size={15} /></Tb>
        {sep("s0")}
        <Tb on={fmtNow === "currency"} label={t("Format as currency")} run={() => styleSel((s) => ({ ...s, fmt: s.fmt === "currency" ? undefined : "currency", cur: s.cur ?? "$" }))}><DollarSign size={15} /></Tb>
        <Tb on={fmtNow === "percent"} label={t("Format as percent")} run={() => styleSel((s) => ({ ...s, fmt: s.fmt === "percent" ? undefined : "percent" }))}><Percent size={15} /></Tb>
        <Tb on={false} label={t("Fewer decimal places")} run={() => styleSel((s) => ({ ...s, dp: Math.max(0, (s.dp ?? (s.fmt === "percent" || s.fmt === "int" ? 0 : 2)) - 1), fmt: s.fmt ?? "number" }))}><span className="text-[11px] font-semibold tracking-tight">.0</span></Tb>
        <Tb on={false} label={t("More decimal places")} run={() => styleSel((s) => ({ ...s, dp: Math.min(10, (s.dp ?? (s.fmt === "percent" || s.fmt === "int" || !s.fmt ? 0 : 2)) + 1), fmt: s.fmt ?? "number" }))}><span className="text-[11px] font-semibold tracking-tight">.00</span></Tb>
        <select aria-label={t("Number format")} title={t("Number format")} className="field h-8 w-[7.5rem] shrink-0 px-2 py-0 text-[13px]" value={fmtNow} onChange={(e) => styleSel((s) => ({ ...s, fmt: e.target.value === "general" ? undefined : (e.target.value as Fmt), ...(e.target.value === "currency" && !s.cur ? { cur: "$" } : {}) }))}>{FMTS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
        {fmtNow === "currency" && <select aria-label={t("Currency")} title={t("Currency")} className="field h-8 w-14 shrink-0 px-2 py-0 text-[13px]" value={active.cur ?? "$"} onChange={(e) => styleSel((s) => ({ ...s, cur: e.target.value }))}>{["$", "€", "£", "₹", "¥"].map((c) => <option key={c} value={c}>{c}</option>)}</select>}
        {sep("s1")}
        <select aria-label={t("Font")} title={t("Font")} className="field h-8 w-32 shrink-0 px-2 py-0 text-[13px]" value={active.font ?? "Calibri"} onChange={(e) => styleSel((s) => ({ ...s, font: e.target.value === "Calibri" ? undefined : e.target.value }))}>{[...FONTS, ...(active.font && !FONTS.some(([f]) => f === active.font) ? [[active.font, active.font] as [string, string]] : [])].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select aria-label={t("Font size")} title={t("Font size")} className="field h-8 w-[3.75rem] shrink-0 px-2 py-0 text-[13px]" value={active.size ?? 11} onChange={(e) => styleSel((s) => ({ ...s, size: +e.target.value === 11 ? undefined : +e.target.value }))}>{SIZES.map((n) => <option key={n} value={n}>{n}</option>)}</select>
        {sep("s2")}
        <Tb on={!!active.b} label={t("Bold")} run={() => toggle("b")} hint="Ctrl+B"><Bold size={15} /></Tb>
        <Tb on={!!active.i} label={t("Italic")} run={() => toggle("i")} hint="Ctrl+I"><Italic size={15} /></Tb>
        <Tb on={!!active.u} label={t("Underline")} run={() => toggle("u")} hint="Ctrl+U"><Underline size={15} /></Tb>
        <Tb on={!!active.s} label={t("Strikethrough")} run={() => toggle("s")}><Strikethrough size={15} /></Tb>
        <Swatch label={t("Text colour")} value={active.color} icon={<Baseline size={15} />} onPick={(c) => styleSel((s) => ({ ...s, color: c }))} none={t("Automatic")} />
        <Swatch label={t("Fill colour")} value={active.fill} icon={<PaintBucket size={15} />} onPick={(c) => styleSel((s) => ({ ...s, fill: c }))} none={t("No fill")} />
        <Tb on={false} label={t("Clear formatting")} run={() => styleSel(() => ({}))}><Eraser size={15} /></Tb>
        {sep("s3")}
        <Tb on={active.align === "left"} label={t("Align left")} run={() => styleSel((s) => ({ ...s, align: s.align === "left" ? undefined : "left" }))}><AlignLeft size={15} /></Tb>
        <Tb on={active.align === "center"} label={t("Centre")} run={() => styleSel((s) => ({ ...s, align: s.align === "center" ? undefined : "center" }))}><AlignCenter size={15} /></Tb>
        <Tb on={active.align === "right"} label={t("Align right")} run={() => styleSel((s) => ({ ...s, align: s.align === "right" ? undefined : "right" }))}><AlignRight size={15} /></Tb>
        <Tb on={!!active.wrap} label={t("Wrap text")} run={() => toggle("wrap")}><WrapText size={15} /></Tb>
        <Tb on={!!active.border} label={t("Borders")} run={() => toggle("border")}><Grid2x2 size={15} /></Tb>
        <Tb on={!!inMerge} label={inMerge ? t("Unmerge cells") : t("Merge and centre")} run={mergeSel}><TableCellsMerge size={15} /></Tb>
        {sep("s4")}
        <select aria-label={t("Sum")} title={t("Sum, average, count…")} className="field h-8 w-[5.5rem] shrink-0 px-2 py-0 text-[13px]" value="" onChange={(e) => { if (e.target.value) autoSum(e.target.value); }}><option value="">{t("Σ Sum…")}</option>{([["SUM", N_("Sum")], ["AVERAGE", N_("Average")], ["COUNT", N_("Count")], ["MIN", N_("Min")], ["MAX", N_("Max")]] as const).map(([f, l]) => <option key={f} value={f}>{t(l)}</option>)}</select>
        <Tb on={false} label={t("Sort A to Z")} run={() => sort(false)}><ArrowDownAZ size={15} /></Tb>
        <Tb on={false} label={t("Sort Z to A")} run={() => sort(true)}><ArrowUpZA size={15} /></Tb>
        {sep("s5")}
        <Tb on={false} label={t("Insert row")} run={() => insDel("r", 1)}><Rows3 size={15} /></Tb>
        <Tb on={false} label={t("Insert column")} run={() => insDel("c", 1)}><Columns3 size={15} /></Tb>
        <Tb on={false} label={t("Delete row")} run={() => insDel("r", -1)}><span className="flex items-center"><Minus size={10} strokeWidth={3} /><Rows3 size={14} /></span></Tb>
        <Tb on={false} label={t("Delete column")} run={() => insDel("c", -1)}><span className="flex items-center"><Minus size={10} strokeWidth={3} /><Columns3 size={14} /></span></Tb>
        <Tb on={!!sheet.freeze} label={t("Freeze top row")} run={() => patchSheet((s) => ({ freeze: s.freeze ? undefined : 1 }))}><Snowflake size={15} /></Tb>
        {sep("s6")}
        <Tb on={panel === "chart"} label={t("Chart")} run={() => setPanel(panel === "chart" ? "" : "chart")}><ChartColumn size={15} /></Tb>
        <Tb on={panel === "find"} label={t("Find and replace")} run={() => setPanel(panel === "find" ? "" : "find")} hint="Ctrl+F"><Search size={15} /></Tb>
      </EdBar>
      <div className="sx-fx">
        <input className="sx-name" aria-label={t("Name box")} title={t("Go to a cell or range, such as B5 or A1:C10")} spellCheck={false} autoComplete="off" value={nameBox ?? selName}
          onFocus={(e) => { setNameBox(selName); const el = e.currentTarget; requestAnimationFrame(() => { if (el.ownerDocument.activeElement === el) el.select(); }); }}
          onChange={(e) => setNameBox(e.target.value)} onBlur={() => setNameBox(null)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); jump(nameBox ?? ""); setNameBox(null); focusKeys(); } else if (e.key === "Escape") { e.preventDefault(); setNameBox(null); focusKeys(); } }} />
        <button type="button" className="sx-fxb ed-hide-phone" aria-label={t("Cancel")} title={`${t("Cancel")} (Esc)`} disabled={!edit} onMouseDown={(e) => e.preventDefault()} onClick={() => { setEdit(null); focusKeys(); }}><X size={15} /></button>
        <button type="button" className="sx-fxb ed-hide-phone" aria-label={t("Enter")} title={`${t("Enter")} (Enter)`} disabled={!edit} onMouseDown={(e) => e.preventDefault()} onClick={() => finish()}><Check size={15} /></button>
        {!edit && cur.startsWith("=") && <FormulaTrace engine={engine} si={si} c={act.c} r={act.r} jump={(index,address)=>{setSi(index);jump(address);focusKeys()}}/>}
        <span className="sx-fxi" aria-hidden="true">fx</span>
        <span className="sx-fbox"><textarea ref={bar} rows={1} aria-label={t("Formula bar")} data-formula-bar className="sx-formula" value={editText} spellCheck={false} autoComplete="off"
          onFocus={() => { if (!edit) { setEditSi(si); setEdit({ c: act.c, r: act.r, text: cur, typed: false }); } }}
          onChange={(e) => setEdit({ c: edit?.c ?? act.c, r: edit?.r ?? act.r, text: e.target.value, typed: false })}
          onKeyDown={onEditKey} /></span>
      </div>
      <span id="sheet-keys" className="sr-only">{t("Arrow keys and Tab move between cells; type to fill one. To leave the grid, press Escape, then Tab.")}</span>
      <div className="ed-main">
        <div className="ed-work">
          <div ref={grid} role="application" aria-roledescription={t("spreadsheet")} aria-label={t("Spreadsheet, {name}", { name: sheet.name })} className="sx-grid absolute inset-0 overflow-auto rounded-[12px] border border-line outline-none" data-drag={dragOn || undefined}
            onKeyDown={onGridKey} onMouseDown={(e) => { if (!(e.target as HTMLElement).closest("input,textarea,select,button")) e.preventDefault(); }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onContextMenu={onContext}
            onDoubleClick={(e) => {
              const tg = e.target as HTMLElement;
              if (tg.dataset.resize) return;
              if (tg.closest(".sx-chart")) return;
              const p = cellAt(e); if (p.x >= 0 && p.y >= 0) { setEditSi(si); setEdit({ c: p.c, r: p.r, text: raw(p.c, p.r), typed: false }); focusKeys(); }
            }}
            onCopy={(e) => onCopy(e)} onCut={(e) => onCopy(e, true)} onPaste={onPaste}>
            <div style={{ width: RH + xs[nCols], height: CH + ys[nRows], position: "relative" }}>
              {/* column letters */}
              <div className="sx-head-row" style={{ width: RH + xs[nCols] }}>
                <div className="sx-corner" title={t("Choose everything")} />
                {Array.from({ length: c9 - c0 + 1 }, (_, k) => c0 + k).map((c) => (
                  <div key={c} className={`sx-colhead ${all.some((x) => c >= x.c1 && c <= x.c2) ? (all.some((x) => c >= x.c1 && c <= x.c2 && x.r1 === 0 && x.r2 >= nRows - 1) ? "on all" : "on") : ""}`} style={{ left: RH + xs[c], width: colW(c) }}>{colName(c)}<span data-resize="col" data-i={c} className="sx-rz-c" /></div>
                ))}
              </div>
              {/* the frozen top row, over what scrolls under it */}
              {sheet.freeze && view.scrolled && (
                <div className="sx-frozen" style={{ height: 0 }}>
                  <div className="sx-frow" style={{ width: RH + xs[nCols], height: rowH(0) }}>
                    <div className={`sx-rowhead ${rowOn(0)}`} style={{ height: rowH(0) }}>1</div>
                    <div style={{ position: "absolute", left: RH, top: 0 }}>
                      {Array.from({ length: c9 - c0 + 2 }, (_, k) => c0 + k).map((c) => <div key={`fv${c}`} className="sx-vl" style={{ left: xs[Math.min(c, nCols)] - 1, top: 0, height: rowH(0) }} />)}
                      {Array.from({ length: c9 - c0 + 1 }, (_, k) => cellEl(c0 + k, 0, 0))}
                    </div>
                  </div>
                </div>
              )}
              {/* row numbers, in a column that stays at the left */}
              <div className="sx-rowcol" style={{ height: ys[nRows] }}>
                {Array.from({ length: r9 - r0 + 1 }, (_, k) => r0 + k).map((r) => (
                  <div key={r} className={`sx-rowhead ${rowOn(r)}`} style={{ top: ys[r], height: rowH(r) }}>{r + 1}<span data-resize="row" data-i={r} className="sx-rz-r" /></div>
                ))}
              </div>
              <div className="sx-body" style={{ left: RH, top: CH, width: xs[nCols], height: ys[nRows] }}>
                {/* gridlines for the drawn window */}
                {Array.from({ length: c9 - c0 + 2 }, (_, k) => c0 + k).map((c) => <div key={`v${c}`} className="sx-vl" style={{ left: xs[Math.min(c, nCols)] - 1, top: ys[r0], height: ys[r9 + 1] - ys[r0] }} />)}
                {Array.from({ length: r9 - r0 + 2 }, (_, k) => r0 + k).map((r) => <div key={`h${r}`} className="sx-hl" style={{ top: ys[Math.min(r, nRows)] - 1, left: xs[c0], width: xs[c9 + 1] - xs[c0] }} />)}
                {cells}
                {flash && <div key={`f${flash.k}`} className="sx-flash" style={{ left: xs[flash.b.c1], top: ys[Math.min(flash.b.r1, nRows)], width: xs[Math.min(flash.b.c2 + 1, nCols)] - xs[flash.b.c1], height: ys[Math.min(flash.b.r2 + 1, nRows)] - ys[Math.min(flash.b.r1, nRows)] }} onAnimationEnd={() => setFlash(null)} />}
                {more.map((x, i) => <div key={`m${i}`} className="sx-range sx-more" style={{ transform: `translate(${xs[x.c1] - 1}px, ${ys[Math.min(x.r1, nRows)] - 1}px)`, width: xs[Math.min(x.c2 + 1, nCols)] - xs[x.c1] + 1, height: ys[Math.min(x.r2 + 1, nRows)] - ys[Math.min(x.r1, nRows)] + 1 }} />)}
                <div className="sx-range" data-one={(one && !many) || undefined} style={{ transform: `translate(${selBox.left - 1}px, ${selBox.top - 1}px)`, width: selBox.width + 1, height: selBox.height + 1 }}>
                  {!edit && !chartOn && !many && b.r2 < nRows && b.c2 < nCols && <span data-fill="1" className="sx-handle" title={t("Drag to fill")} />}
                </div>
                <div className="sx-active" style={{ transform: `translate(${actBox.left - 1}px, ${actBox.top - 1}px)`, width: actBox.width + 1, height: actBox.height + 1, opacity: chartOn ? 0 : 1 }} />
                {ants && ants.si === si && <div className="sx-ants" style={{ left: xs[ants.b.c1], top: ys[Math.min(ants.b.r1, nRows)], width: xs[Math.min(ants.b.c2 + 1, nCols)] - xs[ants.b.c1], height: ys[Math.min(ants.b.r2 + 1, nRows)] - ys[Math.min(ants.b.r1, nRows)] }} />}
                {fb && <div className="sx-fillto" style={{ left: xs[fb.c1], top: ys[fb.r1], width: xs[fb.c2 + 1] - xs[fb.c1], height: ys[fb.r2 + 1] - ys[fb.r1] }} />}
                {guide && (guide.kind === "col"
                  ? <><div className="sx-guide" style={{ left: guide.at - 1, top: guide.y - CH, width: 2, height: view.h + CH }} /><div className="sx-badge" style={{ left: guide.at + 6, top: guide.y + 4 }}>{guide.label}</div></>
                  : <><div className="sx-guide" style={{ top: guide.at - 1, left: guide.x - RH, height: 2, width: view.w + RH }} /><div className="sx-badge" style={{ top: guide.at + 6, left: guide.x + 4 }}>{guide.label}</div></>)}
                {charts.map((ch) => (
                  <div key={ch.id} className="sx-chart" data-on={chartOn === ch.id || undefined} role="img" aria-label={t("Chart of {range}", { range: ch.range })} style={{ left: ch.x, top: ch.y, width: ch.w, height: ch.h }}
                    onPointerDown={(e) => chartDown(e, ch, "move")} onPointerMove={chartMove} onPointerUp={chartUp} onPointerCancel={chartUp}>
                    <div className="sx-chart-svg" dangerouslySetInnerHTML={{ __html: chartSvg(si, ch) }} />
                    {chartOn === ch.id && (
                      <>
                        <span className="sx-chart-h" onPointerDown={(e) => chartDown(e, ch, "size")} />
                        <div className="sx-chart-bar" style={ch.y < 48 ? { top: ch.h + 8 } : undefined} onPointerDown={(e) => e.stopPropagation()}>
                          <select aria-label={t("Chart type")} className="field px-2 py-0" value={ch.kind} onChange={(e) => patchSheet((sh) => ({ charts: (sh.charts ?? []).map((c) => (c.id === ch.id ? { ...c, kind: e.target.value } : c)) }))}>{CHARTS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
                          <button type="button" className="icon-btn h-7 w-7" aria-label={t("Download chart")} title={t("Download chart (SVG)")} onClick={() => setOut({ svg: chartSvg(si, ch), name: `${name || t("Chart")}.svg` })}><Download size={14} /></button>
                          <button type="button" className="icon-btn h-7 w-7" aria-label={t("Delete chart")} title={`${t("Delete chart")} (Del)`} onClick={() => { patchSheet((sh) => ({ charts: (sh.charts ?? []).filter((c) => c.id !== ch.id) })); setChartOn(null); focusKeys(); }}><Trash2 size={14} /></button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
                {(() => {
                  const on = !!edit && editSi === si, c = on ? edit!.c : act.c, r = on ? edit!.r : Math.min(act.r, nRows - 1), typed = on ? edit!.text : "";
                  const s = on ? sheet.cells[addr(c, r)]?.s : undefined;
                  const w = on ? Math.min(Math.max(colW(c), Math.ceil(textW(typed, s)) + 14), Math.max(colW(c), xs[nCols] - xs[c])) : colW(c);
                  // A text area (Alt+Enter puts a line break in), its text on the cell's baseline: bottom-aligned, as the cell draws it.
                  const lines = on ? typed.split("\n").length : 1, lh = (s?.size ?? 11) * (4 / 3) * 1.2;
                  const h = Math.max(rowH(r), Math.ceil(lines * lh + 7)), pad = Math.max(0, h - 4 - lines * lh);
                  return <textarea ref={input} rows={1} aria-label={on ? t("Edit {cell}", { cell: addr(c, r) }) : `${addr(c, r)} ${shown(c, r).text}`.trim()} className={`sx-input ${on ? "" : "idle"}`} aria-describedby="sheet-keys" value={typed} spellCheck={false} autoComplete="off" autoCapitalize="off"
                    style={{ left: xs[c] - 1, top: ys[r] - 1, width: w + 1, height: h + 1, paddingTop: pad, ...(on && s ? { fontWeight: s.b ? 700 : undefined, fontStyle: s.i ? "italic" : undefined, fontSize: s.size ? `${s.size}pt` : undefined, fontFamily: s.font ? `"${s.font}", Carlito, Arial, sans-serif` : undefined, color: ink(s, null), textDecoration: [s.u && "underline", s.s && "line-through"].filter(Boolean).join(" ") || undefined, background: s.fill, textAlign: s.align } : {}) }}
                    onChange={(e) => { if (edit) setEdit({ ...edit, text: e.target.value }); else { setEditSi(si); setEdit({ c: act.c, r: act.r, text: e.target.value, typed: true }); setChartOn(null); } }}
                    onKeyDown={onEditKey} onBlur={(e) => { if (edit && (!e.relatedTarget || !(e.relatedTarget as HTMLElement).closest?.("[data-formula-bar],.sx-sugg"))) finish(); }} />;
                })()}
                {edit && sugg.length > 0 && editSi === si && (
                  <div className="sx-sugg" role="listbox" aria-label={t("Functions")} style={{ left: xs[edit.c], top: ys[edit.r] + rowH(edit.r) + 4 }}>
                    {sugg.map((f, i) => <button key={f} type="button" role="option" aria-selected={i === 0} tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); pick(f); }}>{f}</button>)}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
        <Pop open={panel === "new"} title={t("Start from")} onClose={() => setPanel("")}>
          <div className="grid gap-2">
            {TEMPLATES.map(([k, n, make]) => <button key={k} type="button" className="btn h-9 justify-start" onClick={() => { start(make(), k === "blank" ? t("Workbook") : t(n)); setPanel(""); }}>{t(n)}</button>)}
          </div>
        </Pop>
        <Pop open={panel === "find"} title={t("Find and replace")} onClose={() => { setPanel(""); focusKeys(); }}>
          <input className="field h-9" aria-label={t("Find")} placeholder={t("Find")} value={find.q} onChange={(e) => setFind({ ...find, q: e.target.value, n: -1, replaced: false })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); findNext(); } }} autoFocus />
          <input className="field h-9" aria-label={t("Replace with")} placeholder={t("Replace with")} value={find.r} disabled={find.mode === "shown"} onChange={(e) => setFind({ ...find, r: e.target.value })} />
          <label className="grid min-w-0 gap-1 text-[13px]">{t("Search in")}
            <select className="field h-9 min-w-0 w-full" value={find.mode} onChange={(e) => setFind({ ...find, mode: e.target.value as typeof find.mode, n: -1, replaced: false })}>
              <option value="contents">{t("Cell contents (exclude formulas)")}</option>
              <option value="formulas">{t("Cell contents (include formulas)")}</option>
              <option value="shown">{t("Displayed values (find only)")}</option>
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={find.matchCase} onChange={(e) => setFind({ ...find, matchCase: e.target.checked, n: -1, replaced: false })} />{t("Match case")}</label>
          <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={find.whole} onChange={(e) => setFind({ ...find, whole: e.target.checked, n: -1, replaced: false })} />{t("Match entire cell contents")}</label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn h-9" disabled={!find.q} onClick={findNext}><Search size={15} />{t("Next")}</button>
            <button type="button" className="btn h-9" disabled={!find.q || find.mode === "shown"} onClick={replaceAll}>{t("Replace all")}</button>
            <span className="text-[13px] text-muted" aria-live="polite">{find.n < 0 ? "" : find.replaced ? t("{n} replaced", { n: find.n }) : t("{n} found", { n: find.n })}</span>
          </div>
        </Pop>
        <Pop open={panel === "chart"} title={t("Insert chart")} onClose={() => setPanel("")}>
          <span className="text-[13px] text-muted">{one ? t("Choose the cells to chart first: labels in the first column, numbers beside them.") : t("Chart {range} as", { range: selName })}</span>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t("Chart type")}>
            {CHARTS.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={chartKind === k} className={`btn h-9 justify-center px-2 text-[13px] ${chartKind === k ? "!border-[var(--brand)] font-semibold" : ""}`} onClick={() => setChartKind(k)}>{t(l)}</button>)}
          </div>
          <button type="button" className="btn btn-primary h-9" disabled={one} onClick={() => void insertChart()}><ChartColumn size={15} />{t("Insert chart")}</button>
        </Pop>
        <Saved out={out} err={err} busy={busy} tool={tool} onClose={() => { setOut(null); setErr(""); }} />
      </div>
      <div className="ed-foot">
        {/* Only the sheet tabs in the tablist; add and the totals sit beside it. */}
        <button type="button" className="icon-btn h-8 w-8 shrink-0" aria-label={t("Add sheet")} title={t("Add sheet")} onClick={addSheet}><Plus size={15} /></button>
        <div className="sx-tabs" role="tablist" aria-label={t("Sheets")}>
          {book.sheets.map((s, i) => rename === i ? (
            <input key={`r${i}`} autoFocus aria-label={t("Sheet name")} defaultValue={s.name} className="sx-tab-edit" onFocus={(e) => e.currentTarget.select()} onBlur={(e) => renameSheet(i, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") renameSheet(i, e.currentTarget.value); if (e.key === "Escape") { setRename(null); focusKeys(); } }} />
          ) : (
            <button key={s.name} type="button" role="tab" aria-selected={i === si} className="sx-tab sx-tab-new" data-dragging={tabMove?.i === i || undefined} style={tabMove ? { transform: `translateX(${tabShift(i)}px)` } : undefined}
              onPointerDown={(e) => tabDown(e, i)} onPointerMove={tabMoveTo} onPointerUp={tabUp} onPointerCancel={tabUp}
              onClick={() => { if (!tabDrag.current?.moved && i !== si) showSheet(i); }} onDoubleClick={() => setRename(i)}
              onContextMenu={(e) => { e.preventDefault(); setMenu({ kind: "tab", i, at: { x: e.clientX, y: e.clientY } }); }}
              title={t("Double-click to rename; drag to move")}>{s.name}</button>
          ))}
        </div>
        <span className="flex-1" />
        <span className="tabular shrink-0 text-[13px] text-muted" aria-live="polite">{agg ? (agg.avg !== null ? t("Average {avg} · Sum {sum} · Count {n}", { avg: aggNum(agg.avg), sum: aggNum(agg.sum), n: agg.n }) : t("Count {n}", { n: agg.n })) : ""}</span>
      </div>
      <Menu at={menu?.at ?? null} label={menu?.kind === "tab" ? t("Sheet") : t("Cells")} items={menuItems} onClose={() => setMenu(null)} />
    </div>
  );
}
