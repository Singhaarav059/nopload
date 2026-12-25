"use client";

import { colorKey } from "@/lib/colors";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  MousePointer2, Type, Square, Minus, Undo2, Redo2, Trash2,
  ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Shrink, MoveHorizontal, Signature as SignatureIcon, CalendarDays, Search, ScanEye, Crop as CropIcon,
  TextCursorInput, SquareCheck, Copy, Bold, Stamp, UserRound, Crosshair, CircleDot, SquareChevronDown, List, PenLine,
  BringToFront, SendToBack, Loader2, ShieldCheck, Check, X, SlidersHorizontal,
} from "lucide-react";
import { useI18n } from "../I18n";
import { SignaturePad, type SignatureImage } from "./SignaturePad";
import { DetectPanel, FIELD_LABELS, FieldInput, MergePanel, FieldPreview, FieldSettings, SuggestionBox, fieldShape, fieldSize, newField } from "./FormFields";
import type { Suggestion } from "@/lib/pdf/formsdetect";
import { CertificateSign, prepareCertificate, type CertChoice } from "./CertificateSign";
import { thumbUrl, pageSizes, docFor } from "@/lib/pdf/thumbs";
import type { EditorItem, FieldInfo, FracRect } from "@/lib/pdf/edit";
import { AutofillPanel } from "./AutofillPanel";
import type { PresetName } from "@/lib/pdf/security";
import type { PageText } from "@/lib/pdf/text";
import { moveLayer } from "@/lib/pdf/layers";
import { abortable, closePdf, openPdf, parseRanges, renderPage, yieldToPage, type Output, type Progress } from "@/lib/pdf/common";
import { cropInkBounds, enclosingCrop } from "@/lib/pdf/crop-ink";
import { forFile, PdfError } from "@/lib/pdf/errors";
import { isFieldKind, type FieldKind } from "@/lib/pdf/formsmeta";
import type { MergeTable } from "@/lib/pdf/forms";
import type { ToolId } from "@/lib/tools";
import { setEditorSource, type EditorSnapshot } from "@/lib/session";

// Edit PDF has its own editor (src/components/pdfedit); this one serves Sign, PDF Forms, Redact and Crop.
type EdTool = "select" | "text" | "line" | "redact" | "crop" | FieldKind | "place" | "check" | "cross";
// Placed with a click at a fixed size (points): a mark.
const POINT_SIZES: Partial<Record<EdTool, [number, number]>> = { check: [14, 14], cross: [14, 14] };
type Size = { w: number; h: number };
// Marks from a search keep the text matched, the search they came from (and
// its pattern, to run it again on the result) and how many boxes that text
// got in it, so the run can tell which texts are fully marked. `quad` turns
// the box with slanted text: its corners in fractions of `rect` (security.ts).
type Mark = { id: string; page: number; rect: FracRect; quad?: [number, number][]; term?: string; search?: string; pattern?: RegExp; preset?: PresetName; of?: number };

const COLORS = ["#111827", "#d33f6a", "#2f6fed", "#12a37f", "#e2662b", "#7b4fe0", "#ffffff"];
const uid = () => crypto.randomUUID();
const PRESET_NAMES = ["emails", "phones", "numbers", "cards", "ibans", "aadhaar", "pan", "ssn", "dates"] as const satisfies readonly PresetName[];
// How an item on the page is announced.
const ITEM_LABELS: Record<EditorItem["kind"], string> = {
  text: "ed.text", image: "ed.image", rect: "ed.rect", ellipse: "ed.ellipse", line: "ed.line", path: "ed.draw",
  highlight: "ed.highlight", whiteout: "ed.whiteout", erase: "ed.erase", arrow: "ed.arrow", underline: "ed.underline", strike: "ed.strike",
  note: "ed.note", link: "ed.link", stamp: "ed.stampText", check: "ed.check", cross: "ed.cross", textEdit: "ed.editText", paraEdit: "ed.editText", objEdit: "ed.object", scanEdit: "ed.editText", ...FIELD_LABELS,
};
// Pages a signature can be copied to.
const PLACEMENTS = ["all", "allButLast", "last", "custom"] as const;
// Zoom steps: quarters up to 300 %, halves to 800 %; down to 10 % (a "whole page" fit can land between steps).
const ZOOMS = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.5, 4, 4.5, 5, 6, 7, 8];
const zoomStep = (z: number, dir: 1 | -1) => (dir > 0 ? ZOOMS.find((v) => v > z + 1e-6) ?? 8 : [...ZOOMS].reverse().find((v) => v < z - 1e-6) ?? 0.1);
type Placement = (typeof PLACEMENTS)[number];
const DATE_FORMATS = ["locale", "long", "iso", "dmy", "mdy"] as const;
type DateFormat = (typeof DATE_FORMATS)[number];

// The editor's text fonts, as the page preview shows them (the PDF embeds the real ones).
const FONT_CSS: Record<string, string> = {
  helvetica: "Helvetica, Arial, sans-serif",
  arimo: "Arimo, Arial, Helvetica, sans-serif",
  tinos: "Tinos, 'Times New Roman', Times, serif",
  cousine: "Cousine, 'Courier New', Courier, monospace",
  noto: "'Noto Sans', system-ui, sans-serif",
};

export function formatDate(d: Date, format: DateFormat, locale: string) {
  const two = (n: number) => String(n).padStart(2, "0");
  const [y, m, day] = [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())];
  if (format === "iso") return `${y}-${m}-${day}`;
  if (format === "dmy") return `${day}/${m}/${y}`;
  if (format === "mdy") return `${m}/${day}/${y}`;
  // Without the invisible direction marks some locales add (Arabic: "18\u200f/10\u200f/2026"),
  // which have no glyph: a numeric date stays real text in reading order, not a picture.
  return d.toLocaleDateString(locale, format === "long" ? { day: "numeric", month: "long", year: "numeric" } : undefined).replace(/[\u200e\u200f\u061c\u2066-\u2069]/g, "");
}

// The zero-based pages a placement covers, in order; empty when none match.
export function placementPages(placement: Placement, custom: string, total: number) {
  const all = Array.from({ length: total }, (_, i) => i);
  if (placement === "all") return all;
  if (placement === "allButLast") return all.slice(0, -1);
  if (placement === "last") return all.slice(-1);
  return [...new Set(parseRanges(custom, total).flat())].sort((a, b) => a - b);
}

// Puts `item` on exactly `pages`: it stays where it is if its page is one of
// them, otherwise it moves to the first; the other pages get copies.
export function placeOnPages<T extends { id: string; page: number }>(list: T[], item: T, pages: number[], newId: () => string): T[] {
  if (!pages.length) return list;
  const home = pages.includes(item.page) ? item.page : pages[0];
  return [
    ...list.map((i) => (i.id === item.id ? { ...i, page: home } : i)),
    ...pages.filter((p) => p !== home).map((p) => ({ ...item, id: newId(), page: p })),
  ];
}

function useHistory<T>(initial: T) {
  const [stack, setStack] = useState<{ past: T[]; now: T; future: T[] }>({ past: [], now: initial, future: [] });
  const set = useCallback((next: T | ((v: T) => T), record = true) => {
    setStack((s) => {
      const value = typeof next === "function" ? (next as (v: T) => T)(s.now) : next;
      return record ? { past: [...s.past.slice(-80), s.now], now: value, future: [] } : { ...s, now: value };
    });
  }, []);
  const undo = useCallback(() => setStack((s) => (s.past.length ? { past: s.past.slice(0, -1), now: s.past[s.past.length - 1], future: [s.now, ...s.future] } : s)), []);
  const redo = useCallback(() => setStack((s) => (s.future.length ? { past: [...s.past, s.now], now: s.future[0], future: s.future.slice(1) } : s)), []);
  return { value: stack.now, set, undo, redo, canUndo: stack.past.length > 0, canRedo: stack.future.length > 0 };
}

// Loads what saving loads, ahead of use (src/lib/offline.ts).
export const prepareEditor = (toolId: ToolId) =>
  Promise.all([import("@/lib/pdf/edit"), toolId === "redact" ? import("@/lib/pdf/security").then((s) => s.prepare()) : null, toolId === "sign" ? prepareCertificate() : null]);

// `others`: more files for a batch (crop, redact), which get the same crop box
// or the same searches as `file`, the one on the canvas.
export function Editor({
  toolId, file, others = [], options, actionLabel, onRun, onError, resume, onCancel,
}: {
  toolId: ToolId; file: File; others?: File[]; options: Record<string, unknown>; actionLabel: string;
  // Leaves the editor without saving: back to where the file came from.
  onCancel?: () => void;
  // Changes kept from before a change of language (src/lib/session.ts).
  resume?: EditorSnapshot | null;
  onRun: (job: (p: Progress) => Promise<Output[]>) => void;
  // The file can't be opened (not a PDF, damaged, password-protected).
  onError: (e: unknown) => void;
}) {
  const { t, locale } = useI18n();
  const [sizes, setSizes] = useState<Size[]>([]);
  const [sizeDraft, setSizeDraft] = useState<string | null>(null);
  const [page, setPage] = useState(resume?.page ?? 0);
  // 1 is the page's width in the panel; 10 % to 800 %.
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(zoom);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  const [fit, setFit] = useState(640);
  const [rendered, setRendered] = useState<{ key: string; url: string; page: number } | null>(null);
  const items = useHistory<EditorItem[]>((resume?.items as EditorItem[]) ?? []);
  const marks = useHistory<Mark[]>((resume?.marks as Mark[]) ?? []);
  // What has changed, for a change of language to keep, and for leaving to warn about.
  useEffect(() => {
    setEditorSource(() => ({ items: items.value, marks: marks.value, page }));
    return () => setEditorSource(null);
  }, [items.value, marks.value, page]);
  const [crops, setCrops] = useState<Map<number, FracRect>>(new Map());
  const [autoCropping, setAutoCropping] = useState(false);
  const [autoCropProgress, setAutoCropProgress] = useState<{ n: number; total: number } | null>(null);
  const cropScan = useRef<AbortController | null>(null);
  useEffect(() => () => cropScan.current?.abort(), [file]);
  const stopCropScan = () => {
    if (!cropScan.current) return;
    cropScan.current.abort();
    cropScan.current = null;
    setAutoCropping(false);
    setAutoCropProgress(null);
  };
  const [tool, setTool] = useState<EdTool>(toolId === "redact" ? "redact" : toolId === "crop" ? "crop" : toolId === "sign" ? "place" : "select");
  const [sel, setSel] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  // Keys typed between the click that makes a text box and the moment its
  // box takes focus (a fast typist, a busy page): kept here, then typed in.
  const early = useRef<{ id: string; text: string; at: number } | null>(null);
  // Only while that box is the one being edited, and for a few seconds at most.
  useEffect(() => {
    if (early.current && early.current.id !== editing) early.current = null;
  }, [editing]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (early.current && e.timeStamp - early.current.at > 3000) early.current = null;
      const b = early.current;
      if (!b || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || document.activeElement instanceof HTMLTextAreaElement) return;
      if (e.key.length === 1) b.text += e.key;
      else if (e.key === "Enter") b.text += "\n";
      else if (e.key === "Backspace") b.text = b.text.slice(0, -1);
      else return;
      // Not a shortcut, nor a press of the button that still has focus.
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  const [style, setStyle] = useState({ color: "#111827", stroke: 2, font: "helvetica", fontSize: 16, bold: false });
  const [pad, setPad] = useState<null | "signature" | "initials" | "stamp">(null);
  const [signer, setSigner] = useState(() => {
    try {
      return localStorage.getItem("sign-name") ?? "";
    } catch {
      return "";
    }
  });
  const [dateFormat, setDateFormat] = useState<DateFormat>("locale");
  const [placement, setPlacement] = useState<Placement>("all");
  const [customPages, setCustomPages] = useState("");
  // An item to focus once it renders (placed with the keyboard).
  const focusItem = useRef<string | null>(null);
  const [stamp, setStamp] = useState<{ image?: SignatureImage; text?: string } | null>(null);
  const [cert, setCert] = useState<CertChoice | null>(null);
  // Mail merge: the CSV loaded for the forms tool, and the column that names each copy.
  const [merge, setMerge] = useState<MergeTable | null>(null);
  const [mergeName, setMergeName] = useState("");
  const [fields, setFields] = useState<FieldInfo[]>([]);
  const [values, setValues] = useState<Record<string, string | boolean | string[]>>({});
  // Fields just filled from the autofill profile, highlighted until edited (P3-07).
  const [autofilled, setAutofilled] = useState<Set<string>>(new Set());
  const edited = (name: string) => autofilled.has(name) && setAutofilled((s) => { const n = new Set(s); n.delete(name); return n; });
  // Fields found on a flat form, waiting to be accepted or rejected.
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [detected, setDetected] = useState<null | "busy" | number>(null);
  const [query, setQuery] = useState("");
  // Redact: whole pages to black out, typed as ranges ("1-3, 5").
  const [wholePages, setWholePages] = useState("");
  const [found, setFound] = useState<number | null>(null);
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  // The search is a regular expression; `badPattern` says it couldn't be read.
  const [regex, setRegex] = useState(false);
  const [badPattern, setBadPattern] = useState(false);
  // Redact: the file's text for searching, scans read with OCR first (security.ts
  // searchable()), for the OCR languages it was read with.
  const [readable, setReadable] = useState<{ lang: string; file: File; pages: PageText[]; scanned: number[] } | "busy" | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  useOneScreen(shell);
  // On a phone: the panel's sheet is up.
  const [sheet, setSheet] = useState(false);
  const drag = useRef<null | { kind: "new" | "move" | "resize" | "crop-move" | "crop-resize"; id?: string; x0: number; y0: number; orig?: FracRect; handle?: string; slop?: number; sx?: number; sy?: number }>(null);
  // A finger down on the page that may be a tap (not a scroll), and where.
  const tap = useRef<{ x: number; y: number } | null>(null);
  const lastTap = useRef<{ x: number; y: number; at: number } | null>(null);
  // Where a zoom keeps its spot: that point of the page (fractions) at that point of the screen.
  const anchor = useRef<{ fx: number; fy: number; cx: number; cy: number } | null>(null);
  // The latest handler, without reloading the file when it changes.
  const failed = useRef(onError);
  useEffect(() => {
    failed.current = onError;
  });

  useEffect(() => {
    pageSizes(file).then((s) => {
      // A PDF with no pages: say so, as the other tools do, instead of an empty board.
      if (!s.length) throw new PdfError("no_pages", file.name);
      setSizes(s);
    }).catch((e) => {
      setSizes([]);
      failed.current(e);
    });
    if (toolId === "forms") {
      import("@/lib/pdf/edit").then(({ readFields }) => readFields(file)).then((f) => {
        setFields(f);
        setValues(Object.fromEntries(f.map((x) => [x.name, x.value])));
      }).catch(() => setFields([]));
    }
  }, [file, toolId]);

  // Fit the page to the available width.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFit(Math.max(260, Math.min(900, el.clientWidth - (innerWidth < 640 ? 16 : 32)))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const size = sizes[page];
  const width = Math.round(fit * zoom);
  const height = size ? Math.round((width * size.h) / size.w) : Math.round(width * 1.414);
  const ptToPx = size ? width / size.w : 1;

  // At a new zoom the page drawn at the old size stays, stretched, until the new one is ready.
  const original = rendered?.page === page ? rendered.url : null;
  useEffect(() => {
    let live = true;
    thumbUrl(file, page, width).then((r) => live && setRendered({ key: `${page}:${width}`, url: r.url, page })).catch(() => {});
    return () => {
      live = false;
    };
  }, [file, page, width]);

  const pageItems = items.value.filter((i) => i.page === page);
  const pageMarks = marks.value.filter((m) => m.page === page);
  // The chosen box colour (80% opaque, so the page shows through while marking) and a readable text colour.
  const fill = /^#[0-9a-f]{6}$/i.test(String(options.redactFill ?? "")) ? String(options.redactFill) : "#000000";
  const lum = [1, 3, 5].map((k) => parseInt(fill.slice(k, k + 2), 16) / 255).reduce((a, v, k) => a + v * [0.2126, 0.7152, 0.0722][k], 0);
  const boxLook = { backgroundColor: `${fill}cc`, color: lum > 0.5 ? "#000" : "#fff" };
  const selected = items.value.find((i) => i.id === sel) ?? null;
  const cropRect = crops.get(options.cropScope === "current" ? page : -1) ?? null;

  const frac = (e: { clientX: number; clientY: number }) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  const patch = (id: string, p: Partial<EditorItem>, record = true) => items.set((list) => list.map((i) => (i.id === id ? { ...i, ...p } : i)), record);

  const placeImage = (img: SignatureImage, x: number, y: number, kind: "image" = "image") => {
    const w = img.ratio > 1 ? 0.14 : 0.26;
    const h = (w * img.ratio * (size?.w ?? 1)) / (size?.h ?? 1.414);
    const it: EditorItem = { id: uid(), page, kind, x: Math.max(0, x - w / 2), y: Math.max(0, y - h / 2), w, h, image: img.url };
    items.set((l) => [...l, it]);
    setSel(it.id);
    return it.id;
  };

  // Drops what's waiting to be placed (a signature, stamp, date or name)
  // with its centre at x, y. Returns the new item's id.
  const placePending = (x: number, y: number) => {
    let id: string | null = null;
    if (tool === "place" && stamp) {
      if (stamp.image) id = placeImage(stamp.image, x, y);
      else if (stamp.text) {
        const fs = style.fontSize;
        // About the text's size on the page, as fractions of it.
        const h = size ? (fs * 1.25) / size.h : 0.03;
        const w = size ? Math.min(0.9, (stamp.text.length * fs * 0.55) / size.w) : 0.2;
        const it: EditorItem = { id: uid(), page, kind: "text", x: Math.max(0, x - w / 2), y: Math.max(0, y - h / 2), w, h, text: stamp.text, fontSize: fs, color: style.color };
        items.set((l) => [...l, it]);
        setSel(it.id);
        id = it.id;
      }
      setStamp(null);
      setTool("select");
    }
    return id;
  };
  const pending = tool === "place" && stamp;

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    tap.current = null;
    // A finger on the page with nothing to draw scrolls it: a tap (not a
    // scroll, which the browser takes over) clears the selection when lifted.
    if (e.pointerType === "touch" && (tool === "select" || (tool === "place" && !pending))) {
      tap.current = { x: e.clientX, y: e.clientY };
      return;
    }
    // Stops the browser moving focus to the page on mousedown, which would
    // immediately blur a text box created by this same press.
    e.preventDefault();
    const p = frac(e);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (pending) {
      placePending(p.x, p.y);
      return;
    }
    if (tool === "text") {
      const it: EditorItem = { id: uid(), page, kind: "text", x: p.x, y: p.y, w: 0.25, h: 0.04, text: "", fontSize: style.fontSize, color: style.color, bold: style.bold, font: style.font };
      items.set((l) => [...l, it]);
      early.current = { id: it.id, text: "", at: e.timeStamp };
      setSel(it.id);
      setEditing(it.id);
      setTool("select");
      return;
    }
    if (tool === "select" || tool === "place") {
      setSel(null);
      setEditing(null);
      return;
    }
    const fixed = POINT_SIZES[tool];
    if (fixed) {
      const [pw, ph] = fixed;
      const w = pw / (size?.w ?? 612), h = ph / (size?.h ?? 792);
      const it: EditorItem = {
        id: uid(), page, kind: tool as EditorItem["kind"], x: Math.max(0, Math.min(1 - w, p.x - w / 2)), y: Math.max(0, Math.min(1 - h, p.y - h / 2)), w, h,
        color: tool === "check" ? "#12a37f" : tool === "cross" ? "#d33f6a" : style.color,
      };
      items.set((l) => [...l, it]);
      setSel(it.id);
      // Marks keep the tool for the next one.
      return;
    }
    if (tool === "crop") {
      stopCropScan();
      drag.current = { kind: "new", x0: p.x, y0: p.y };
      setCrops((m) => new Map(m).set(options.cropScope === "current" ? page : -1, { x: p.x, y: p.y, w: 0, h: 0 }));
      return;
    }
    if (tool === "redact") {
      const id = uid();
      marks.set((l) => [...l, { id, page, rect: { x: p.x, y: p.y, w: 0, h: 0 } }]);
      drag.current = { kind: "new", id, x0: p.x, y0: p.y };
      return;
    }
    const kind = tool as EditorItem["kind"];
    const it: EditorItem = {
      id: uid(), page, kind, x: p.x, y: p.y, w: 0, h: 0,
      color: style.color, fill: null, stroke: style.stroke,
      points: tool === "line" ? [[p.x, p.y], [p.x, p.y]] : undefined,
      ...(isFieldKind(kind) ? newField(kind, items.value.filter((i) => i.kind === kind).length, t) : {}),
    };
    items.set((l) => [...l, it]);
    // A stroke being drawn isn't selected: no frame grows around it as the pen moves.
    setSel(kind === "line" ? null : it.id);
    drag.current = { kind: "new", id: it.id, x0: p.x, y0: p.y };
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = frac(e);
    const box = { x: Math.min(d.x0, p.x), y: Math.min(d.y0, p.y), w: Math.abs(p.x - d.x0), h: Math.abs(p.y - d.y0) };
    if (tool === "crop" && d.kind === "new") {
      setCrops((m) => new Map(m).set(options.cropScope === "current" ? page : -1, box));
      return;
    }
    if (d.kind === "crop-move" || d.kind === "crop-resize") {
      const o = d.orig!;
      const dx = p.x - d.x0, dy = p.y - d.y0;
      const key = options.cropScope === "current" ? page : -1;
      const next = d.kind === "crop-move"
        ? { ...o, x: Math.min(1 - o.w, Math.max(0, o.x + dx)), y: Math.min(1 - o.h, Math.max(0, o.y + dy)) }
        : resizeRect(o, d.handle!, dx, dy);
      setCrops((m) => new Map(m).set(key, next));
      return;
    }
    if (tool === "redact" && d.kind === "new") {
      marks.set((l) => l.map((m) => (m.id === d.id ? { ...m, rect: box } : m)), false);
      return;
    }
    if (d.kind === "new" && d.id) {
      const it = items.value.find((i) => i.id === d.id);
      if (!it) return;
      if (it.kind === "line") patch(d.id, { points: [[d.x0, d.y0], [p.x, p.y]], ...box }, false);
      else patch(d.id, box, false);
      return;
    }
    if ((d.kind === "move" || d.kind === "resize") && d.id && d.orig) {
      // A press that barely moves is a tap: the item stays where it was.
      if (d.slop) {
        if (Math.hypot(e.clientX - d.sx!, e.clientY - d.sy!) < d.slop) return;
        d.slop = 0;
      }
      const dx = p.x - d.x0, dy = p.y - d.y0;
      const it = items.value.find((i) => i.id === d.id);
      if (!it) return;
      if (d.kind === "move") {
        const nx = Math.min(1 - d.orig.w, Math.max(0, d.orig.x + dx));
        const ny = Math.min(1 - d.orig.h, Math.max(0, d.orig.y + dy));
        const shift = { x: nx - it.x, y: ny - it.y };
        patch(d.id, { x: nx, y: ny, points: it.points?.map(([a, b]) => [a + shift.x, b + shift.y] as [number, number]) }, false);
      } else {
        const r = resizeRect(d.orig, "se", dx, dy);
        // Images and signatures keep their aspect ratio.
        if (it.kind === "image") r.h = d.orig.h * (r.w / d.orig.w);
        patch(d.id, r, false);
      }
    }
  };

  const onUp = (e?: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    const t0 = tap.current;
    tap.current = null;
    if (t0 && e && Math.hypot(e.clientX - t0.x, e.clientY - t0.y) < 10) {
      setSel(null);
      setEditing(null);
      // A second tap close by: zoom in there, or back out to the page's width.
      const last = lastTap.current;
      lastTap.current = { x: e.clientX, y: e.clientY, at: e.timeStamp };
      const r = stage.current?.getBoundingClientRect();
      if (r && last && e.timeStamp - last.at < 320 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 30) {
        lastTap.current = null;
        anchor.current = { fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height, cx: e.clientX, cy: e.clientY };
        setZoom(zoom > 1.2 ? 1 : 2.5);
      }
    }
    if (!d) return;
    if (tool === "redact" && d.id) {
      marks.set((l) => l.filter((m) => m.rect.w > 0.004 && m.rect.h > 0.004), false);
      return;
    }
    if (d.kind === "new" && d.id) {
      const it = items.value.find((i) => i.id === d.id);
      if (!it) return;
      // A click without a drag: a line isn't made at all, so a stray click changes nothing.
      if (it.kind === "line" && it.w < 0.01 && it.h < 0.006) {
        items.set((l) => l.filter((x) => x.id !== it.id), false);
        setSel(null);
        return;
      }
      // A click without a drag drops a default-sized box.
      if (it.kind !== "line" && (it.w < 0.01 || it.h < 0.006)) {
        const def = isFieldKind(it.kind) ? fieldSize(it, (size?.w ?? 1) / (size?.h ?? 1.414)) : { w: 0.18, h: 0.08 };
        patch(it.id, def, false);
      }
      if (it.kind === "line" && it.points) {
        const xs = it.points.map((q) => q[0]), ys = it.points.map((q) => q[1]);
        patch(it.id, { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }, false);
      }
    }
  };

  // A click on a text that is already chosen, without dragging it, is the way into it.
  const again = useRef<{ id: string; x: number; y: number } | null>(null);
  const startItemDrag = (e: React.PointerEvent, it: EditorItem, kind: "move" | "resize") => {
    if (tool !== "select" && tool !== "place") return;
    e.stopPropagation();
    if (editing === it.id && kind === "move") return;
    again.current = kind === "move" && sel === it.id && it.kind === "text" && e.pointerType !== "touch" && !e.shiftKey ? { id: it.id, x: e.clientX, y: e.clientY } : null;
    // A finger on something not yet selected selects it, nothing more: the
    // page still scrolls under it, and nothing moves by accident.
    if (e.pointerType === "touch" && kind === "move" && sel !== it.id) {
      tap.current = null;
      setSel(it.id);
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setSel(it.id);
    // Snapshot once per gesture so a whole drag undoes in one step.
    items.set((l) => [...l]);
    const p = frac(e);
    drag.current = { kind, id: it.id, x0: p.x, y0: p.y, orig: { x: it.x, y: it.y, w: it.w, h: it.h }, slop: e.pointerType === "touch" ? 8 : 3, sx: e.clientX, sy: e.clientY };
  };

  // Pinch to zoom: two fingers on a touch screen, or a trackpad pinch (which
  // browsers send as a wheel with Ctrl). Two fingers stop any stroke the
  // first one started. While the fingers move only the page's picture is
  // stretched (a transform, cheap every frame); the page is laid out and
  // drawn at the new size once, when they lift, with the spot pinched kept
  // under them.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    let pinch: { d: number; z: number; fx: number; fy: number; mx: number; my: number; s: number; cx: number; cy: number } | null = null;
    let wheelEnd: ReturnType<typeof setTimeout> | undefined;
    const gap = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const mid = (e: TouchEvent) => ({ x: (e.touches[0].clientX + e.touches[1].clientX) / 2, y: (e.touches[0].clientY + e.touches[1].clientY) / 2 });
    const clamp = (z: number) => Math.min(4, Math.max(0.5, +z.toFixed(2)));
    const begin = (x: number, y: number, d: number) => {
      const st = stage.current;
      if (!st) return null;
      const r = st.getBoundingClientRect();
      const fx = (x - r.left) / r.width, fy = (y - r.top) / r.height;
      st.style.transformOrigin = `${fx * 100}% ${fy * 100}%`;
      st.style.willChange = "transform";
      return { d, z: zoomRef.current, fx, fy, mx: x, my: y, s: 1, cx: x, cy: y };
    };
    const stretch = (p: NonNullable<typeof pinch>, s: number, x: number, y: number) => {
      p.s = clamp(p.z * s) / p.z;
      p.cx = x;
      p.cy = y;
      if (stage.current) stage.current.style.transform = `translate(${x - p.mx}px, ${y - p.my}px) scale(${p.s})`;
    };
    const finish = (p: NonNullable<typeof pinch>) => {
      const next = clamp(p.z * p.s);
      if (next === zoomRef.current) return unstretch(stage.current);
      // The transform comes off in the same frame the page is laid out at its new size (below).
      anchor.current = { fx: p.fx, fy: p.fy, cx: p.cx, cy: p.cy };
      setZoom(next);
    };
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      const d = drag.current;
      drag.current = null;
      tap.current = null;
      if (d?.kind === "new" && d.id) items.set((l) => l.filter((o) => o.id !== d.id), false);
      const m = mid(e);
      pinch = begin(m.x, m.y, gap(e));
    };
    const move = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const m = mid(e);
      stretch(pinch, gap(e) / pinch.d, m.x, m.y);
    };
    const end = (e: TouchEvent) => {
      if (!pinch || e.touches.length >= 2) return;
      const p = pinch;
      pinch = null;
      finish(p);
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      pinch ??= begin(e.clientX, e.clientY, 1);
      if (!pinch) return;
      stretch(pinch, (pinch.s * Math.exp(-e.deltaY / 200)), pinch.mx, pinch.my);
      clearTimeout(wheelEnd);
      wheelEnd = setTimeout(() => {
        const p = pinch;
        pinch = null;
        if (p) finish(p);
      }, 180);
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      clearTimeout(wheelEnd);
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
      el.removeEventListener("wheel", wheel);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The page at its new size: the pinch's stretch comes off, and the page
  // scrolls so the spot pinched is where the fingers left it.
  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    unstretch(stage.current);
    const st = stage.current, el = wrap.current;
    if (!a || !st || !el) return;
    const r = st.getBoundingClientRect();
    el.scrollLeft += r.left + a.fx * r.width - a.cx;
    scrollerOf(el).scrollBy(0, r.top + a.fy * r.height - a.cy);
  }, [width]);

  // Keyboard: delete, undo/redo, nudge.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable=true]")) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) { items.redo(); marks.redo(); } else { items.undo(); marks.undo(); }
      } else if ((e.key === "Delete" || e.key === "Backspace") && sel) {
        e.preventDefault();
        items.set((l) => l.filter((i) => i.id !== sel));
        setSel(null);
      } else if (sel && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 0.01 : 0.002;
        const it = items.value.find((i) => i.id === sel);
        if (!it) return;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        patch(sel, { x: it.x + dx, y: it.y + dy, points: it.points?.map(([a, b]) => [a + dx, b + dy] as [number, number]) });
      } else if (e.key === "Escape") {
        setSel(null);
        setEditing(null);
        setStamp(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ── Redaction search across all pages.
  // `preset` names one of the quick marks; otherwise `typed` is the search box text.
  const ocrLang = String(options.ocrLang ?? "eng");
  // `presets`: one or more quick marks (all of them for "Everything personal"), in one step to undo.
  const markMatches = async (typed: string, presets: (typeof PRESET_NAMES)[number][] = []) => {
    if (readable === "busy") return;
    const { searchable, searchMatches, searchPattern, PRESETS, BadPatternError } = await import("@/lib/pdf/security");
    // A typed search is checked first: a bad regular expression says so before any reading.
    let typedPattern: RegExp | undefined;
    try {
      if (!presets.length) typedPattern = searchPattern(typed, { matchCase, wholeWord, regex });
    } catch (e) {
      if (!(e instanceof BadPatternError)) throw e;
      setBadPattern(true);
      setFound(null);
      return;
    }
    setBadPattern(false);
    let text = readable;
    if (!text || text.lang !== ocrLang) {
      setReadable("busy");
      try {
        text = { lang: ocrLang, ...(await searchable(file, ocrLang)) };
      } finally {
        setReadable((r) => (r === "busy" ? null : r));
      }
      setReadable(text);
    }
    const added: Mark[] = [];
    let n = 0;
    for (const preset of presets.length ? presets : [undefined]) {
      const pattern = preset ? PRESETS[preset] : typedPattern!;
      const hits = searchMatches(text.pages, { pattern, preset });
      const search = uid();
      const of = new Map<string, number>();
      for (const h of hits) of.set(h.text, (of.get(h.text) ?? 0) + 1);
      added.push(...hits.map((h) => ({ id: uid(), page: h.page, rect: h.rect, quad: h.quad, term: h.text, search, pattern, preset, of: of.get(h.text) })));
      // A match that wraps to the next line has a box on each line but counts once.
      n += new Set(hits.map((h) => h.hit)).size;
    }
    marks.set((l) => [...l, ...added]);
    setFound(n);
  };

  // Redact: a mark over the whole of each page (zero-based), once per page.
  const blackOut = (pages: number[]) => {
    const full = (m: Mark) => m.rect.x <= 0 && m.rect.y <= 0 && m.rect.w >= 1 && m.rect.h >= 1;
    marks.set((l) => [...l, ...pages.filter((p) => !l.some((m) => m.page === p && full(m))).map((p) => ({ id: uid(), page: p, rect: { x: 0, y: 0, w: 1, h: 1 } }))]);
  };
  const applyWholePages = () => {
    const pages = placementPages("custom", wholePages, sizes.length);
    if (!pages.length) return;
    blackOut(pages);
    setWholePages("");
  };

  // ── Forms: suggest fields for the blanks of a flat form.
  const detectFields = async () => {
    setDetected("busy");
    try {
      const [{ detectDocument }, doc] = await Promise.all([import("@/lib/pdf/formsdetect"), docFor(file)]);
      // Skip blanks that already have a field added here.
      const taken = (s: Suggestion) => items.value.some((i) => i.page === s.page && isFieldKind(i.kind) &&
        s.x + s.w / 2 > i.x && s.x + s.w / 2 < i.x + i.w && s.y + s.h / 2 > i.y && s.y + s.h / 2 < i.y + i.h);
      const found = (await detectDocument(doc)).filter((s) => !taken(s));
      setSuggestions(found);
      setDetected(found.length);
      if (found.length && !found.some((s) => s.page === page)) setPage(found[0].page);
    } catch {
      setDetected(0);
    }
  };
  const acceptSuggestions = async (list: Suggestion[]) => {
    const { toItems } = await import("@/lib/pdf/formsdetect");
    items.set((l) => [...l, ...toItems(list).map((i) => ({ ...i, id: uid() }))]);
    setSuggestions((s) => s.filter((x) => !list.includes(x)));
  };

  // Trim only whitespace shared by all pages in the scope. A crop based on
  // the open page alone can hide content placed elsewhere on later pages.
  const autoCrop = async () => {
    if (cropScan.current) return;
    const scan = new AbortController();
    cropScan.current = scan;
    setAutoCropping(true);
    setAutoCropProgress(null);
    const current = options.cropScope === "current";
    let bounds: FracRect | null = null;
    try {
      for (const source of current ? [file] : [file, ...others]) {
        scan.signal.throwIfAborted();
        // Keep the editor's existing document, but free each additional
        // file before opening the next one in a batch.
        const own = source === file;
        const doc = own ? await abortable(docFor(source), scan.signal) : await openPdf(await source.arrayBuffer());
        try {
          const from = current ? page + 1 : 1, to = current ? page + 1 : doc.numPages;
          for (let i = from; i <= to; i++) {
            scan.signal.throwIfAborted();
            setAutoCropProgress({ n: i, total: doc.numPages });
            const pg = await abortable(doc.getPage(i), scan.signal);
            const v = pg.getViewport({ scale: 1 });
            const canvas = await renderPage(pg, 600 / v.width, "#ffffff", { signal: scan.signal, pixels: 3_600_000 });
            try {
              const ink = cropInkBounds(canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
              if (ink) bounds = bounds ? enclosingCrop(bounds, ink) : ink;
            } finally {
              canvas.width = canvas.height = 0;
              pg.cleanup();
            }
            await yieldToPage();
          }
        } finally {
          if (!own) await closePdf(doc);
        }
      }
      if (!scan.signal.aborted && bounds) {
        const box = bounds;
        setCrops((mp) => new Map(mp).set(current ? page : -1, box));
      }
    } catch (e) {
      if (!scan.signal.aborted) failed.current(e);
    } finally {
      if (cropScan.current === scan) {
        cropScan.current = null;
        setAutoCropping(false);
        setAutoCropProgress(null);
      }
    }
  };

  const run = () => {
    if (toolId === "crop" && cropScan.current) return;
    onRun(async (progress) => {
      const edit = await import("@/lib/pdf/edit");
      if (toolId === "redact") {
        const { redact, redactSearches, makePseudonymizer, pseudonymKey } = await import("@/lib/pdf/security");
        // Placeholders instead of plain boxes: one mapper for every file, so the same text gets the same one.
        const pseudo = options.redactPseudo ? makePseudonymizer() : undefined;
        // A searched text whose every hit is still marked must be gone from the whole file; redact() checks.
        const kept = new Map<string, { text: string; pattern?: RegExp; of: number; n: number }>();
        for (const m of marks.value) {
          if (!m.term || !m.search) continue;
          const k = `${m.search}\n${m.term}`;
          const e = kept.get(k) ?? { text: m.term, pattern: m.pattern, of: m.of ?? 0, n: 0 };
          e.n++;
          kept.set(k, e);
        }
        const terms = [...kept.values()].filter((e) => e.n >= e.of).map(({ text, pattern }) => ({ text, pattern }));
        const redactDpi = String(options.redactDpi ?? "200");
        const look = { redactFill: String(options.redactFill ?? "#000000"), redactLabel: String(options.redactLabel ?? "") };
        const total = 1 + others.length;
        // Searched scans are redacted from their OCR'd copy, as images, and read again.
        const text = readable && readable !== "busy" && readable.lang === ocrLang ? readable : null;
        const out = await redact(text?.file ?? file, marks.value.map((m) => ({ page: m.page, rect: m.rect, quad: m.quad, ...(pseudo && m.term ? { label: pseudo.label(m.term, m.preset) } : {}) })), { redactDpi, ...look, terms, scanned: text?.scanned, ocrLang },
          (d, n) => progress(d / Math.max(1, n), total));
        // The other files get the searches only: boxes drawn by hand fit this file's pages.
        const searches = [...new Map(marks.value.filter((m) => m.pattern && m.search).map((m) => [m.search, { pattern: m.pattern!, preset: m.preset }])).values()];
        for (const [i, f] of others.entries()) {
          out.push(...(await forFile(f, () => redactSearches(f, searches, { redactDpi, ...look, ocrLang, pseudo }, (d, n) => progress(1 + i + d / Math.max(1, n), total)))));
        }
        if (pseudo?.rows().length) out.push(pseudonymKey(pseudo.rows(), file.name));
        return out;
      }
      if (toolId === "crop") {
        const all = crops.get(-1);
        const box = options.cropScope !== "current" && all ? all : new Map([...crops].filter(([k]) => k >= 0));
        // The same box on every file of a batch, as fractions of each page.
        const out: Output[] = [];
        for (const [i, f] of [file, ...others].entries()) {
          out.push(...(await forFile(f, () => edit.crop(f, box))));
          progress(i + 1, 1 + others.length);
        }
        return out;
      }
      if (toolId === "forms" && merge) {
        const { mailMerge } = await import("@/lib/pdf/forms");
        const flat = Boolean(options.flatten);
        const base = file.name.replace(/\.pdf$/i, "");
        return [await mailMerge(merge, fields, { base, nameColumn: mergeName, fill: async (row) => (await edit.fillForm(file, { ...values, ...row }, items.value, flat))[0].blob }, (d, n) => progress(d / Math.max(1, n), 1))];
      }
      if (toolId === "forms") return edit.fillForm(file, values, items.value, Boolean(options.flatten));
      if (toolId === "sign" && cert) {
        // Drawn items first, then the certificate signature over the result.
        const [, sign] = await prepareCertificate();
        const drawn = items.value.length ? (await edit.editPdf(file, items.value, "signed"))[0].blob : file;
        // A visible signature goes under the last drawn signature, else at the bottom right of the last page.
        const mark = [...items.value].reverse().find((i) => i.kind === "image");
        const visible = cert.visible ? { page: mark?.page ?? Number.MAX_SAFE_INTEGER, under: mark && { x: mark.x, y: mark.y, w: mark.w, h: mark.h } } : undefined;
        return [await sign.signFile(drawn, file.name, cert.signer, { reason: cert.reason, location: cert.location, visible, fingerprint: cert.fingerprint !== false })];
      }
      return edit.editPdf(file, items.value, toolId === "sign" ? "signed" : "edited");
    });
  };

  const canRun =
    toolId === "redact" ? marks.value.length > 0 :
    toolId === "crop" ? !autoCropping && [...crops.values()].some((r) => r.w > 0.02 && r.h > 0.02) :
    toolId === "forms" || (toolId === "sign" && cert) ? true :
    items.value.length > 0;

  // `group` starts a new group in the toolbar.
  const tools: { id: EdTool; icon: React.ReactNode; label: string; group?: boolean }[] = useMemo(() => {
    const base = [{ id: "select" as EdTool, icon: <MousePointer2 size={18} />, label: t("ed.select") }];
    // Signing a paper form: text, ticks and crosses in its boxes, a line through what doesn't apply.
    const marks = [
      { id: "check" as EdTool, icon: <Check size={18} />, label: t("ed.check") },
      { id: "cross" as EdTool, icon: <X size={18} />, label: t("ed.cross") },
      { id: "line" as EdTool, icon: <Minus size={18} />, label: t("ed.line") },
    ];
    if (toolId === "sign") return [...base, { id: "text", icon: <Type size={18} />, label: t("ed.text"), group: true }, ...marks];
    if (toolId === "forms") return [...base,
      { id: "textField", icon: <TextCursorInput size={18} />, label: t("ed.addTextField") },
      { id: "checkbox", icon: <SquareCheck size={18} />, label: t("ed.addCheckbox") },
      { id: "radio", icon: <CircleDot size={18} />, label: t("ed.addRadio") },
      { id: "dropdown", icon: <SquareChevronDown size={18} />, label: t("ed.addDropdown") },
      { id: "optionList", icon: <List size={18} />, label: t("ed.addList") },
      { id: "dateField", icon: <CalendarDays size={18} />, label: t("ed.addDate") },
      { id: "signatureField", icon: <PenLine size={18} />, label: t("ed.addSignatureField") },
      // Or fill it in by hand, as on paper.
      { id: "text", icon: <Type size={18} />, label: t("ed.text"), group: true },
      ...marks,
    ];
    if (toolId === "redact") return [{ id: "redact", icon: <ScanEye size={18} />, label: t("ed.redactArea") }];
    return [{ id: "crop", icon: <CropIcon size={18} />, label: t("tool.crop.name") }];
  }, [toolId, t]);

  // Each tool's own pointer: text gets a caret, a mark a copy pointer.
  const cursor = tool === "select" ? "default" : tool === "text" ? "text" : tool === "check" || tool === "cross" ? "copy" : "crosshair";

  const placeLabel = t("ed.placeCentre");
  // Side by side in the phone bar: Cancel keeps its whole label, the action
  // takes the rest and ends in an ellipsis if a language's label is too long.
  const runButton = <button className="btn btn-primary btn-lg w-full min-w-0" disabled={!canRun} onClick={run} title={actionLabel}><span className="truncate">{actionLabel}</span></button>;
  const cancelButton = onCancel && <button className="btn btn-quiet btn-lg shrink-0" onClick={onCancel}>{t("ws.cancel")}</button>;

  // One screen: the toolbar, the page (scrolling in its own box) and the
  // panel docked side by side, as tall as the window under the header; on a
  // phone, the panel is a sheet from the bottom.
  return (
    <div ref={shell} className="pe" data-editor-shell>
    <div className="pe-body">
      <div className="pe-col">
        {/* Toolbar */}
        <div className="pe-bar relative z-20 flex flex-wrap items-center gap-1 rounded-xl border border-line bg-surface p-1.5 shadow-card">
          {/* Each tool named under its icon, in one row that scrolls sideways when it doesn't fit. */}
          <ToolRow label={t("ed.tools")}>
            {tools.map((x) => (
              <span key={x.id} className="flex items-stretch">
                {x.group && <span aria-hidden className="mx-1 my-1.5 w-px shrink-0 bg-line" />}
                <button className="flex w-[60px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 pointer-coarse:min-h-11 text-[12px] leading-[1.15] text-ink-2 hover:bg-surface-2 aria-pressed:bg-accent aria-pressed:text-white"
                  aria-pressed={tool === x.id} title={x.label}
                  onClick={(e) => {
                    setTool(x.id);
                    showInRow(e.currentTarget);
                  }}>
                  {x.icon}
                  <span className="line-clamp-2 w-full break-words text-center">{x.label}</span>
                </button>
              </span>
            ))}
          </ToolRow>
          <button className="icon-btn" aria-label={t("ed.undo")} title={t("ed.undo")} disabled={!items.canUndo && !marks.canUndo} onClick={() => { items.undo(); marks.undo(); }}><Undo2 size={18} /></button>
          <button className="icon-btn" aria-label={t("ed.redo")} title={t("ed.redo")} disabled={!items.canRedo && !marks.canRedo} onClick={() => { items.redo(); marks.redo(); }}><Redo2 size={18} /></button>
          {/* Zoom: on a phone, pinching does it, and the tools need the room. */}
          <span className="ms-auto hidden items-center gap-1 sm:flex">
            <button className="icon-btn" aria-label={t("ed.zoomOut")} onClick={() => setZoom((z) => zoomStep(z, -1))}><ZoomOut size={18} /></button>
            <span className="tabular w-11 text-center text-[13px] text-muted">{Math.round(zoom * 100)}%</span>
            <button className="icon-btn" aria-label={t("ed.zoomIn")} onClick={() => setZoom((z) => zoomStep(z, 1))}><ZoomIn size={18} /></button>
            {/* The whole page in the window, or back to the page's width. */}
            <button className="icon-btn" aria-label={t("ed.fitPage")} title={t("ed.fitPage")} onClick={() => {
              // The page box's own height, less its padding.
              const room = Math.max(200, (wrap.current?.clientHeight ?? innerHeight) - 36);
              setZoom(size ? Math.max(0.1, Math.min(1, +(room / ((fit * size.h) / size.w)).toFixed(2))) : 1);
            }}><Shrink size={17} /></button>
            <button className="icon-btn" aria-label={t("ed.fitWidth")} title={t("ed.fitWidth")} onClick={() => setZoom(1)}><MoveHorizontal size={17} /></button>
          </span>
        </div>

        {/* Page */}
        <div ref={wrap} className="pe-page rounded-xl bg-surface-2 p-2 sm:p-4">
          <div
            ref={stage}
            data-stage
            className="relative mx-auto select-none bg-white data-[drawing]:[&_[data-item]]:pointer-events-none shadow-[0_0_0_1px_var(--line),0_8px_24px_rgb(0_0_0/0.08)]"
            // A finger scrolls the page unless a tool draws with it; two fingers zoom (below).
            style={{ width, height, cursor, touchAction: ["select", "place"].includes(tool) && !pending ? "pan-x pan-y" : "none" }}
            // With a tool that draws or places, what's already on the page lets the pointer through: the tool's own pointer stays, and it draws over them.
            data-drawing={!["select", "place"].includes(tool) || undefined}
            data-tool={tool}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {original && <img src={original} alt="" draggable={false} className="absolute inset-0 h-full w-full" />}

            {/* Existing form fields */}
            {toolId === "forms" && fields.filter((f) => f.page === page && f.rect).map((f) => (
              <label key={f.name} data-autofilled={autofilled.has(f.name) || undefined}
                className={`absolute rounded-sm outline outline-[var(--accent)] ${autofilled.has(f.name) ? "bg-[color-mix(in_oklab,var(--success)_28%,transparent)] outline-2 outline-[var(--success)]" : "bg-[color-mix(in_oklab,var(--accent)_14%,transparent)] outline-1"}`}
                style={{ left: `${f.rect!.x * 100}%`, top: `${f.rect!.y * 100}%`, width: `${f.rect!.w * 100}%`, height: `${f.rect!.h * 100}%` }}
                onPointerDown={(e) => e.stopPropagation()}>
                {f.type === "checkbox" ? (
                  <input type="checkbox" className="h-full w-full accent-[var(--accent)]" checked={Boolean(values[f.name])} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.checked }))} />
                ) : f.type === "text" ? (
                  <input className="h-full w-full bg-transparent px-1 text-black outline-none" style={{ fontSize: Math.max(9, f.rect!.h * height * 0.62) }}
                    value={String(values[f.name] ?? "")} onChange={(e) => { edited(f.name); setValues((v) => ({ ...v, [f.name]: e.target.value })); }} aria-label={f.name} />
                ) : null}
              </label>
            ))}

            {/* Suggested fields */}
            {suggestions.filter((s) => s.page === page).map((s) => (
              <SuggestionBox key={s.id} s={s} onAccept={() => void acceptSuggestions([s])} onReject={() => setSuggestions((l) => l.filter((x) => x !== s))} />
            ))}

            {/* Redaction marks */}
            {pageMarks.map((m) => {
              const place = { left: `${m.rect.x * 100}%`, top: `${m.rect.y * 100}%`, width: `${m.rect.w * 100}%`, height: `${m.rect.h * 100}%` };
              // A box turned with slanted text: drawn along its corners, its label along the text.
              const q = m.quad;
              const turn = q && size ? Math.atan2((q[1][1] - q[0][1]) * m.rect.h * size.h, (q[1][0] - q[0][0]) * m.rect.w * size.w) : 0;
              return (
              <div key={m.id} className={`group absolute grid place-items-center text-[12px] font-bold leading-none ${q ? "" : "overflow-hidden bg-black/80 outline outline-2 outline-[var(--danger)]"}`}
                style={q ? { ...place, color: boxLook.color } : { ...place, ...boxLook }}>
                {q && (
                  <svg aria-hidden className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 1 1" preserveAspectRatio="none">
                    <polygon points={q.map((p) => p.join(",")).join(" ")} fill={boxLook.backgroundColor} stroke="var(--danger)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
                  </svg>
                )}
                {String(options.redactLabel ?? "").trim() && <span aria-hidden className="relative truncate px-0.5" style={turn ? { transform: `rotate(${turn}rad)` } : undefined}>{String(options.redactLabel).trim()}</span>}
                <button className="absolute -right-2.5 -top-2.5 hidden h-5 w-5 place-items-center rounded-full bg-danger text-white group-hover:grid"
                  aria-label={t("ws.remove")} onPointerDown={(e) => e.stopPropagation()} onClick={() => marks.set((l) => l.filter((x) => x.id !== m.id))}>
                  <Trash2 size={11} />
                </button>
              </div>
              );
            })}

            {/* Crop */}
            {toolId === "crop" && cropRect && cropRect.w > 0 && (
              <CropOverlay rect={cropRect} onStart={(e, handle) => {
                e.stopPropagation();
                stopCropScan();
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                const p = frac(e);
                drag.current = { kind: handle ? "crop-resize" : "crop-move", x0: p.x, y0: p.y, orig: cropRect, handle };
              }} />
            )}

            {/* Items */}
            <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1000 1000" preserveAspectRatio="none">
              {pageItems.filter((i) => i.kind === "line").map((i) => (
                <polyline key={i.id} points={(i.points ?? []).map(([x, y]) => `${x * 1000},${y * 1000}`).join(" ")} fill="none" stroke={i.color} strokeOpacity={i.opacity ?? 1}
                  strokeWidth={(i.stroke ?? 2) * ptToPx} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
              ))}
            </svg>
            {pageItems.map((i) => {
              const isSel = sel === i.id;
              // Only what's selected takes a finger's drag; the rest lets the page scroll.
              const boxStyle: React.CSSProperties = { left: `${i.x * 100}%`, top: `${i.y * 100}%`, width: `${i.w * 100}%`, height: `${i.h * 100}%`, touchAction: isSel ? "none" : undefined };
              const frame = isSel ? "outline outline-2 outline-offset-2 outline-[var(--accent)]" : "";
              // Items take focus, so the arrow keys and Delete work on them without a mouse.
              const common = {
                onPointerDown: (e: React.PointerEvent) => startItemDrag(e, i, "move"), onPointerMove: onMove,
                onPointerUp: (e: React.PointerEvent) => { onUp(e); const a = again.current; again.current = null; if (a && a.id === i.id && Math.hypot(e.clientX - a.x, e.clientY - a.y) < 4) setEditing(i.id); },
                onFocus: () => setSel(i.id),
                ref: (el: HTMLDivElement | null) => {
                  if (el && focusItem.current === i.id) {
                    focusItem.current = null;
                    el.focus();
                  }
                },
                "data-item": i.kind, "data-selected": isSel || undefined,
                ...(editing === i.id ? {} : { tabIndex: 0, role: "button", "aria-label": i.kind === "text" ? i.text || t("ed.text") : t(ITEM_LABELS[i.kind]) }),
              };
              let inner: React.ReactNode = null;
              if (i.kind === "text") {
                const fs = (i.fontSize ?? 16) * ptToPx;
                return (
                  <div key={i.id} {...common} onDoubleClick={() => setEditing(i.id)}
                    className={`absolute whitespace-pre ${frame} ${editing === i.id ? "" : "cursor-move"}`}
                    style={{ left: `${i.x * 100}%`, top: `${i.y * 100}%`, touchAction: isSel ? "none" : undefined, fontSize: fs, lineHeight: 1.25, color: i.color, fontWeight: i.bold ? 700 : 400, fontFamily: FONT_CSS[i.font ?? "helvetica"] ?? FONT_CSS.helvetica, opacity: i.opacity ?? 1, minWidth: 8, minHeight: fs * 1.25 }}>
                    {editing === i.id ? (
                      <textarea ref={(el) => {
                        if (!el || document.activeElement === el) return;
                        el.focus();
                        const b = early.current;
                        if (b?.id === i.id) {
                          early.current = null;
                          if (b.text) patch(i.id, { text: (i.text ?? "") + b.text }, false);
                        }
                      }} value={i.text ?? ""} rows={Math.max(1, (i.text ?? "").split("\n").length)}
                        onPointerDown={(e) => e.stopPropagation()}
                        onChange={(e) => patch(i.id, { text: e.target.value }, false)}
                        onBlur={() => { if (early.current?.id === i.id) early.current = null; setEditing(null); if (!(i.text ?? "").trim()) items.set((l) => l.filter((x) => x.id !== i.id), false); }}
                        placeholder={t("ed.typeHere")}
                        className="resize-none overflow-hidden bg-[color-mix(in_oklab,var(--accent)_6%,transparent)] outline-none"
                        style={{ font: "inherit", color: "inherit", width: `${Math.max(6, ...((i.text || t("ed.typeHere")).split("\n").map((l) => l.length + 1)))}ch` }} />
                    ) : (i.text || " ")}
                  </div>
                );
              }
              if (i.kind === "line") {
                // A drawing selected shows a light dashed outline, not a box (it isn't one), and no resize handle.
                return <div key={i.id} {...common} className={`absolute cursor-move rounded-sm ${isSel ? "outline-dashed outline-1 outline-offset-4 outline-[color-mix(in_oklab,var(--accent)_70%,transparent)]" : ""}`} style={{ ...boxStyle, minWidth: 6, minHeight: 6 }} />;
              }
              if (i.kind === "image") {
                // eslint-disable-next-line @next/next/no-img-element
                inner = <img src={i.image} alt="" draggable={false} className="h-full w-full" />;
              }
              if (i.kind === "check" || i.kind === "cross") {
                inner = (
                  <svg viewBox="0 0 1 1" className="h-full w-full overflow-visible" fill="none" stroke={i.color} strokeWidth={0.13} strokeLinecap="round">
                    {i.kind === "check" ? <polyline points="0.12,0.55 0.4,0.82 0.88,0.18" strokeLinejoin="round" /> : <path d="M0.18 0.18L0.82 0.82M0.82 0.18L0.18 0.82" />}
                  </svg>
                );
              }
              const shape: React.CSSProperties = isFieldKind(i.kind) ? fieldShape(i.kind) : {};
              return (
                <div key={i.id} {...common} className={`absolute cursor-move ${frame}`} style={{ ...boxStyle, ...shape }}>
                  {inner}
                  {isFieldKind(i.kind) && <FieldPreview item={i} px={ptToPx} />}
                  {isSel && (
                    <span onPointerDown={(e) => startItemDrag(e, i, "resize")} data-handle style={{ touchAction: "none" }}
                      className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-full border-2 border-white bg-accent shadow" />
                  )}
                </div>
              );
            })}
            {pending ? (
              <div className="pointer-events-none absolute inset-x-0 top-3 mx-auto w-max rounded-lg bg-ink px-3 py-1.5 text-[13px] text-bg shadow-card">{t("ed.clickToPlace")}</div>
            ) : null}
          </div>
        </div>

        {/* Page navigation */}
        {sizes.length > 1 && (
          <div className="pe-nav flex items-center justify-center gap-2">
            <button className="icon-btn" aria-label={t("ed.prevPage")} disabled={page === 0} onClick={() => setPage((p) => p - 1)}><ChevronLeft size={18} /></button>
            <span className="tabular text-[14px] text-muted">{page + 1} / {sizes.length}</span>
            <button className="icon-btn" aria-label={t("ed.nextPage")} disabled={page >= sizes.length - 1} onClick={() => setPage((p) => p + 1)}><ChevronRight size={18} /></button>
          </div>
        )}
      </div>

      {/* Side panel */}
      <aside className="card pe-side" data-open={sheet || undefined} aria-label={t("ed.properties")}>
        <div className="pe-sheet-head">
          <span className="truncate text-[14px] font-semibold">{selected ? t(ITEM_LABELS[selected.kind]) : t("ed.properties")}</span>
          <button type="button" className="icon-btn" aria-label={t("nav.close")} onClick={() => setSheet(false)}><X size={18} /></button>
        </div>
        <div className="pe-side-body space-y-5">
        {toolId === "sign" && (
          <div className="grid gap-2">
            <button className="btn btn-quiet justify-start" onClick={() => setPad("signature")}><SignatureIcon size={18} /> {t("ed.signature")}</button>
            <button className="btn btn-quiet justify-start" onClick={() => setPad("initials")}><Type size={18} /> {t("ed.initials")}</button>
            <button className="btn btn-quiet justify-start" onClick={() => setPad("stamp")}><Stamp size={18} /> {t("ed.stamp")}</button>
            <div className="flex gap-2">
              <input className="field h-11 min-w-0 flex-1" value={signer} aria-label={t("ed.yourName")} placeholder={t("ed.yourName")}
                onChange={(e) => {
                  setSigner(e.target.value);
                  try {
                    localStorage.setItem("sign-name", e.target.value);
                  } catch {
                    /* storage blocked: still usable this time */
                  }
                }} />
              <button className="btn btn-quiet shrink-0" disabled={!signer.trim()} onClick={() => { setStamp({ text: signer.trim() }); setTool("place"); }}>
                <UserRound size={18} /> {t("ed.name")}
              </button>
            </div>
            <div className="flex gap-2">
              <select className="field h-11 min-w-0 flex-1" value={dateFormat} aria-label={t("ed.dateFormat")} onChange={(e) => setDateFormat(e.target.value as DateFormat)}>
                {DATE_FORMATS.map((f) => <option key={f} value={f}>{formatDate(new Date(), f, locale)}</option>)}
              </select>
              <button className="btn btn-quiet shrink-0" onClick={() => { setStamp({ text: formatDate(new Date(), dateFormat, locale) }); setTool("place"); }}>
                <CalendarDays size={18} /> {t("ed.date")}
              </button>
            </div>
          </div>
        )}

        {toolId === "sign" && <CertificateSign value={cert} onChange={setCert} />}

        {pending && (
          <div className="space-y-2">
            {/* Placing without a pointer: drop it in the middle, then move it with the arrow keys. */}
            <button className="btn btn-quiet w-full" autoFocus onClick={() => {
              focusItem.current = placePending(0.5, 0.5);
            }}><Crosshair size={18} /> {placeLabel}</button>
            <p className="text-[13px] text-muted">{t("ed.nudgeHint")}</p>
          </div>
        )}

        {toolId === "redact" && (
          <div className="space-y-3">
            <form className="flex gap-2" onSubmit={(e) => {
              e.preventDefault();
              if (!query.trim()) return;
              void markMatches(query);
            }}>
              <input className="field" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("ed.redactSearchPlaceholder")} aria-label={t("ed.redactSearch")} />
              <button className="icon-btn h-10 w-10 shrink-0 border border-line" aria-label={t("ed.redactSearch")}><Search size={17} /></button>
            </form>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              <label className="flex items-center gap-2 text-[13px] text-ink-2">
                <input type="checkbox" className="accent-[var(--accent)]" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
                {t("ed.redactMatchCase")}
              </label>
              <label className="flex items-center gap-2 text-[13px] text-ink-2">
                <input type="checkbox" className="accent-[var(--accent)]" checked={wholeWord} onChange={(e) => setWholeWord(e.target.checked)} />
                {t("ed.redactWholeWords")}
              </label>
              <label className="flex items-center gap-2 text-[13px] text-ink-2">
                <input type="checkbox" className="accent-[var(--accent)]" checked={regex} onChange={(e) => { setRegex(e.target.checked); setBadPattern(false); }} />
                {t("ed.redactRegex")}
              </label>
            </div>
            {badPattern && <p role="alert" className="text-[14px] text-danger">{t("ed.redactBadPattern")}</p>}
            <div>
              <p className="mb-1.5 text-[13px] font-medium text-ink-2">{t("ed.redactPresets")}</p>
              {/* Everything a document can give away about a person (long numbers aside: the ID presets cover those), at once. */}
              <button className="btn btn-quiet btn-sm mb-2 h-auto min-h-9 w-full justify-center whitespace-normal py-1.5 text-center font-medium leading-snug" data-redact-all
                onClick={() => markMatches("", PRESET_NAMES.filter((k) => k !== "numbers"))}>
                <ShieldCheck size={15} /> {t("ed.redactAll")}
              </button>
              <div className="flex flex-wrap gap-1.5">
                {PRESET_NAMES.map((k) => (
                  <button key={k} className="btn btn-quiet btn-sm" onClick={() => markMatches("", [k])}>
                    {t(`ed.redact${k[0].toUpperCase()}${k.slice(1)}`)}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-1.5 text-[13px] font-medium text-ink-2">{t("ed.redactPages")}</p>
              <button className="btn btn-quiet btn-sm mb-2" data-redact-page onClick={() => blackOut([page])}>
                <Square size={15} /> {t("ed.redactThisPage")}
              </button>
              <div className="flex gap-2">
                <input className="field h-9 min-w-0 flex-1" value={wholePages} onChange={(e) => setWholePages(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyWholePages(); } }}
                  data-redact-pages aria-label={t("ed.customPages")} placeholder={t("ed.customPagesHint")} />
                <button type="button" className="icon-btn h-9 w-9 shrink-0 border border-line" aria-label={t("ed.applyPlacement")}
                  disabled={!placementPages("custom", wholePages, sizes.length).length} onClick={applyWholePages}>
                  <Check size={16} />
                </button>
              </div>
            </div>
            {readable === "busy" && <p role="status" className="text-[14px] text-muted"><Loader2 size={14} className="me-1.5 inline animate-spin" />{t("ed.redactReading")}</p>}
            {readable && readable !== "busy" && readable.scanned.length > 0 && <p className="text-[14px] text-ink-2">{t("ed.redactScanned", { n: readable.scanned.length })}</p>}
            {found !== null && <p className="text-[14px] text-muted">{t("ed.redactFound", { n: found })}</p>}
            {others.length > 0 && <p className="text-[14px] text-ink-2">{t("ed.redactBatch", { n: others.length })}</p>}
            <p className="rounded-xl bg-surface-2 p-3 text-[13px] text-ink-2">{t("ed.redactNote")}</p>
          </div>
        )}

        {toolId === "crop" && (
          <div className="space-y-3">
            <p className="text-[14px] text-muted">{t("ed.cropHint")}</p>
            {others.length > 0 && <p className="text-[14px] text-ink-2">{t("ed.cropBatch", { n: others.length + 1 })}</p>}
            <div className="flex gap-2">
              <button className="btn btn-quiet btn-sm" disabled={autoCropping} onClick={autoCrop}>{autoCropping ? <Loader2 size={16} className="animate-spin" /> : <CropIcon size={16} />} {t("ed.cropAuto")}</button>
              <button className="btn btn-quiet btn-sm" onClick={() => { stopCropScan(); setCrops(new Map()); }}>{t("ed.cropReset")}</button>
            </div>
            {autoCropping && <p role="status" className="text-[14px] text-muted">{autoCropProgress ? t("ws.processingPage", autoCropProgress) : t("ws.processing")}</p>}
            {size && (
              <CropMargins rect={cropRect} size={size}
                onChange={(r) => { stopCropScan(); setCrops((m) => new Map(m).set(options.cropScope === "current" ? page : -1, r)); }} />
            )}
          </div>
        )}

        {toolId === "forms" && (
          <DetectPanel state={detected} left={suggestions.length} onDetect={() => void detectFields()}
            onAcceptAll={() => void acceptSuggestions(suggestions)} onRejectAll={() => setSuggestions([])} />
        )}

        {toolId === "forms" && fields.length > 0 && (
          <MergePanel table={merge} fields={fields} nameColumn={mergeName} onTable={setMerge} onName={setMergeName} />
        )}

        {toolId === "forms" && fields.length > 0 && (
          <AutofillPanel fields={fields} onFill={(filled) => {
            setValues((v) => ({ ...v, ...filled }));
            setAutofilled(new Set(Object.keys(filled)));
          }} />
        )}

        {toolId === "forms" && (
          <div>
            <p className="mb-2 text-[13px] font-medium text-ink-2">{t("ed.formFields")}</p>
            {fields.length === 0 ? <p className="text-[14px] text-muted">{t("ed.noFields")}</p> : (
              <div className="max-h-[340px] space-y-3 overflow-auto pr-1">
                {fields.map((f) => (
                  <label key={f.name} className={`block ${autofilled.has(f.name) ? "rounded-md bg-[color-mix(in_oklab,var(--success)_12%,transparent)] p-1" : ""}`} data-autofilled={autofilled.has(f.name) || undefined}>
                    <span className="mb-1 block truncate text-[13px] text-muted" title={f.tooltip ?? f.name}>{f.name}{f.required ? " *" : ""}</span>
                    <FieldInput field={f} value={values[f.name]} onChange={(v) => { edited(f.name); setValues((old) => ({ ...old, [f.name]: v })); }} />
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Style for new and selected items */}
        {selected && isFieldKind(selected.kind) && <FieldSettings item={selected} onChange={(p) => patch(selected.id, p)} />}

        {(toolId === "sign" || toolId === "forms") && selected?.kind !== "image" && !(selected && isFieldKind(selected.kind)) && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {COLORS.map((c) => (
                <button key={c} aria-label={t(colorKey(c))} aria-pressed={(selected?.color ?? style.color) === c}
                  onClick={() => { setStyle((s) => ({ ...s, color: c })); if (selected) patch(selected.id, { color: c }); }}
                  className="swatch h-7 w-7 rounded-full border border-line ring-offset-2 ring-offset-[var(--surface)] aria-pressed:ring-2 aria-pressed:ring-[var(--ink)]" style={{ background: c }} />
              ))}
              {/* Any other colour. */}
              <input type="color" aria-label={t("opt.color")} value={selected?.color ?? style.color}
                onChange={(e) => { const c = e.target.value; setStyle((s) => ({ ...s, color: c })); if (selected) patch(selected.id, { color: c }); }}
                className="h-7 w-9 cursor-pointer rounded-md border border-line bg-transparent" />
            </div>
            {(!selected || selected.kind === "text") && (
              <div className="flex items-center gap-2">
                <label className="flex flex-1 items-center gap-2 text-[13px] text-ink-2">
                  {t("ed.fontSize")}
                  {/* A draft while typing, so the field can be emptied and retyped; a size from 1 to 999 counts at once. */}
                  <input type="number" min={1} max={999} className="field h-9 w-20" value={sizeDraft ?? selected?.fontSize ?? style.fontSize}
                    onChange={(e) => { setSizeDraft(e.target.value); const v = Number(e.target.value); if (!(e.target.value.trim() && v >= 1 && v <= 999)) return; setStyle((s) => ({ ...s, fontSize: v })); if (selected) patch(selected.id, { fontSize: v }); }}
                    onBlur={() => setSizeDraft(null)} />
                </label>
                <select className="field h-9 w-32 min-w-0" aria-label={t("opt.font")} value={selected?.font ?? style.font}
                  onChange={(e) => { const f = e.target.value; setStyle((s) => ({ ...s, font: f })); if (selected) patch(selected.id, { font: f }); }}>
                  {Object.keys(FONT_CSS).map((f) => <option key={f} value={f}>{t(`choice.font.${f}`)}</option>)}
                </select>
                <button className="icon-btn border border-line" aria-pressed={selected?.bold ?? style.bold} aria-label={t("ed.bold")}
                  onClick={() => { const b = !(selected?.bold ?? style.bold); setStyle((s) => ({ ...s, bold: b })); if (selected) patch(selected.id, { bold: b }); }}>
                  <Bold size={16} />
                </button>
              </div>
            )}
          </div>
        )}

        {selected && (
          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            <button className="btn btn-quiet btn-sm" disabled={moveLayer(items.value, selected.id, 1) === items.value}
              onClick={() => items.set((l) => moveLayer(l, selected.id, 1))}>
              <BringToFront size={15} /> {t("ed.bringForward")}
            </button>
            <button className="btn btn-quiet btn-sm" disabled={moveLayer(items.value, selected.id, -1) === items.value}
              onClick={() => items.set((l) => moveLayer(l, selected.id, -1))}>
              <SendToBack size={15} /> {t("ed.sendBackward")}
            </button>
            {toolId === "sign" && sizes.length > 1 && (
              <div className="grid w-full gap-2">
                <label className="flex items-center gap-2 text-[13px] text-ink-2">
                  <span aria-hidden>{t("ed.placeOn")}</span>
                  <select className="field h-9 min-w-0 flex-1" value={placement} aria-label={t("ed.placeOn")} onChange={(e) => setPlacement(e.target.value as Placement)}>
                    {PLACEMENTS.map((k) => <option key={k} value={k}>{t(`ed.pages${k[0].toUpperCase()}${k.slice(1)}`)}</option>)}
                  </select>
                </label>
                {placement === "custom" && (
                  <input className="field h-9" value={customPages} onChange={(e) => setCustomPages(e.target.value)}
                    aria-label={t("ed.customPages")} placeholder={t("ed.customPagesHint")} />
                )}
                <button className="btn btn-quiet btn-sm justify-self-start"
                  disabled={!placementPages(placement, customPages, sizes.length).length}
                  onClick={() => {
                    const pages = placementPages(placement, customPages, sizes.length);
                    items.set((l) => placeOnPages(l, selected, pages, uid));
                    if (!pages.includes(selected.page)) setPage(pages[0]);
                  }}>
                  <Copy size={15} /> {t("ed.applyPlacement")}
                </button>
              </div>
            )}
            <button className="btn btn-quiet btn-sm text-danger" onClick={() => { items.set((l) => l.filter((i) => i.id !== selected.id)); setSel(null); }}>
              <Trash2 size={15} /> {t("ed.deleteItem")}
            </button>
          </div>
        )}

        </div>
        {/* Pinned above the action, in sight whatever the panel is scrolled to. */}
        <div className="pe-side-act flex flex-col gap-2">
          <div className="pe-act-btns flex flex-col gap-2">{runButton}{cancelButton}</div>
        </div>
      </aside>

      {pad && (
        <SignaturePad kind={pad} onClose={() => setPad(null)} onDone={(s) => { setPad(null); setStamp({ image: s }); setTool("place"); }} />
      )}
    </div>
      {/* On a phone: the panel's sheet, Cancel and the action, under the page. */}
      <div data-sticky-action className="pe-phonebar">
        <button type="button" className="btn btn-quiet btn-lg shrink-0 px-3" aria-expanded={sheet} aria-label={t("ed.properties")} title={t("ed.properties")}
          data-has-selection={selected ? true : undefined} onClick={() => setSheet((v) => !v)}>
          <SlidersHorizontal size={18} />
        </button>
        {cancelButton}{runButton}
      </div>
    </div>
  );
}

// The toolbar's tools: one row that scrolls sideways (the mouse wheel scrolls
// it too), its edge fading where more tools are out of sight.
/** brings a tool button fully into its row, sideways only: scrollIntoView
 * would also scroll the page to the sticky toolbar's resting place */
function showInRow(btn: HTMLElement) {
  const row = btn.closest<HTMLElement>("[role=toolbar]");
  if (!row) return;
  const b = btn.getBoundingClientRect();
  const r = row.getBoundingClientRect();
  if (b.left < r.left) row.scrollBy({ left: b.left - r.left - 8 });
  else if (b.right > r.right) row.scrollBy({ left: b.right - r.right + 8 });
}

function ToolRow({ label, children }: { label: string; children: React.ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const check = () => setMore({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
    const wheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    el.addEventListener("scroll", check, { passive: true });
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", check);
      el.removeEventListener("wheel", wheel);
    };
  }, []);
  const fade = `linear-gradient(to right, ${more.left ? "transparent, black 32px" : "black"}, ${more.right ? "black calc(100% - 32px), transparent" : "black"})`;
  return (
    <div ref={row} role="toolbar" aria-label={label} className="-my-0.5 flex min-w-0 flex-1 items-stretch gap-0.5 overflow-x-auto py-0.5 [scrollbar-width:none]"
      style={{ maskImage: fade, WebkitMaskImage: fade }}>
      {children}
    </div>
  );
}

function resizeRect(o: FracRect, handle: string, dx: number, dy: number): FracRect {
  let { x, y, w, h } = o;
  if (handle.includes("e")) w = Math.max(0.02, Math.min(1 - x, w + dx));
  if (handle.includes("s")) h = Math.max(0.02, Math.min(1 - y, h + dy));
  if (handle.includes("w")) { const nx = Math.max(0, Math.min(x + w - 0.02, x + dx)); w += x - nx; x = nx; }
  if (handle.includes("n")) { const ny = Math.max(0, Math.min(y + h - 0.02, y + dy)); h += y - ny; y = ny; }
  return { x, y, w, h };
}

// The crop box as four margins in mm, inches or points of this page, typed;
// a value is applied on Enter or when the field is left.
const UNITS = { mm: 72 / 25.4, in: 72, pt: 1 } as const;
const SIDE_KEY = { top: "ed.cropTop", right: "ed.cropRight", bottom: "ed.cropBottom", left: "ed.cropLeft" } as const;
function CropMargins({ rect, size, onChange }: { rect: FracRect | null; size: Size; onChange: (r: FracRect) => void }) {
  const { t } = useI18n();
  const [unit, setUnit] = useState<keyof typeof UNITS>("mm");
  const r = rect && rect.w > 0 ? rect : { x: 0, y: 0, w: 1, h: 1 };
  const side = { top: r.y * size.h, right: (1 - r.x - r.w) * size.w, bottom: (1 - r.y - r.h) * size.h, left: r.x * size.w };
  const shown = (pt: number) => String(Math.round((pt / UNITS[unit]) * (unit === "pt" ? 1 : 10)) / (unit === "pt" ? 1 : 10));
  const set = (key: keyof typeof side, text: string) => {
    const v = Number(text.replace(",", "."));
    if (!Number.isFinite(v) || v < 0) return;
    const m = { ...side, [key]: v * UNITS[unit] };
    // At least 2% of the page is kept each way.
    const min = 0.02;
    const left = Math.min(m.left / size.w, 1 - min), top = Math.min(m.top / size.h, 1 - min);
    const w = Math.max(min, 1 - left - m.right / size.w), h = Math.max(min, 1 - top - m.bottom / size.h);
    onChange({ x: left, y: top, w: Math.min(w, 1 - left), h: Math.min(h, 1 - top) });
  };
  return (
    <fieldset className="space-y-2" data-crop-margins>
      <legend className="mb-1 flex w-full items-center justify-between text-[14px] text-ink-2">
        {t("ed.cropMargins")}
        <select className="field h-8 w-auto py-0 text-[13px]" aria-label={t("ed.cropUnit")} value={unit} onChange={(e) => setUnit(e.target.value as keyof typeof UNITS)}>
          <option value="mm">mm</option><option value="in">in</option><option value="pt">pt</option>
        </select>
      </legend>
      <div className="grid grid-cols-2 gap-2">
        {(["top", "right", "bottom", "left"] as const).map((k) => (
          <label key={k} className="text-[13px] text-muted">
            {t(SIDE_KEY[k])}
            <input key={`${unit}:${shown(side[k])}`} data-side={k} className="field mt-1 h-9 text-[14px] tabular" inputMode="decimal" defaultValue={shown(side[k])}
              onBlur={(e) => set(k, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") set(k, e.currentTarget.value); }} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function CropOverlay({ rect, onStart }: { rect: FracRect; onStart: (e: React.PointerEvent, handle?: string) => void }) {
  const pct = (v: number) => `${v * 100}%`;
  return (
    <>
      <div className="pointer-events-none absolute inset-0 bg-black/45" style={{
        clipPath: `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${pct(rect.x)} ${pct(rect.y)}, ${pct(rect.x)} ${pct(rect.y + rect.h)}, ${pct(rect.x + rect.w)} ${pct(rect.y + rect.h)}, ${pct(rect.x + rect.w)} ${pct(rect.y)}, ${pct(rect.x)} ${pct(rect.y)})`,
      }} />
      <div className="absolute cursor-move outline outline-2 outline-white" style={{ left: pct(rect.x), top: pct(rect.y), width: pct(rect.w), height: pct(rect.h) }}
        onPointerDown={(e) => onStart(e)}>
        {["nw", "ne", "sw", "se", "n", "s", "e", "w"].map((h) => (
          <span key={h} onPointerDown={(e) => onStart(e, h)}
            className="absolute h-3.5 w-3.5 rounded-full border-2 border-white bg-accent"
            style={{
              left: h.includes("w") ? -7 : h.includes("e") ? "calc(100% - 7px)" : "calc(50% - 7px)",
              top: h.includes("n") ? -7 : h.includes("s") ? "calc(100% - 7px)" : "calc(50% - 7px)",
              cursor: `${h}-resize`,
            }} />
        ))}
      </div>
    </>
  );
}

// What scrolls el up and down: the nearest box that scrolls, else the page.
function scrollerOf(el: HTMLElement): Element {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const y = getComputedStyle(p).overflowY;
    if ((y === "auto" || y === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return document.scrollingElement ?? document.documentElement;
}

// The editor as tall as the window under the site's header (and above a
// phone's tab bar): --pe-h on the shell. Once, when it opens, the page
// scrolls to put it right under the header, unless already scrolled past.
function useOneScreen(ref: React.RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const header = () => document.querySelector("[data-site-header]")?.getBoundingClientRect().height ?? 0;
    const fit = () => {
      const tab = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tabbar-h")) || 0;
      // innerHeight, not the visual viewport: a phone's keyboard coming up doesn't squash the editor.
      el.style.setProperty("--pe-h", `${Math.max(380, Math.floor(innerHeight - header() - tab - 12))}px`);
    };
    fit();
    const raf = requestAnimationFrame(() => {
      fit();
      const top = Math.round(el.getBoundingClientRect().top + scrollY - header() - 6);
      if (top > scrollY + 2) scrollTo({ top, behavior: "instant" as ScrollBehavior });
    });
    addEventListener("resize", fit);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener("resize", fit);
    };
  }, [ref]);
}

// A pinch's stretch taken off the page.
function unstretch(st: HTMLElement | null) {
  if (!st) return;
  st.style.transform = "";
  st.style.transformOrigin = "";
  st.style.willChange = "";
}
