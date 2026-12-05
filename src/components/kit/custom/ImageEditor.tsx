"use client";

// The Screenshot & Image Editor: a picture with layers that stay editable until it's saved,
// like a document. Text already in the picture (screenshots above all) is read on this
// device and can be clicked and retyped in place; new text gets a Word-style toolbar. Any
// part of the picture can be selected (a box or freehand) and moved, copied, deleted
// (filled from around it) or replaced; a colour can be picked and replaced. Shapes,
// arrows, pen and highlighter, blur, erase, numbered steps and pictures sit on top.
// Pinch or Ctrl + scroll zooms; two fingers, Space or the hand tool move around.

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useLayoutEffect } from "react";
import {
  AlignCenter, AlignLeft, AlignRight, ArrowUpRight, Bold, BringToFront, ChevronDown, ChevronUp, Circle, ClipboardCopy, Copy, CopyPlus, Crop, Download, Droplets, Eraser, Eye, EyeOff,
  FileUp, FlipHorizontal2, FlipVertical2, Hand, Hash, Highlighter, ImagePlus, Italic, Lasso, Lock, Maximize, Minus, MousePointer2, Move, Pencil, Pipette, Redo2, Replace, RotateCcw, RotateCw, ScanText, SendToBack,
  Square, SquareDashed, Strikethrough, Trash2, Type, Underline, Undo2, Unlock, ZoomIn, ZoomOut,
} from "lucide-react";
import type { KitTool, Out } from "@/lib/kit/types";
import { Result } from "../KitWorkspace";
import { clearHandoff, peekHandoff } from "../handoff";
import { N_, useKitT, type KitT } from "../words";
import { canvas, ctx, decode, draw, encode, extOf, rename, resample, type Cv, type Fmt } from "@/lib/kit/lib/img";
import { CARD_FONTS, cardFont } from "@/lib/kit/lib/fonts";
import {
  boxOfPts, colourAt, cutOut, firstBase, fit, fitInto, fontOf, hit, isLine, lines as textLines, local, newId, render, turns,
  type Align, type Box, type Hole, type ImageL, type Layer, type Pts, type TextL,
} from "@/lib/kit/lib/layers";
import { readLines, type Found } from "@/lib/kit/lib/textmatch";

type Adj = { b: number; c: number; s: number };
type Doc = { base: Cv; layers: Layer[]; adj: Adj };
type Tool = "select" | "area" | "lasso" | "pick" | "hand" | "text" | "rect" | "ellipse" | "arrow" | "line" | "pen" | "marker" | "blur" | "erase" | "step" | "crop";
// A part of the picture chosen with the box or freehand tool; `pts` as fractions of the box.
type Area = { box: Box; pts?: Pts };
type Drag =
  // `undo`: the picture before a part of it was lifted out to be moved (the drag started there).
  | { kind: "move"; id: string; x: number; y: number; from: Doc; moved: boolean; undo?: Doc }
  | { kind: "size"; id: string; h: string; from: Doc; o: Layer }
  | { kind: "turn"; id: string; from: Doc }
  | { kind: "end"; id: string; end: 1 | 2; from: Doc }
  | { kind: "make"; id: string; x: number; y: number; from: Doc }
  | { kind: "pen"; id: string; pts: [number, number][]; from: Doc }
  | { kind: "crop"; x: number; y: number }
  | { kind: "area"; x: number; y: number; pts: Pts | null }
  | { kind: "lift"; x: number; y: number; from: Doc; copy: boolean }
  | { kind: "pan"; x: number; y: number; left: number; top: number };

const TOOLS: [Tool, React.ReactNode, string, string][] = [
  ["select", <MousePointer2 key="v" size={16} />, N_("Select and move"), "V"], ["area", <SquareDashed key="m" size={16} />, N_("Select part of the picture"), "M"],
  ["lasso", <Lasso key="q" size={16} />, N_("Select freehand"), "Q"], ["pick", <Pipette key="i" size={16} />, N_("Pick and replace a colour"), "I"], ["hand", <Hand key="sp" size={16} />, N_("Move around"), "Space"],
  ["text", <Type key="t" size={16} />, N_("Text"), "T"], ["rect", <Square key="r" size={16} />, N_("Rectangle"), "R"],
  ["ellipse", <Circle key="o" size={16} />, N_("Ellipse"), "O"], ["arrow", <ArrowUpRight key="a" size={16} />, N_("Arrow"), "A"], ["line", <Minus key="l" size={16} />, N_("Line"), "L"],
  ["pen", <Pencil key="p" size={16} />, N_("Pen"), "P"], ["marker", <Highlighter key="h" size={16} />, N_("Highlighter"), "H"], ["blur", <Droplets key="b" size={16} />, N_("Blur or hide"), "B"],
  ["erase", <Eraser key="e" size={16} />, N_("Erase (fill from around)"), "E"], ["step", <Hash key="n" size={16} />, N_("Numbered step"), "N"], ["crop", <Crop key="c" size={16} />, N_("Crop"), "C"],
];
const NAMES: Record<Layer["kind"], string> = { text: N_("Text"), rect: N_("Rectangle"), ellipse: N_("Ellipse"), arrow: N_("Arrow"), line: N_("Line"), pen: N_("Drawing"), blur: N_("Blur"), erase: N_("Erased area"), step: N_("Step"), image: N_("Picture"), recolor: N_("Colour change"), star: N_("Star"), polygon: N_("Polygon"), bubble: N_("Callout"), clone: N_("Clone"), icon: N_("Sticker") };
// A layer's name in the list: its words for a text.
const nameOf = (l: Layer, t: KitT) => (l.kind === "text" ? (l.text.trim() || (l.cover ? t("Erased text") : t("Text"))) : l.kind === "step" ? t("Step {n}", { n: l.n }) : l.kind === "image" && l.hole ? t("Part of the picture") : t(NAMES[l.kind]));
const SWATCHES = ["#e11d48", "#f97316", "#facc15", "#16a34a", "#2563eb", "#7c3aed", "#111111", "#ffffff"];
// Tesseract's language codes; data is fetched on first use.
const LANGS: [string, string][] = [["eng", N_("English")], ["hin", N_("Hindi")], ["spa", N_("Spanish")], ["fra", N_("French")], ["deu", N_("German")], ["por", N_("Portuguese")], ["ita", N_("Italian")], ["nld", N_("Dutch")], ["rus", N_("Russian")], ["ara", N_("Arabic")], ["ben", N_("Bengali")], ["tam", N_("Tamil")], ["tel", N_("Telugu")], ["mar", N_("Marathi")], ["chi_sim", N_("Chinese (simplified)")], ["jpn", N_("Japanese")], ["kor", N_("Korean")], ["tur", N_("Turkish")], ["pol", N_("Polish")], ["ind", N_("Indonesian")], ["vie", N_("Vietnamese")]];
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
const FAMILY0 = '"Kit Arimo", sans-serif';
// Fonts beyond the ones served with the site: the site's own (by their CSS variables) and
// common ones a computer or phone has. A missing one falls back to the next in its list.
const MORE_FONTS: [string, string, string][] = [
  ["site", "AllKit sans (Geist)", "var:--font-geist-sans"], ["site-mono", "AllKit mono (Geist Mono)", "var:--font-geist-mono"],
  ["sys-arial", "Arial", "Arial, Helvetica, sans-serif"], ["sys-helvetica", "Helvetica", '"Helvetica Neue", Helvetica, Arial, sans-serif'],
  ["sys-segoe", "Segoe UI (Windows)", '"Segoe UI", system-ui, sans-serif'], ["sys-sf", "San Francisco (Apple)", '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif'],
  ["sys-roboto", "Roboto (Android)", 'Roboto, "Helvetica Neue", Arial, sans-serif'], ["sys-verdana", "Verdana", "Verdana, Geneva, sans-serif"],
  ["sys-tahoma", "Tahoma", "Tahoma, Verdana, sans-serif"], ["sys-trebuchet", "Trebuchet MS", '"Trebuchet MS", sans-serif'],
  ["sys-georgia", "Georgia", "Georgia, serif"], ["sys-times", "Times New Roman", '"Times New Roman", Times, serif'],
  ["sys-courier", "Courier New", '"Courier New", Courier, monospace'], ["sys-consolas", N_("Consolas or Menlo"), "Consolas, Menlo, Monaco, monospace"],
  ["sys-comic", "Comic Sans MS", '"Comic Sans MS", "Comic Neue", cursive'],
];
// The CSS family for a font key, loaded for `text` so the canvas draws with it.
async function familyOf(key: string, text: string, bold: boolean): Promise<string> {
  const more = MORE_FONTS.find((f) => f[0] === key);
  if (!more) return cardFont(key, text, bold ? 700 : 400);
  let family = more[2];
  if (family.startsWith("var:")) family = `${getComputedStyle(document.body).getPropertyValue(family.slice(4)).trim() || "system-ui"}, system-ui, sans-serif`;
  await document.fonts?.load(`${bold ? 700 : 400} 16px ${family}`, text || "Aa").catch(() => []);
  return family;
}
// Whether (u, v), as fractions of the box, is inside the outline.
function inside(pts: Pts, u: number, v: number) {
  let on = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) on = !on;
  }
  return on;
}
const inArea = (a: Area, x: number, y: number) => {
  const { x: bx, y: by, w, h } = a.box;
  if (x < bx || y < by || x > bx + w || y > by + h) return false;
  return !a.pts || inside(a.pts, (x - bx) / w, (y - by) / h);
};
// What the clipboard holds when a layer or part of the picture was copied here.
const CLIP_MARK = "AllKit editor layer";

// The longest side the preview is drawn at; saving always uses the full picture.
const PREVIEW = 2400;

function adjusted(base: Cv, a: Adj): Cv {
  if (!a.b && !a.c && !a.s) return base;
  const c = draw(base), g = ctx(c), img = g.getImageData(0, 0, c.width, c.height), d = img.data;
  const ck = (259 * (a.c * 2.55 + 255)) / (255 * (259 - a.c * 2.55)), bk = a.b * 2.55, sk = 1 + a.s / 100;
  for (let i = 0; i < d.length; i += 4) {
    let r = ck * (d[i] - 128) + 128 + bk, gg = ck * (d[i + 1] - 128) + 128 + bk, b = ck * (d[i + 2] - 128) + 128 + bk;
    const l = 0.299 * r + 0.587 * gg + 0.114 * b;
    r = l + (r - l) * sk; gg = l + (gg - l) * sk; b = l + (b - l) * sk;
    d[i] = r; d[i + 1] = gg; d[i + 2] = b;
  }
  g.putImageData(img, 0, 0);
  return c;
}

// ---------- whole-picture changes, carrying the layers along ----------

type Map2 = (x: number, y: number) => [number, number];
const boxOf = (m: Map2, b: Box): Box => { const [ax, ay] = m(b.x, b.y), [bx, by] = m(b.x + b.w, b.y + b.h); return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) }; };
// A freehand outline in box `b`, carried into the box `nb` it maps to.
const ptsOf = (m: Map2, b: Box, nb: Box, pts?: Pts): Pts | undefined => pts?.map(([px, py]) => { const [ax, ay] = m(b.x + px * b.w, b.y + py * b.h); return [(ax - nb.x) / (nb.w || 1), (ay - nb.y) / (nb.h || 1)]; });
const holeOf = (m: Map2, h: Hole): Hole => { const nb = boxOf(m, h); return { ...h, ...nb, pts: ptsOf(m, h, nb, h.pts) }; };
function carry(layers: Layer[], m: Map2, turn: number, mirror: "h" | "v" | null): Layer[] {
  return layers.map((l) => {
    if (isLine(l)) { const [ax, ay] = m(l.x, l.y), [bx, by] = m(l.x + l.w, l.y + l.h); return { ...l, x: ax, y: ay, w: bx - ax, h: by - ay }; }
    const cover = l.kind === "text" && l.cover ? { ...l.cover, ...boxOf(m, l.cover) } : undefined;
    if (!turns(l)) { const nb = boxOf(m, l); return (l.kind === "erase" || l.kind === "recolor") && l.pts ? { ...l, ...nb, pts: ptsOf(m, l, nb, l.pts) } : { ...l, ...nb }; }
    const [cx, cy] = m(l.x + l.w / 2, l.y + l.h / 2);
    const rot = mirror ? -l.rot : l.rot + turn;
    const next = { ...l, x: cx - l.w / 2, y: cy - l.h / 2, rot: ((rot % 360) + 360) % 360 } as Layer;
    if (next.kind === "pen" && mirror) next.pts = next.pts.map(([px, py]) => (mirror === "h" ? [1 - px, py] : [px, 1 - py]));
    if (next.kind === "image" && mirror) { const c = canvas(next.src.width, next.src.height), g = ctx(c); g.translate(mirror === "h" ? c.width : 0, mirror === "v" ? c.height : 0); g.scale(mirror === "h" ? -1 : 1, mirror === "v" ? -1 : 1); g.drawImage(next.src, 0, 0); next.src = c; }
    if (next.kind === "text" && cover) next.cover = cover;
    if (next.kind === "image" && next.hole) next.hole = holeOf(m, next.hole);
    return next;
  });
}
function rotateDoc(d: Doc, dir: 1 | -1): Doc {
  const W = d.base.width, H = d.base.height, c = canvas(H, W), g = ctx(c);
  g.translate(H / 2, W / 2); g.rotate((dir * Math.PI) / 2); g.drawImage(d.base, -W / 2, -H / 2);
  const m: Map2 = dir === 1 ? (x, y) => [H - y, x] : (x, y) => [y, W - x];
  return { ...d, base: c, layers: carry(d.layers, m, dir * 90, null) };
}
function flipDoc(d: Doc, h: boolean): Doc {
  const W = d.base.width, H = d.base.height, c = canvas(W, H), g = ctx(c);
  g.translate(h ? W : 0, h ? 0 : H); g.scale(h ? -1 : 1, h ? 1 : -1); g.drawImage(d.base, 0, 0);
  return { ...d, base: c, layers: carry(d.layers, h ? (x, y) => [W - x, y] : (x, y) => [x, H - y], 0, h ? "h" : "v") };
}
function shiftDoc(d: Doc, base: Cv, dx: number, dy: number): Doc {
  return { ...d, base, layers: carry(d.layers, (x, y) => [x + dx, y + dy], 0, null) };
}
function scaleDoc(d: Doc, w: number, h: number): Doc {
  const fx = w / d.base.width, fy = h / d.base.height, f = Math.sqrt(fx * fy);
  const layers = carry(d.layers, (x, y) => [x * fx, y * fy], 0, null).map((l) => {
    const s = { ...l } as Layer;
    // carry() already scaled the boxes of layers that don't turn (blur, erase, step); scaling
    // them twice shrank a blur off what it hid. Turning layers kept their size there.
    if (!isLine(s) && turns(s)) { const cx = s.x + s.w / 2, cy = s.y + s.h / 2; s.w *= fx; s.h *= fy; s.x = cx - s.w / 2; s.y = cy - s.h / 2; }
    if (s.kind === "text") { s.size *= f; s.ow *= f; s.ls *= f; return fit(s); }
    if (s.kind === "rect" || s.kind === "ellipse") { s.sw *= f; s.radius *= f; }
    if (s.kind === "arrow" || s.kind === "line" || s.kind === "pen") s.sw *= f;
    if (s.kind === "blur") s.amt *= f;
    if (s.kind === "step") s.h = s.w;
    return s;
  });
  return { ...d, base: resample(d.base, w, h), layers };
}

export default function ImageEditor({ tool: kit }: { tool: KitTool }) {
  const t = useKitT();
  const [file, setFile] = useState<File | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const docRef = useRef<Doc | null>(null);
  const past = useRef<Doc[]>([]), future = useRef<Doc[]>([]), lastKey = useRef<{ key: string; t: number } | null>(null);
  const [hist, setHist] = useState({ undo: 0, redo: 0 });
  const [sel, setSel] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [editing, setEditing] = useState<string | null>(null);
  const [found, setFound] = useState<Found[] | null>(null);
  const [ocr, setOcr] = useState<{ busy: boolean; msg: string; lang: string }>({ busy: false, msg: "", lang: "eng" });
  const ocrStop = useRef<AbortController | null>(null);
  const [cropBox, setCropBox] = useState<Box | null>(null);
  const [zoom, setZoom] = useState<"fit" | number>("fit");
  const [z, setZ] = useState(1);
  const [fontTick, setFontTick] = useState(0);
  // Styles new layers start with.
  const [ink, setInk] = useState("#e11d48");
  const [width, setWidth] = useState(0);
  const [blurMode, setBlurMode] = useState<"pixel" | "blur" | "solid">("pixel");
  const [save, setSave] = useState<{ fmt: Fmt | "pdf"; q: number; k: number }>({ fmt: "same", q: 92, k: 1 });
  const [area, setArea] = useState<Area | null>(null);
  const [pick, setPick] = useState({ from: "", to: "#2563eb", tol: 30, all: false });
  const [out, setOut] = useState<Out | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [note, setNote] = useState("");
  const view = useRef<HTMLCanvasElement>(null), stage = useRef<HTMLDivElement>(null), typing = useRef<HTMLTextAreaElement>(null);
  const drag = useRef<Drag | null>(null);
  const clip = useRef<Layer | null>(null);
  // Zoom and pan: the scrolling frame, the pointers down (two make a pinch), the picture point to
  // keep under the fingers or the mouse when the zoom changes, and Space held over the picture.
  const pane = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, [number, number]>());
  const pinch = useRef<{ d0: number; z0: number; pt: [number, number] } | null>(null);
  const anchor = useRef<{ px: number; py: number; cx: number; cy: number } | null>(null);
  const space = useRef(false), overStage = useRef(false);

  const W = doc?.base.width ?? 1, H = doc?.base.height ?? 1;
  const unit = Math.max(1, Math.round(Math.max(W, H) / 400));
  const stroke = width || Math.max(2, unit * 2);
  const base = useMemo(() => (doc ? adjusted(doc.base, doc.adj) : null), [doc]);
  const layer = doc?.layers.find((l) => l.id === sel) ?? null;

  // ---------- history ----------
  const show = (n: Doc) => { docRef.current = n; setDoc(n); };
  const record = (prev: Doc) => { past.current = [...past.current.slice(-59), prev]; future.current = []; setHist({ undo: past.current.length, redo: 0 }); };
  // `key`: changes with the same key close together (a slider being dragged) are one step to undo.
  const commit = useCallback((n: Doc, key?: string) => {
    const prev = docRef.current;
    if (!prev) return;
    const now = performance.now();
    if (!(key && lastKey.current?.key === key && now - lastKey.current.t < 900)) record(prev);
    lastKey.current = key ? { key, t: now } : null;
    show(n);
  }, []);
  const undo = () => { const p = past.current.pop(); if (!p || !docRef.current) return; future.current.push(docRef.current); show(p); lastKey.current = null; setHist({ undo: past.current.length, redo: future.current.length }); setEditing(null); };
  const redo = () => { const n = future.current.pop(); if (!n || !docRef.current) return; past.current.push(docRef.current); show(n); lastKey.current = null; setHist({ undo: past.current.length, redo: future.current.length }); };

  const setLayers = (f: (ls: Layer[]) => Layer[], key?: string) => { const d = docRef.current; if (d) commit({ ...d, layers: f(d.layers) }, key); };
  const patch = (id: string, p: Partial<Layer>, key?: string) =>
    setLayers((ls) => ls.map((l) => (l.id === id ? (l.kind === "text" ? fit({ ...l, ...p } as TextL) : ({ ...l, ...p } as Layer)) : l)), key ?? `${id}:${Object.keys(p).join()}`);

  // A text's font: loaded, then the text is measured again with it.
  const setFont = async (id: string, key: string, bold: boolean, text: string) => {
    const family = await familyOf(key, text, bold);
    const d = docRef.current;
    if (d) show({ ...d, layers: d.layers.map((l) => (l.id === id && l.kind === "text" ? fit({ ...l, font: key, family }) : l)) });
  };
  useEffect(() => {
    const f = () => setFontTick((n) => n + 1);
    document.fonts?.addEventListener?.("loadingdone", f);
    return () => document.fonts?.removeEventListener?.("loadingdone", f);
  }, []);

  // ---------- opening ----------
  const open = async (f?: File | null) => {
    if (!f) return;
    setErr(""); setOut(null); setNote("");
    try {
      const bmp = await decode(f), c = draw(bmp);
      bmp.close?.();
      past.current = []; future.current = []; setHist({ undo: 0, redo: 0 });
      show({ base: c, layers: [], adj: { b: 0, c: 0, s: 0 } });
      setFile(f); setSel(null); setEditing(null); setFound(null); setCropBox(null); setArea(null); setTool("select"); setZoom("fit");
      void cardFont("arimo", "Aa", 400);
    } catch (e) { setErr((e as Error).message || t("Couldn't open that image.")); }
  };
  // A picture handed over from another page ("Drop anything"): opened once, on arrival.
  const openHanded = useEffectEvent((f: File) => void open(f));
  useEffect(() => {
    const f = peekHandoff()?.files.find((x) => /^image\//.test(x.type) || /\.(heic|heif|tiff?|avif)$/i.test(x.name));
    clearHandoff();
    if (f) void Promise.resolve().then(() => openHanded(f));
  }, []);

  const addPicture = async (f?: File | null) => {
    const d = docRef.current;
    if (!f || !d) return;
    const bmp = await decode(f), src = draw(bmp);
    bmp.close?.();
    const k = Math.min(1, (d.base.width * 0.5) / src.width, (d.base.height * 0.5) / src.height), w = src.width * k, h = src.height * k;
    const l: Layer = { kind: "image", id: newId(), src, x: (d.base.width - w) / 2, y: (d.base.height - h) / 2, w, h, rot: 0, op: 100 };
    commit({ ...d, layers: [...d.layers, l] }); setSel(l.id); setTool("select");
  };

  // A part of the picture as a picture layer, cut to its outline. `hole`: its old place is
  // filled from around it (moved, not copied).
  const pieceOf = (a: Area, hole: boolean): ImageL => {
    const b = { x: Math.round(a.box.x), y: Math.round(a.box.y), w: Math.max(1, Math.round(a.box.w)), h: Math.max(1, Math.round(a.box.h)) };
    return { kind: "image", id: newId(), src: cutOut(base ?? docRef.current!.base, b, a.pts), ...b, rot: 0, op: 100, hole: hole ? { ...b, fill: "auto", pts: a.pts } : undefined };
  };

  // Pasting: a picture opens (or, once one is open, goes on top); a copied layer or part comes back.
  // Copying a layer or part puts a mark on the clipboard, so a picture copied earlier elsewhere
  // doesn't come back instead of it.
  useEffect(() => {
    const mine = (e: ClipboardEvent) => !(e.target as HTMLElement | null)?.closest("input, textarea, [contenteditable]") && !!docRef.current;
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest("input, textarea, [contenteditable]")) return;
      const c = clip.current, d = docRef.current, marked = e.clipboardData?.getData("text/plain") === CLIP_MARK;
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (f && !(marked && c)) { e.preventDefault(); if (d) void addPicture(f); else void open(f); return; }
      // Other words copied since: they're not for the picture.
      if (c && d && (marked || !e.clipboardData?.getData("text/plain"))) { e.preventDefault(); const n ={ ...c, id: newId(), x: c.x + 20 * unit, y: c.y + 20 * unit, ...(c.kind === "image" ? { hole: undefined } : {}) } as Layer; clip.current = n; commit({ ...d, layers: [...d.layers, n] }); setSel(n.id); setTool("select"); setArea(null); }
    };
    const onCopy = (cut: boolean) => (e: ClipboardEvent) => {
      if (!mine(e) || window.getSelection()?.toString()) return;
      const l = docRef.current!.layers.find((x) => x.id === sel);
      const c = area ? pieceOf(area, false) : l ?? null;
      if (!c) return;
      e.preventDefault();
      e.clipboardData?.setData("text/plain", CLIP_MARK);
      clip.current = c;
      if (cut) { if (area) eraseArea(); else if (l && !l.locked) remove(l.id); }
    };
    const copy = onCopy(false), cut = onCopy(true);
    document.addEventListener("paste", onPaste);
    document.addEventListener("copy", copy);
    document.addEventListener("cut", cut);
    return () => { document.removeEventListener("paste", onPaste); document.removeEventListener("copy", copy); document.removeEventListener("cut", cut); };
  });

  // ---------- painting ----------
  useEffect(() => {
    const v = view.current;
    if (!doc || !base || !v) return;
    const h = setTimeout(() => {
      const k = Math.min(1, PREVIEW / Math.max(W, H));
      const c = render(base, editing ? doc.layers.map((l) => (l.id === editing && l.kind === "text" ? { ...l, text: "" } : l)) : doc.layers, k);
      if (v.width !== c.width || v.height !== c.height) { v.width = c.width; v.height = c.height; }
      v.getContext("2d")!.drawImage(c, 0, 0);
    }, 0);
    return () => clearTimeout(h);
  }, [doc, base, editing, W, H, fontTick]);
  // Screen pixels per picture pixel, for the handles and the typing box.
  useEffect(() => {
    const v = view.current;
    if (!v || !doc) return;
    const ro = new ResizeObserver(() => setZ(v.clientWidth / W));
    ro.observe(v);
    return () => ro.disconnect();
  }, [doc, W]);

  // ---------- pointer ----------
  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = view.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };
  const tol = 6 / Math.max(z, 0.01);

  // ---------- zoom and pan ----------
  // A new zoom keeps the picture point (px, py) under the screen point (cx, cy).
  const zoomAt = (nz: number, cx: number, cy: number, pt?: [number, number]) => {
    if (!view.current) return;
    const [px, py] = pt ?? at({ clientX: cx, clientY: cy });
    anchor.current = { px, py, cx, cy };
    setZoom(Math.min(8, Math.max(0.05, nz)));
  };
  const zoomBy = (f: number) => { const r = pane.current?.getBoundingClientRect(); if (r) zoomAt((zoom === "fit" ? z : zoom) * f, r.left + r.width / 2, r.top + r.height / 2); };
  useLayoutEffect(() => {
    const a = anchor.current, v = view.current, p = pane.current;
    anchor.current = null;
    if (!a || !v || !p) return;
    const r = v.getBoundingClientRect(), k = r.width / W;
    p.scrollLeft += r.left + a.px * k - a.cx;
    p.scrollTop += r.top + a.py * k - a.cy;
  }, [zoom, W]);
  // Ctrl or ⌘ + scroll zooms (a trackpad pinch arrives this way too).
  useEffect(() => {
    const p = pane.current;
    if (!p) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !docRef.current) return;
      e.preventDefault();
      zoomAt((zoom === "fit" ? z : zoom) * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.006), e.clientX, e.clientY);
    };
    p.addEventListener("wheel", onWheel, { passive: false });
    return () => p.removeEventListener("wheel", onWheel);
  });

  const startEdit = (id: string) => { setSel(id); setEditing(id); };
  // The typing box takes the keys as soon as it shows, with its words selected: before it is
  // painted, so a key pressed the moment it appears isn't lost.
  useLayoutEffect(() => { if (editing) { typing.current?.focus(); typing.current?.select(); } }, [editing]);
  const stopEdit = () => {
    const id = editing, d = docRef.current;
    setEditing(null);
    if (!id || !d) return;
    const l = d.layers.find((x) => x.id === id);
    // Empty new text goes; emptied original text stays as an erased place.
    if (l?.kind === "text" && !l.text.trim() && !l.cover) { show({ ...d, layers: d.layers.filter((x) => x.id !== id) }); setSel(null); }
  };

  const fromFound = async (f: Found) => {
    const d = docRef.current;
    if (!d) return;
    const family = await cardFont("arimo", f.text, f.bold ? 700 : 400);
    let nt: TextL = {
      kind: "text", id: newId(), text: f.text, font: "arimo", family, size: f.size, weight: f.bold ? 700 : 400, italic: false, under: false, strike: false, color: f.ink, bg: "",
      align: "left", lh: 1.2, ls: 0, outline: "", ow: 0, shadow: false, fit: "auto", rot: 0, op: 100, x: f.x + Math.max(1, f.size * 0.08), y: 0, w: f.w, h: 0,
      cover: { x: f.x, y: f.y, w: f.w, h: f.h, fill: "auto" },
    };
    nt.y = f.base - firstBase(nt);
    // Spaced to the original's width, so unchanged words sit where they were.
    const natural = textLines(nt).widths[0] ?? 0, want = f.w - 2 * Math.max(1, f.size * 0.08), n = [...f.text].length;
    if (n > 1 && natural > 0) nt.ls = Math.max(-f.size * 0.08, Math.min(f.size * 0.15, (want - natural) / (n - 1)));
    nt = fit(nt);
    // Added to the picture as it is after the font came: a change made meanwhile stays, and a
    // turned, cropped or new picture no longer has this line where it was.
    const now = docRef.current;
    if (!now || now.base !== d.base) return;
    commit({ ...now, layers: [...now.layers, nt] });
    setFound((list) => list?.filter((x) => x.id !== f.id) ?? null);
    startEdit(nt.id);
  };

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = docRef.current;
    if (!d || e.button > 1) return;
    const target = e.target as HTMLElement;
    if (target.closest("textarea")) return;
    pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    e.currentTarget.setPointerCapture(e.pointerId);
    // A second finger: what the first began is undone, and the two pinch and move the view.
    if (pointers.current.size >= 2) {
      const g = drag.current;
      if (g && "from" in g) show(("undo" in g && g.undo) || g.from);
      drag.current = null;
      if (pointers.current.size === 2) {
        const [[ax, ay], [bx, by]] = [...pointers.current.values()], cx = (ax + bx) / 2, cy = (ay + by) / 2;
        pinch.current = { d0: Math.max(10, Math.hypot(bx - ax, by - ay)), z0: zoom === "fit" ? z : zoom, pt: at({ clientX: cx, clientY: cy }) };
      }
      return;
    }
    if (editing) stopEdit();
    const [x, y] = at(e);
    if (tool === "hand" || space.current || e.button === 1) {
      const p = pane.current;
      if (p) drag.current = { kind: "pan", x: e.clientX, y: e.clientY, left: p.scrollLeft, top: p.scrollTop };
      return;
    }
    if (tool === "pick") {
      const v = view.current!, c = colourAt(v, (x * v.width) / W, (y * v.height) / H);
      if (layer?.kind === "recolor") patch(layer.id, { from: c }, `${layer.id}:from`);
      else setPick((p) => ({ ...p, from: c }));
      return;
    }
    if (tool === "area" || tool === "lasso") {
      // Inside the chosen part: dragging moves it out (Alt: a copy of it). Elsewhere: a new part.
      if (area && inArea(area, x, y)) { drag.current = { kind: "lift", x, y, from: d, copy: e.altKey }; return; }
      const cx = Math.max(0, Math.min(W, x)), cy = Math.max(0, Math.min(H, y));
      drag.current = { kind: "area", x: cx, y: cy, pts: tool === "lasso" ? [[cx, cy]] : null };
      setArea(null); setSel(null);
      return;
    }
    const handle = target.dataset.h;
    if (handle && sel) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const o = d.layers.find((l) => l.id === sel)!;
      drag.current = handle === "rot" ? { kind: "turn", id: sel, from: d } : handle === "p1" || handle === "p2" ? { kind: "end", id: sel, end: handle === "p1" ? 1 : 2, from: d } : { kind: "size", id: sel, h: handle, from: d, o };
      return;
    }
    if (tool === "crop") { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { kind: "crop", x, y }; setCropBox({ x, y, w: 0, h: 0 }); return; }
    if (tool === "select" || tool === "text") {
      const l = hit(d.layers, x, y, tol);
      if (l && !l.locked) {
        if (tool === "text" && l.kind === "text") { startEdit(l.id); return; }
        e.currentTarget.setPointerCapture(e.pointerId);
        setSel(l.id); drag.current = { kind: "move", id: l.id, x, y, from: d, moved: false };
        return;
      }
      const f = found?.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
      if (f) { void fromFound(f); return; }
      if (tool === "select") { setSel(null); return; }
      // A new text where clicked.
      const size = Math.max(14, Math.round(Math.max(W, H) / 28));
      const nt = fit({ kind: "text", id: newId(), text: "", font: "arimo", family: FAMILY0, size, weight: 700, italic: false, under: false, strike: false, color: ink, bg: "", align: "left", lh: 1.2, ls: 0, outline: "", ow: 0, shadow: false, fit: "auto", rot: 0, op: 100, x, y: y - size * 0.6, w: 0, h: 0 });
      commit({ ...d, layers: [...d.layers, nt] }); setTool("select"); startEdit(nt.id);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const id = newId(), common = { id, x, y, w: 0, h: 0, rot: 0, op: 100 };
    let l: Layer;
    if (tool === "step") {
      const n = Math.max(0, ...d.layers.map((s) => (s.kind === "step" ? s.n : 0))) + 1, r = Math.max(14, unit * 14);
      l = { ...common, kind: "step", n, color: ink, x: x - r, y: y - r, w: r * 2, h: r * 2 };
      commit({ ...d, layers: [...d.layers, l] }); setSel(id);
      return;
    }
    if (tool === "pen" || tool === "marker") {
      const marker = tool === "marker";
      l = { ...common, kind: "pen", pts: [[0, 0]], color: marker && ink === "#e11d48" ? "#facc15" : ink, sw: marker ? stroke * 6 : stroke, brush: marker ? "highlighter" : "pen" };
      drag.current = { kind: "pen", id, pts: [[x, y]], from: d };
    } else {
      if (tool === "rect" || tool === "ellipse") l = { ...common, kind: tool, stroke: ink, fill: "", sw: stroke, radius: tool === "rect" ? unit * 4 : 0, dash: false, shadow: false };
      else if (tool === "arrow" || tool === "line") l = { ...common, kind: tool, color: ink, sw: stroke, head: tool === "arrow" ? "end" : "none", dash: false, shadow: false };
      else if (tool === "blur") l = { ...common, kind: "blur", mode: blurMode, amt: Math.max(8, unit * 10), color: "#111111" };
      else l = { ...common, kind: "erase", fill: "auto" };
      drag.current = { kind: "make", id, x, y, from: d };
    }
    show({ ...d, layers: [...d.layers, l] }); setSel(id);
  };

  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    const pz = pinch.current;
    if (pz) {
      const ps = [...pointers.current.values()];
      if (ps.length < 2) return;
      const [[ax, ay], [bx, by]] = ps;
      zoomAt((pz.z0 * Math.hypot(bx - ax, by - ay)) / pz.d0, (ax + bx) / 2, (ay + by) / 2, pz.pt);
      return;
    }
    const g = drag.current, d = docRef.current;
    if (!g || !d) return;
    if (g.kind === "pan") { const p = pane.current; if (p) { p.scrollLeft = g.left - (e.clientX - g.x); p.scrollTop = g.top - (e.clientY - g.y); } return; }
    const [x, y] = at(e);
    const put = (id: string, f: (l: Layer) => Layer) => show({ ...d, layers: d.layers.map((l) => (l.id === id ? f(l) : l)) });
    if (g.kind === "area") {
      const cx = Math.max(0, Math.min(W, x)), cy = Math.max(0, Math.min(H, y));
      if (g.pts) {
        const last = g.pts[g.pts.length - 1];
        if (Math.hypot(cx - last[0], cy - last[1]) < tol / 3) return;
        g.pts.push([cx, cy]);
        if (g.pts.length > 2) setArea(boxOfPts(g.pts));
      } else setArea({ box: { x: Math.min(g.x, cx), y: Math.min(g.y, cy), w: Math.abs(cx - g.x), h: Math.abs(cy - g.y) } });
    } else if (g.kind === "lift") {
      if (!area || Math.hypot(x - g.x, y - g.y) < tol) return;
      const l = pieceOf(area, !g.copy), withL = { ...g.from, layers: [...g.from.layers, l] };
      drag.current = { kind: "move", id: l.id, x: g.x, y: g.y, from: withL, moved: true, undo: g.from };
      setArea(null); setSel(l.id);
      show({ ...withL, layers: withL.layers.map((q) => (q.id === l.id ? { ...l, x: l.x + x - g.x, y: l.y + y - g.y } : q)) });
    } else if (g.kind === "crop") {
      const x0 = Math.max(0, Math.min(g.x, x)), y0 = Math.max(0, Math.min(g.y, y));
      setCropBox({ x: x0, y: y0, w: Math.min(W, Math.max(g.x, x)) - x0, h: Math.min(H, Math.max(g.y, y)) - y0 });
    } else if (g.kind === "move") {
      g.moved = true;
      const o = g.from.layers.find((l) => l.id === g.id)!;
      put(g.id, () => ({ ...o, x: o.x + x - g.x, y: o.y + y - g.y }) as Layer);
    } else if (g.kind === "make") {
      put(g.id, (l) => {
        let w = x - g.x, h = y - g.y;
        if (e.shiftKey && !isLine(l)) { const s = Math.max(Math.abs(w), Math.abs(h)); w = s * Math.sign(w || 1); h = s * Math.sign(h || 1); }
        if (e.shiftKey && isLine(l)) { const a = Math.round(Math.atan2(h, w) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(w, h); w = len * Math.cos(a); h = len * Math.sin(a); }
        if (isLine(l)) return { ...l, w, h };
        return { ...l, x: Math.min(g.x, g.x + w), y: Math.min(g.y, g.y + h), w: Math.abs(w), h: Math.abs(h) };
      });
    } else if (g.kind === "pen") {
      g.pts.push([x, y]);
      const xs = g.pts.map((p) => p[0]), ys = g.pts.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(1, Math.max(...xs) - x0), h = Math.max(1, Math.max(...ys) - y0);
      put(g.id, (l) => ({ ...l, x: x0, y: y0, w, h, pts: g.pts.map(([px, py]) => [(px - x0) / w, (py - y0) / h]) }) as Layer);
    } else if (g.kind === "end") {
      put(g.id, (l) => (g.end === 1 ? { ...l, x, y, w: l.x + l.w - x, h: l.y + l.h - y } : { ...l, w: x - l.x, h: y - l.y }));
    } else if (g.kind === "turn") {
      put(g.id, (l) => {
        let a = (Math.atan2(y - (l.y + l.h / 2), x - (l.x + l.w / 2)) * 180) / Math.PI + 90;
        a = e.shiftKey ? Math.round(a / 15) * 15 : Math.abs(a - Math.round(a / 90) * 90) < 3 ? Math.round(a / 90) * 90 : a;
        return { ...l, rot: Math.round(((a % 360) + 360) % 360) };
      });
    } else if (g.kind === "size") {
      const o = g.o, [lx, ly] = local(o, x, y), hd = g.h;
      // The opposite edges stay put, in the layer's own (unturned) frame.
      let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
      if (hd.includes("w")) x0 = Math.min(lx, x1 - 2); if (hd.includes("e")) x1 = Math.max(lx, x0 + 2);
      if (hd.includes("n")) y0 = Math.min(ly, y1 - 2); if (hd.includes("s")) y1 = Math.max(ly, y0 + 2);
      const keep = o.kind === "image" || o.kind === "step" || (o.kind === "text" && hd.length === 2) ? !e.shiftKey : e.shiftKey && hd.length === 2;
      if (keep && hd.length === 2) {
        const k = Math.max((x1 - x0) / o.w, (y1 - y0) / o.h), nw = o.w * k, nh = o.h * k;
        if (hd.includes("w")) x0 = x1 - nw; else x1 = x0 + nw;
        if (hd.includes("n")) y0 = y1 - nh; else y1 = y0 + nh;
      }
      // Back to the picture's frame: the new centre turned about the old one.
      const ocx = o.x + o.w / 2, ocy = o.y + o.h / 2, ncx = (x0 + x1) / 2, ncy = (y0 + y1) / 2, a = (o.rot * Math.PI) / 180;
      const cx = ocx + (ncx - ocx) * Math.cos(a) - (ncy - ocy) * Math.sin(a), cy = ocy + (ncx - ocx) * Math.sin(a) + (ncy - ocy) * Math.cos(a);
      const w = x1 - x0, h = y1 - y0;
      put(g.id, () => {
        if (o.kind === "text") {
          // Corners scale the letters; the sides set the width the words wrap in.
          const nt = hd.length === 2 ? fit({ ...o, size: Math.max(4, o.size * (w / o.w)), ow: o.ow * (w / o.w) }) : fit({ ...o, fit: "box", w });
          return { ...nt, x: cx - nt.w / 2, y: cy - nt.h / 2 };
        }
        return { ...o, x: cx - w / 2, y: cy - h / 2, w, h } as Layer;
      });
    }
  };

  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pinch.current) { if (pointers.current.size < 2) pinch.current = null; return; }
    const g = drag.current, d = docRef.current;
    drag.current = null;
    if (!g || !d || g.kind === "crop" || g.kind === "pan" || g.kind === "lift") return;
    if (g.kind === "area") { setArea((a) => (a && a.box.w >= 3 && a.box.h >= 3 ? a : null)); return; }
    if (g.kind === "move" && !g.moved) return;
    if (g.kind === "move" && g.undo) { record(g.undo); lastKey.current = null; setTool("select"); return; }
    const l = d.layers.find((x) => x.id === ("id" in g ? g.id : ""));
    // Too small to be meant: a click with a shape tool makes a standard-sized one.
    if (g.kind === "make" && l && Math.hypot(l.w, l.h) < 4 / Math.max(z, 0.01)) {
      const s = unit * 60;
      const sized = isLine(l) ? { ...l, w: s * 1.5, h: -s } : { ...l, x: l.x - s, y: l.y - s * 0.6, w: s * 2, h: s * 1.2 };
      show({ ...d, layers: d.layers.map((x) => (x.id === l.id ? sized : x)) });
    }
    record(g.from);
    lastKey.current = null;
    if (g.kind === "make") setTool("select");
  };

  // ---------- keys ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (!docRef.current || el.closest("input, textarea, select, [contenteditable]")) return;
      const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
      if (mod && k === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && k === "y") { e.preventDefault(); redo(); return; }
      const l = docRef.current.layers.find((x) => x.id === sel);
      if (mod && k === "d" && (l || area)) { e.preventDefault(); if (l) duplicate(l); else liftArea(true); return; }
      // Kept here too, for browsers that send no copy event when nothing on the page is selected.
      if (mod && k === "c" && (l || area)) { clip.current = area ? pieceOf(area, false) : l!; return; }
      // Space held over the picture: drag to move around, whatever the tool.
      if (k === " " && overStage.current) { e.preventDefault(); space.current = true; return; }
      if (mod || e.altKey) return;
      if (k === "delete" || k === "backspace") {
        if (l && !l.locked) { e.preventDefault(); remove(l.id); } else if (!l && area) { e.preventDefault(); eraseArea(); }
        return;
      }
      if (l && k === "enter" && l.kind === "text") { e.preventDefault(); startEdit(l.id); return; }
      if (k === "escape") { setSel(null); setCropBox(null); setArea(null); setTool("select"); return; }
      if (l && k.startsWith("arrow") && !l.locked) {
        e.preventDefault();
        const s = (e.shiftKey ? 10 : 1) * unit, dx = k === "arrowleft" ? -s : k === "arrowright" ? s : 0, dy = k === "arrowup" ? -s : k === "arrowdown" ? s : 0;
        patch(l.id, { x: l.x + dx, y: l.y + dy }, `${l.id}:nudge`);
        return;
      }
      const tl = TOOLS.find((x) => x[3].toLowerCase() === k);
      if (tl) chooseTool(tl[0]);
    };
    const onKeyUp = (e: KeyboardEvent) => { if (e.key === " ") space.current = false; };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("keyup", onKeyUp); };
  });

  const chooseTool = (id: Tool) => {
    setTool(id);
    if (id !== "crop") setCropBox(null);
    if (id === "crop" || id === "area" || id === "lasso" || (id === "pick" && layer?.kind !== "recolor")) setSel(null);
    if (!["area", "lasso", "pick", "hand"].includes(id)) setArea(null);
  };

  const remove = (id: string) => { setLayers((ls) => ls.filter((l) => l.id !== id)); setSel(null); };
  // A new layer, selected. `keepTool`: the tool stays (the colour picker can go on picking for it).
  const add = (l: Layer, keepTool = false) => { const d = docRef.current; if (!d) return; commit({ ...d, layers: [...d.layers, l] }); setSel(l.id); if (!keepTool) setTool("select"); };

  // ---------- a part of the picture ----------
  // Moved out (to drag, resize or turn) or copied, as a picture layer.
  const liftArea = (copy: boolean) => {
    if (!area) return;
    const l = pieceOf(area, !copy);
    if (copy) { l.x += 16 * unit; l.y += 16 * unit; }
    add(l); setArea(null);
  };
  // Gone: its place filled from what's around it.
  const eraseArea = () => {
    if (!area) return;
    add({ kind: "erase", id: newId(), ...area.box, rot: 0, op: 100, fill: "auto", pts: area.pts }); setArea(null);
  };
  // Another picture in its place, filling it.
  const replaceArea = async (f?: File | null) => {
    const a = area;
    if (!a || !f) return;
    try {
      const bmp = await decode(f), src = draw(bmp);
      bmp.close?.();
      const b = { x: Math.round(a.box.x), y: Math.round(a.box.y), w: Math.max(1, Math.round(a.box.w)), h: Math.max(1, Math.round(a.box.h)) };
      add({ kind: "image", id: newId(), src: fitInto(src, b, a.pts), ...b, rot: 0, op: 100, hole: { ...b, fill: "auto", pts: a.pts } }); setArea(null);
    } catch (e) { setErr((e as Error).message || t("Couldn't open that picture.")); }
  };
  const blurArea = () => { if (area) { add({ kind: "blur", id: newId(), ...area.box, rot: 0, op: 100, mode: blurMode, amt: Math.max(8, unit * 10), color: "#111111" }); setArea(null); } };
  const applyRecolor = () => {
    if (!pick.from) return;
    const part = area && !pick.all ? area : null;
    add({ kind: "recolor", id: newId(), ...(part ? part.box : { x: 0, y: 0, w: W, h: H }), rot: 0, op: 100, from: pick.from, to: pick.to, tol: pick.tol, pts: part?.pts }, true);
  };
  // A picture layer's picture swapped for another, in the same box (and outline).
  const replacePic = async (l: ImageL, f?: File | null) => {
    if (!f) return;
    try {
      const bmp = await decode(f), src = draw(bmp);
      bmp.close?.();
      patch(l.id, { src: fitInto(src, { x: 0, y: 0, w: l.src.width, h: l.src.height }, l.hole?.pts) } as Partial<Layer>);
    } catch (e) { setErr((e as Error).message || t("Couldn't open that picture.")); }
  };
  const duplicate = (l: Layer) => { const n = { ...l, id: newId(), x: l.x + 16 * unit, y: l.y + 16 * unit, ...(l.kind === "image" ? { hole: undefined } : {}) } as Layer; setLayers((ls) => [...ls, n]); setSel(n.id); };
  const reorder = (id: string, to: "up" | "down" | "top" | "bottom") => setLayers((ls) => {
    const i = ls.findIndex((l) => l.id === id), l = ls[i], rest = ls.filter((x) => x.id !== id);
    const j = to === "top" ? rest.length : to === "bottom" ? 0 : Math.max(0, Math.min(rest.length, i + (to === "up" ? 1 : -1)));
    return [...rest.slice(0, j), l, ...rest.slice(j)];
  });

  // A reading still going would land its lines where the text was before: it stops.
  const whole = (f: (d: Doc) => Doc) => { const d = docRef.current; if (d) { ocrStop.current?.abort(); commit(f(d)); setFound(null); setCropBox(null); setArea(null); } };
  const cropTo = (b: Box) => whole((d) => { const c = canvas(Math.max(1, Math.round(b.w)), Math.max(1, Math.round(b.h))); ctx(c).drawImage(d.base, -Math.round(b.x), -Math.round(b.y)); return shiftDoc(d, c, -Math.round(b.x), -Math.round(b.y)); });
  const applyCrop = () => { const b = cropBox; if (!b || b.w < 2 || b.h < 2) return; cropTo(b); setTool("select"); };

  async function readText() {
    const d = docRef.current;
    if (!d || !base) return;
    ocrStop.current?.abort();
    const ac = new AbortController();
    ocrStop.current = ac;
    setOcr((o) => ({ ...o, busy: true, msg: t("Reading the text in the picture… The first time also fetches the reader.") }));
    try {
      const list = await readLines(base, ocr.lang, ac.signal);
      // Not for this picture any more (turned, cropped, another opened) or a newer reading started.
      if (ac.signal.aborted || ocrStop.current !== ac || docRef.current?.base !== d.base) { setOcr((o) => ({ ...o, busy: false, msg: "" })); return; }
      setFound(list);
      setTool("select");
      setOcr((o) => ({ ...o, busy: false, msg: list.length ? t("Found {n|one:# line|other:# lines} of text. Click any of them to change it.", { n: list.length }) : t("No text found. Try another language, or a sharper picture.") }));
    } catch (e) {
      setOcr((o) => ({ ...o, busy: false, msg: ac.signal.aborted ? t("Stopped.") : t("Couldn't read the text: {error}", { error: (e as Error).message }) }));
    }
  }

  async function saveIt(copy = false) {
    const d = docRef.current;
    if (!d || !base || !file) return;
    setBusy(true); setErr(""); setNote("");
    const draw = async () => {
      await new Promise((r) => setTimeout(r, 20));
      const c = render(base, d.layers, 1);
      return save.k !== 1 ? resample(c, Math.max(1, Math.round(c.width * save.k)), Math.max(1, Math.round(c.height * save.k))) : c;
    };
    try {
      if (copy) {
        // The clipboard gets the picture to come within the click itself: Safari refuses a
        // write that starts after an await.
        const png = draw().then((c) => c.convertToBlob({ type: "image/png" }));
        await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
        setNote(t("Copied. Paste it anywhere."));
        return;
      }
      const c = await draw();
      if (save.fmt === "pdf") {
        // One page the size of the picture (at 96 pixels to the inch), the picture kept sharp as PNG.
        const { PDFDocument } = await import("pdf-lib");
        const pdf = await PDFDocument.create(), png = await pdf.embedPng(new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer()));
        pdf.addPage([c.width * 0.75, c.height * 0.75]).drawImage(png, { x: 0, y: 0, width: c.width * 0.75, height: c.height * 0.75 });
        pdf.setTitle(file.name.replace(/\.[^.]+$/, ""));
        setOut({ pdf: new Blob([(await pdf.save()) as BlobPart], { type: "application/pdf" }), name: rename(file.name, "pdf", "-edited"), note: `${c.width} × ${c.height} px` });
        return;
      }
      const f: Fmt = save.fmt === "same" ? (/jpe?g/i.test(file.type) ? "jpeg" : /webp/.test(file.type) ? "webp" : "png") : save.fmt;
      const blob = await encode(c, f, save.q / 100);
      setOut({ image: blob, name: rename(file.name, extOf(f), "-edited"), note: `${c.width} × ${c.height} px` });
    } catch (e) { setErr(copy ? t("Couldn't copy: {error}. Save it instead.", { error: (e as Error).message }) : (e as Error).message); } finally { setBusy(false); }
  }

  // ---------- screens ----------
  if (!doc || !base) return (
    <div className="grid gap-4">
      <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void open(e.dataTransfer.files[0]); }} className="dropzone grid cursor-pointer place-items-center gap-3 rounded-[24px] border-2 border-dashed border-line bg-surface p-10 text-center">
        <FileUp size={28} className="text-muted" />
        <span className="btn btn-primary">{t("Choose a picture")}</span>
        <span className="text-[14px] text-muted">{t("A screenshot, photo or any picture. Drop it here or paste it (Ctrl+V or ⌘V), then change anything in it. It never leaves your device.")}</span>
        <input type="file" accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {err && <Result out={{ error: err }} tool={kit} />}
    </div>
  );

  const txt = layer?.kind === "text" ? layer : null;
  const ed = editing ? doc.layers.find((l) => l.id === editing) : null;
  const tx = ed?.kind === "text" ? ed : null;
  const cssW = zoom === "fit" ? undefined : W * zoom;
  const cursor = tool === "select" ? "" : tool === "hand" ? "cursor-grab" : tool === "text" ? "cursor-text" : "cursor-crosshair";
  const toolBtn = ([id, icon, label, key]: (typeof TOOLS)[number]) => (
    <button key={id} type="button" aria-pressed={tool === id} title={`${t(label)} (${key})`} aria-label={t(label)} onClick={() => chooseTool(id)}
      className={`icon-btn h-9 w-9 shrink-0 ${tool === id ? "bg-brand text-brand-ink" : ""}`}>{icon}</button>
  );
  const sep = <span className="mx-1 h-6 w-px shrink-0 bg-line" />;
  const act = "btn h-9 justify-start gap-2 px-2.5 text-[13px]";

  return (
    <div className="ie flex flex-col gap-3">
      {/* On a phone the picture comes first and the tools stay at the bottom of the screen while it's in view. */}
      <div className="ie-bar flex items-center gap-1.5 overflow-x-auto pb-1 max-lg:sticky max-lg:bottom-0 max-lg:z-20 max-lg:order-2 max-lg:-mx-1 max-lg:border-t max-lg:border-line max-lg:bg-surface max-lg:px-1 max-lg:pt-1.5 lg:flex-wrap lg:overflow-visible" role="toolbar" aria-label={t("Tools")}>
        {TOOLS.map(toolBtn)}
        {sep}
        <button type="button" className="btn h-9 shrink-0 gap-2 px-3" onClick={readText} disabled={ocr.busy} title={t("Find the text already in the picture, to change it")}><ScanText size={16} />{ocr.busy ? t("Reading…") : t("Edit text in picture")}</button>
        <label className="icon-btn h-9 w-9 shrink-0 cursor-pointer" title={t("Add a picture on top (or paste one)")} aria-label={t("Add a picture on top")}><ImagePlus size={16} /><input type="file" accept="image/*" className="sr-only" onChange={(e) => { void addPicture(e.target.files?.[0]); e.target.value = ""; }} /></label>
        {sep}
        <button type="button" className="icon-btn h-9 w-9 shrink-0" aria-label={t("Undo")} title={t("Undo (Ctrl+Z)")} disabled={!hist.undo} onClick={undo}><Undo2 size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9 shrink-0" aria-label={t("Redo")} title={t("Redo (Ctrl+Shift+Z or Ctrl+Y)")} disabled={!hist.redo} onClick={redo}><Redo2 size={16} /></button>
        {sep}
        <button type="button" className="icon-btn h-9 w-9 shrink-0" aria-label={t("Zoom out")} title={t("Zoom out (Ctrl + scroll, or pinch)")} onClick={() => zoomBy(1 / 1.25)}><ZoomOut size={16} /></button>
        <button type="button" className="pill h-9 shrink-0 px-2 tabular" onClick={() => setZoom(zoom === "fit" ? 1 : "fit")} title={t("Fit or actual size")}>{zoom === "fit" ? t("Fit") : `${Math.round(zoom * 100)}%`}</button>
        <button type="button" className="icon-btn h-9 w-9 shrink-0" aria-label={t("Zoom in")} title={t("Zoom in (Ctrl + scroll, or pinch)")} onClick={() => zoomBy(1.25)}><ZoomIn size={16} /></button>
        <span className="ms-auto shrink-0 ps-2 text-[13px] text-muted tabular">{W} × {H}</span>
      </div>
      {(ocr.msg || found?.length) ? (
        <p className="flex flex-wrap items-center gap-2 text-[14px] text-muted max-lg:order-3" aria-live="polite">
          {ocr.msg}
          {ocr.busy && <button type="button" className="pill h-7 px-2" onClick={() => ocrStop.current?.abort()}>{t("Stop")}</button>}
          {!!found?.length && !ocr.busy && <button type="button" className="pill h-7 px-2" onClick={() => { setFound(null); setOcr((o) => ({ ...o, msg: "" })); }}>{t("Hide boxes")}</button>}
        </p>
      ) : null}
      <div className="min-w-0 max-lg:contents lg:grid lg:grid-cols-[1fr_300px] lg:gap-3">
        <div ref={pane} className="card ie-canvas grid min-w-0 place-items-center self-start overflow-auto bg-[repeating-conic-gradient(#0000000d_0_25%,transparent_0_50%)] bg-[length:20px_20px] p-2 max-lg:order-1 max-lg:max-h-[70vh] lg:sticky lg:top-4 lg:max-h-[75vh]">
          <div ref={stage} className="relative touch-none select-none" style={{ width: cssW }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
            onPointerEnter={() => { overStage.current = true; }} onPointerLeave={() => { overStage.current = false; }}
            onMouseDown={(e) => { if (!(e.target as HTMLElement).closest("textarea")) e.preventDefault(); }}
            onDoubleClick={(e) => { const d = docRef.current; if (!d) return; const [x, y] = at(e); const l = hit(d.layers, x, y, tol); if (l?.kind === "text" && !l.locked) startEdit(l.id); }}>
            <canvas ref={view} className={`block ${zoom === "fit" ? "max-w-full lg:max-h-[70vh]" : "w-full"} ${cursor}`} aria-label={t("Picture being edited")} />
            {found?.map((f) => (
              <span key={f.id} className="ie-found" title={t("Change “{text}”", { text: f.text })} style={{ left: f.x * z, top: f.y * z, width: f.w * z, height: f.h * z }} />
            ))}
            {area && (
              <svg className="ie-area" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
                {[0, 1].map((i) => area.pts
                  ? <polygon key={i} points={area.pts.map(([u, v]) => `${area.box.x + u * area.box.w},${area.box.y + v * area.box.h}`).join(" ")} />
                  : <rect key={i} x={area.box.x} y={area.box.y} width={area.box.w} height={area.box.h} />)}
              </svg>
            )}
            {layer && !editing && !layer.hidden && <Selection l={layer} z={z} />}
            {cropBox && <span className="ie-dim"><span className="ie-crop" style={{ left: cropBox.x * z, top: cropBox.y * z, width: cropBox.w * z, height: cropBox.h * z }} /></span>}
            {tx && (
              <textarea ref={typing} aria-label={t("Text")} spellCheck={false} value={tx.text} wrap={tx.fit === "box" ? "soft" : "off"}
                onChange={(e) => patch(tx.id, { text: e.target.value }, `${tx.id}:text`)}
                onBlur={stopEdit} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); stopEdit(); } }}
                className="ie-type" style={{
                  left: tx.x * z, top: tx.y * z, width: Math.max(tx.w, tx.size) * z + 2, height: tx.h * z + 2, font: fontOf({ ...tx, size: tx.size * z }), lineHeight: tx.lh,
                  letterSpacing: tx.ls * z, color: tx.color, background: tx.bg || "transparent", textAlign: tx.align, transform: tx.rot ? `rotate(${tx.rot}deg)` : undefined,
                  textDecoration: [tx.under && "underline", tx.strike && "line-through"].filter(Boolean).join(" ") || undefined, caretColor: tx.color,
                  WebkitTextStroke: tx.outline && tx.ow ? `${tx.ow * z}px ${tx.outline}` : undefined, whiteSpace: tx.fit === "box" ? "pre-wrap" : "pre",
                }} />
            )}
          </div>
        </div>
        <div className="card grid min-w-0 content-start gap-3 p-4 max-lg:order-4">
          {tool === "crop" ? (
            <>
              <p className="text-[14px] text-muted">{t("Drag over the picture to choose what to keep.")}{cropBox && cropBox.w > 1 ? ` ${Math.round(cropBox.w)} × ${Math.round(cropBox.h)} px.` : ""}</p>
              <div className="flex gap-2">
                <button type="button" className="btn btn-primary" disabled={!cropBox || cropBox.w < 2 || cropBox.h < 2} onClick={applyCrop}><Crop size={16} />{t("Crop")}</button>
                <button type="button" className="btn" onClick={() => { setCropBox(null); setTool("select"); }}>{t("Cancel")}</button>
              </div>
            </>
          ) : layer ? (
            <LayerPanel key={layer.id} l={layer} txt={txt} unit={unit} patch={patch} setFont={setFont} startEdit={startEdit} remove={remove} duplicate={duplicate} reorder={reorder} replacePic={replacePic}
              restore={(l) => { remove(l.id); setOcr((o) => ({ ...o, msg: l.kind === "text" ? t("The original text is back.") : t("That part of the picture is back where it was.") })); }} />
          ) : tool === "area" || tool === "lasso" ? (
            <>
              <div className="text-[13px] font-semibold">{t("Part of the picture")}</div>
              {area ? (
                <>
                  <p className="text-[13px] text-muted"><span className="tabular">{Math.round(area.box.w)} × {Math.round(area.box.h)} px.</span> {t("Drag inside it to move it; hold Alt to move a copy.")}</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button type="button" className={act} onClick={() => liftArea(false)} title={t("Lift it out to move, resize or turn it")}><Move size={15} />{t("Move or resize")}</button>
                    <button type="button" className={act} onClick={() => liftArea(true)} title="Ctrl+D"><CopyPlus size={15} />{t("Duplicate")}</button>
                    <button type="button" className={act} onClick={eraseArea} title={t("Delete: filled from what's around it")}><Eraser size={15} />{t("Delete")}</button>
                    <label className={`${act} cursor-pointer`} title={t("Put another picture in its place")}><Replace size={15} />{t("Replace")}<input type="file" accept="image/*,.heic,.heif" className="sr-only" onChange={(e) => { void replaceArea(e.target.files?.[0]); e.target.value = ""; }} /></label>
                    <button type="button" className={act} onClick={() => chooseTool("pick")}><Pipette size={15} />{t("Recolour")}</button>
                    <button type="button" className={act} onClick={blurArea}><Droplets size={15} />{t("Blur or hide")}</button>
                    <button type="button" className={act} onClick={() => { cropTo(area.box); setTool("select"); }}><Crop size={15} />{t("Crop to it")}</button>
                    <button type="button" className={act} onClick={() => setArea(null)}>{t("Clear")}</button>
                  </div>
                  <p className="text-[12px] text-muted">{t("Ctrl+C copies it, Ctrl+X cuts it, Ctrl+V pastes it, Delete removes it.")}</p>
                </>
              ) : <p className="text-[13px] text-muted">{t(HINT[tool])}</p>}
            </>
          ) : tool === "pick" ? (
            <>
              <div className="text-[13px] font-semibold">{t("Replace a colour")}</div>
              <p className="text-[13px] text-muted">{pick.from ? t("Choose the new colour and how close a match counts, then replace it.") : t(HINT.pick)}</p>
              {pick.from && (
                <>
                  <label className="flex items-center justify-between gap-2 text-[13px] font-medium text-muted">{t("Colour picked")}
                    <input type="color" aria-label={t("Colour picked")} value={pick.from} onChange={(e) => setPick({ ...pick, from: e.target.value })} className="h-8 w-12 cursor-pointer rounded-[8px] border border-line" />
                  </label>
                  <Colours value={pick.to} set={(v) => setPick({ ...pick, to: v })} label={t("New colour")} />
                  <Num label={t("Tolerance")} value={pick.tol} min={0} max={100} set={(v) => setPick({ ...pick, tol: v })} />
                  {area && <Choice label={t("Where")} value={pick.all ? "all" : "area"} set={(v) => setPick({ ...pick, all: v === "all" })} options={[["area", t("In the selected part")], ["all", t("Everywhere in the picture")]]} />}
                  <button type="button" className="btn btn-primary" onClick={applyRecolor}><Pipette size={16} />{area && !pick.all ? t("Replace in the selected part") : t("Replace everywhere")}</button>
                  <button type="button" className="btn" onClick={() => setInk(pick.from)}>{t("Use it for new layers")}</button>
                </>
              )}
              {!area && <p className="text-[12px] text-muted">{t("To change a colour in one place only, first select that part (M or Q).")}</p>}
            </>
          ) : (
            <>
              <div className="text-[13px] font-semibold">{t("New layers")}</div>
              <Colours value={ink} set={setInk} label={t("Colour")} />
              {["rect", "ellipse", "arrow", "line", "pen", "marker"].includes(tool) && <Num label={t("Line width")} value={stroke} min={1} max={Math.max(40, unit * 20)} set={setWidth} />}
              {tool === "blur" && <Choice label={t("Hide with")} value={blurMode} set={setBlurMode} options={[["pixel", t("Pixels")], ["blur", t("Blur")], ["solid", t("Solid box")]]} />}
              <p className="text-[13px] text-muted">{t(HINT[tool])}</p>
              <hr className="border-line" />
              <div className="text-[13px] font-semibold">{t("Text in the picture")}</div>
              <Choice label={t("Language")} value={ocr.lang} set={(v) => setOcr((o) => ({ ...o, lang: v }))} options={LANGS.map(([v, n]) => [v, t(n)])} />
              <button type="button" className="btn" onClick={readText} disabled={ocr.busy}><ScanText size={16} />{ocr.busy ? t("Reading…") : t("Find text to change")}</button>
              <hr className="border-line" />
              <div className="text-[13px] font-semibold">{t("Whole picture")}</div>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className="icon-btn h-9 w-9" aria-label={t("Rotate left")} title={t("Rotate left")} onClick={() => whole((d) => rotateDoc(d, -1))}><RotateCcw size={16} /></button>
                <button type="button" className="icon-btn h-9 w-9" aria-label={t("Rotate right")} title={t("Rotate right")} onClick={() => whole((d) => rotateDoc(d, 1))}><RotateCw size={16} /></button>
                <button type="button" className="icon-btn h-9 w-9" aria-label={t("Flip horizontally")} title={t("Flip horizontally")} onClick={() => whole((d) => flipDoc(d, true))}><FlipHorizontal2 size={16} /></button>
                <button type="button" className="icon-btn h-9 w-9" aria-label={t("Flip vertically")} title={t("Flip vertically")} onClick={() => whole((d) => flipDoc(d, false))}><FlipVertical2 size={16} /></button>
                <button type="button" className="icon-btn h-9 w-9" aria-label={t("Crop")} title={t("Crop")} onClick={() => chooseTool("crop")}><Crop size={16} /></button>
              </div>
              <ResizeBox W={W} H={H} apply={(w, h) => whole((d) => scaleDoc(d, w, h))} />
              <PadBox unit={unit} apply={(p, colour) => whole((d) => { const c = canvas(d.base.width + 2 * p, d.base.height + 2 * p), g = ctx(c); g.fillStyle = colour; g.fillRect(0, 0, c.width, c.height); g.drawImage(d.base, p, p); return shiftDoc(d, c, p, p); })} />
              <Num label={t("Brightness")} value={doc.adj.b} min={-100} max={100} set={(v) => commit({ ...doc, adj: { ...doc.adj, b: v } }, "adj:b")} />
              <Num label={t("Contrast")} value={doc.adj.c} min={-100} max={100} set={(v) => commit({ ...doc, adj: { ...doc.adj, c: v } }, "adj:c")} />
              <Num label={t("Saturation")} value={doc.adj.s} min={-100} max={100} set={(v) => commit({ ...doc, adj: { ...doc.adj, s: v } }, "adj:s")} />
            </>
          )}
          {doc.layers.length > 0 && (
            <>
              <hr className="border-line" />
              <div className="text-[13px] font-semibold">{t("Layers")}</div>
              <ol className="grid gap-1" aria-label={t("Layers, top first")}>
                {[...doc.layers].reverse().map((l, i, all) => (
                  <li key={l.id} className={`flex flex-wrap items-center gap-0.5 rounded-[10px] px-2 py-1 text-[13px] ${l.id === sel ? "bg-brand/15" : ""}`}>
                    <button type="button" className="min-w-0 flex-1 truncate text-start" onClick={() => { setSel(l.id); setTool("select"); setArea(null); }}>{nameOf(l, t)}</button>
                    <button type="button" className="icon-btn h-7 w-7" aria-label={t("Bring forward: {name}", { name: nameOf(l, t) })} title={t("Bring forward")} disabled={i === 0} onClick={() => reorder(l.id, "up")}><ChevronUp size={13} /></button>
                    <button type="button" className="icon-btn h-7 w-7" aria-label={t("Send backward: {name}", { name: nameOf(l, t) })} title={t("Send backward")} disabled={i === all.length - 1} onClick={() => reorder(l.id, "down")}><ChevronDown size={13} /></button>
                    <button type="button" className="icon-btn h-7 w-7" aria-label={l.hidden ? t("Show") : t("Hide")} onClick={() => patch(l.id, { hidden: !l.hidden })}>{l.hidden ? <EyeOff size={13} /> : <Eye size={13} />}</button>
                    <button type="button" className="icon-btn h-7 w-7" aria-label={l.locked ? t("Unlock") : t("Lock")} onClick={() => patch(l.id, { locked: !l.locked })}>{l.locked ? <Lock size={13} /> : <Unlock size={13} />}</button>
                    <button type="button" className="icon-btn h-7 w-7" aria-label={t("Delete: {name}", { name: nameOf(l, t) })} title={t("Delete")} onClick={() => remove(l.id)}><Trash2 size={13} /></button>
                    {l.id === sel && l.kind !== "erase" && (
                      <input type="range" className="w-full" aria-label={t("Opacity: {name}", { name: nameOf(l, t) })} title={t("Opacity {n}%", { n: l.op })} min={0} max={100} value={l.op} onChange={(e) => patch(l.id, { op: +e.target.value }, `${l.id}:op`)} />
                    )}
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      </div>
      <div className="card flex flex-wrap items-end gap-3 p-4 max-lg:order-5">
        <Choice label={t("Save as")} value={save.fmt} set={(v) => setSave({ ...save, fmt: v as Fmt | "pdf" })} options={[["same", t("Same as original")], ["png", "PNG"], ["jpeg", "JPG"], ["webp", "WebP"], ["avif", "AVIF"], ["pdf", "PDF"]]} />
        {save.fmt !== "png" && save.fmt !== "pdf" && !(save.fmt === "same" && !/jpe?g|webp/i.test(file?.type ?? "")) && <div className="w-44"><Num label={t("Quality")} value={save.q} min={10} max={100} set={(v) => setSave({ ...save, q: v })} /></div>}
        <Choice label={t("Size")} value={String(save.k)} set={(v) => setSave({ ...save, k: +v })} options={[["0.5", t("Half size")], ["1", t("Same size")], ["2", t("Double size")]]} />
        <button type="button" className="btn btn-primary" onClick={() => saveIt()} disabled={busy}><Download size={16} />{busy ? t("Saving…") : t("Save picture")}</button>
        <button type="button" className="btn" onClick={() => saveIt(true)} disabled={busy} title={t("Copy the picture, to paste it anywhere")}><ClipboardCopy size={16} />{t("Copy")}</button>
        <label className="btn cursor-pointer"><Maximize size={16} />{t("Open another")}<input type="file" accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} /></label>
        {note && <span className="text-[14px] text-muted" aria-live="polite">{note}</span>}
      </div>
      <section aria-live="polite" aria-busy={busy} className="min-w-0 max-lg:order-6">
        {err && <Result out={{ error: err }} tool={kit} />}
        {out && <Result out={out} tool={kit} />}
      </section>
    </div>
  );
}

const HINT: Record<Tool, string> = {
  select: N_("Click a layer to select it, drag to move it, double-click text to type. Shortcuts: V M Q I T R O A L P H B E N C, Delete, Ctrl+C, Ctrl+V, Ctrl+D, arrows."),
  area: N_("Drag over any part of the picture: a button, a word, a photo. Then move, copy, delete, recolour or replace it."),
  lasso: N_("Draw round any part of the picture. Then move, copy, delete, recolour or replace it."),
  pick: N_("Click a colour in the picture, like a button or a background."),
  hand: N_("Drag to move around. Pinch, or Ctrl + scroll, to zoom. Hold Space to do this with any tool."),
  text: N_("Click where the text should go and type. Click existing text to change it."),
  rect: N_("Drag to draw a rectangle. Shift keeps it square."), ellipse: N_("Drag to draw an ellipse. Shift keeps it round."),
  arrow: N_("Drag from the tail to the point. Shift snaps to 45°."), line: N_("Drag to draw a line. Shift snaps to 45°."),
  pen: N_("Draw freely."), marker: N_("Drag over words to highlight them."), blur: N_("Drag over what to hide: faces, names, numbers."),
  erase: N_("Drag over something to remove it; the place is filled from what's around it."), step: N_("Click to place numbered steps: 1, 2, 3…"), crop: "",
};

// ---------- the selection frame ----------

function Selection({ l, z }: { l: Layer; z: number }) {
  const t = useKitT();
  if (isLine(l)) return (
    <>
      <span className="ie-h" data-h="p1" style={{ left: l.x * z, top: l.y * z }} />
      <span className="ie-h" data-h="p2" style={{ left: (l.x + l.w) * z, top: (l.y + l.h) * z }} />
    </>
  );
  const text = l.kind === "text", round = l.kind === "step";
  return (
    <span className="ie-sel" style={{ left: l.x * z, top: l.y * z, width: l.w * z, height: l.h * z, transform: l.rot ? `rotate(${l.rot}deg)` : undefined }}>
      {!l.locked && HANDLES.filter((h) => !(text && (h === "n" || h === "s")) && !(round && h.length === 1)).map((h) => <span key={h} className={`ie-h ie-${h}`} data-h={h} />)}
      {!l.locked && turns(l) && <span className="ie-h ie-rot" data-h="rot" title={t("Turn")} />}
    </span>
  );
}

// ---------- the panel for the selected layer ----------

type PanelProps = {
  l: Layer; txt: TextL | null; unit: number; patch: (id: string, p: Partial<Layer>, key?: string) => void; setFont: (id: string, key: string, bold: boolean, text: string) => Promise<void>;
  startEdit: (id: string) => void; remove: (id: string) => void; duplicate: (l: Layer) => void; reorder: (id: string, to: "up" | "down" | "top" | "bottom") => void; restore: (l: Layer) => void;
  replacePic: (l: ImageL, f?: File | null) => Promise<void>;
};
function LayerPanel({ l, txt, unit, patch, setFont, startEdit, remove, duplicate, reorder, restore, replacePic }: PanelProps) {
  const t = useKitT();
  const set = (p: Partial<Layer>, key?: string) => patch(l.id, p, key);
  const toggle = (on: boolean, icon: React.ReactNode, label: string, p: Partial<Layer>) => <button key={label} type="button" className={`icon-btn h-9 w-9 ${on ? "bg-brand text-brand-ink" : ""}`} aria-pressed={on} aria-label={label} title={label} onClick={() => set(p)}>{icon}</button>;
  return (
    <>
      <div className="flex items-center justify-between gap-2"><span className="text-[13px] font-semibold">{l.kind === "text" && l.cover ? t("Text from the picture") : l.kind === "image" && l.hole ? t("Part of the picture") : t(NAMES[l.kind])}</span>{l.locked && <span className="text-[12px] text-muted">{t("Locked")}</span>}</div>
      {txt && (
        <>
          <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Words")}<textarea className="field min-h-16" value={txt.text} onChange={(e) => set({ text: e.target.value }, `${txt.id}:text`)} /></label>
          <button type="button" className="btn" onClick={() => startEdit(txt.id)}><Type size={16} />{t("Type on the picture")}</button>
          <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Font")}
            <select className="field" value={txt.font} onChange={(e) => void setFont(txt.id, e.target.value, txt.weight >= 600, txt.text)}>
              <optgroup label={t("Same on every device")}>{CARD_FONTS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</optgroup>
              <optgroup label={t("This site's fonts")}>{MORE_FONTS.filter((f) => f[0].startsWith("site")).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</optgroup>
              <optgroup label={t("On this device, if it has them")}>{MORE_FONTS.filter((f) => f[0].startsWith("sys")).map(([v, n]) => <option key={v} value={v}>{v === "sys-consolas" ? t(n) : n}</option>)}</optgroup>
            </select>
          </label>
          <Num label={t("Size")} value={Math.round(txt.size)} min={4} max={Math.max(200, unit * 100)} set={(v) => set({ size: v }, `${txt.id}:size`)} />
          <div className="flex flex-wrap gap-1.5">
            {toggle(txt.weight >= 600, <Bold size={16} />, t("Bold"), { weight: txt.weight >= 600 ? 400 : 700 })}{toggle(txt.italic, <Italic size={16} />, t("Italic"), { italic: !txt.italic })}
            {toggle(txt.under, <Underline size={16} />, t("Underline"), { under: !txt.under })}{toggle(txt.strike, <Strikethrough size={16} />, t("Strikethrough"), { strike: !txt.strike })}
            <span className="mx-0.5 w-px bg-line" />
            {(["left", "center", "right"] as Align[]).map((a) => toggle(txt.align === a, a === "left" ? <AlignLeft size={16} /> : a === "center" ? <AlignCenter size={16} /> : <AlignRight size={16} />, (a === "left" ? t("Align left") : a === "center" ? t("Align centre") : t("Align right")), { align: a }))}
          </div>
          <Colours value={txt.color} set={(v) => set({ color: v }, `${txt.id}:color`)} label={t("Colour")} />
          <Colours value={txt.bg} set={(v) => set({ bg: v }, `${txt.id}:bg`)} label={t("Highlight")} none />
          <Num label={t("Line spacing")} value={Math.round(txt.lh * 100)} min={70} max={300} unit="%" set={(v) => set({ lh: v / 100 }, `${txt.id}:lh`)} />
          <Num label={t("Letter spacing")} value={Math.round(txt.ls * 10) / 10} min={-20} max={Math.max(40, unit * 20)} step={0.1} set={(v) => set({ ls: v }, `${txt.id}:ls`)} />
          <Colours value={txt.outline} set={(v) => set({ outline: v, ow: v && !txt.ow ? Math.max(1, Math.round(txt.size / 12)) : txt.ow }, `${txt.id}:outline`)} label={t("Outline")} none />
          {txt.outline && <Num label={t("Outline width")} value={txt.ow} min={0} max={Math.max(20, txt.size / 3)} set={(v) => set({ ow: v }, `${txt.id}:ow`)} />}
          <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="accent-[var(--accent)]" checked={txt.shadow} onChange={(e) => set({ shadow: e.target.checked })} />{t("Shadow")}</label>
          <Choice label={t("Width")} value={txt.fit} set={(v) => set({ fit: v as TextL["fit"] })} options={[["auto", t("Grows with the words")], ["box", t("Wraps in the box")]]} />
          {txt.cover && (
            <>
              <Choice label={t("Behind the old words")} value={txt.cover.fill === "auto" ? "auto" : "colour"} set={(v) => set({ cover: { ...txt.cover!, fill: v === "auto" ? "auto" : "#ffffff" } })} options={[["auto", t("Filled from around")], ["colour", t("One colour")]]} />
              {txt.cover.fill !== "auto" && <Colours value={txt.cover.fill} set={(v) => set({ cover: { ...txt.cover!, fill: v } }, `${txt.id}:cover`)} label={t("Fill colour")} />}
              <button type="button" className="btn" onClick={() => restore(l)}>{t("Put the original text back")}</button>
            </>
          )}
        </>
      )}
      {(l.kind === "rect" || l.kind === "ellipse") && (
        <>
          <Colours value={l.stroke} set={(v) => set({ stroke: v }, `${l.id}:stroke`)} label={t("Line colour")} none />
          <Colours value={l.fill} set={(v) => set({ fill: v }, `${l.id}:fill`)} label={t("Fill")} none />
          <Num label={t("Line width")} value={l.sw} min={0} max={Math.max(40, unit * 20)} set={(v) => set({ sw: v }, `${l.id}:sw`)} />
          {l.kind === "rect" && <Num label={t("Rounded corners")} value={l.radius} min={0} max={Math.max(100, unit * 50)} set={(v) => set({ radius: v }, `${l.id}:radius`)} />}
          <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="accent-[var(--accent)]" checked={l.dash} onChange={(e) => set({ dash: e.target.checked })} />{t("Dashed")}</label>
          <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="accent-[var(--accent)]" checked={l.shadow} onChange={(e) => set({ shadow: e.target.checked })} />{t("Shadow")}</label>
        </>
      )}
      {isLine(l) && (
        <>
          <Colours value={l.color} set={(v) => set({ color: v }, `${l.id}:color`)} label={t("Colour")} />
          <Num label={t("Width")} value={l.sw} min={1} max={Math.max(40, unit * 20)} set={(v) => set({ sw: v }, `${l.id}:sw`)} />
          <Choice label={t("Heads")} value={l.kind === "line" ? "none" : l.head} set={(v) => set({ kind: v === "none" ? "line" : "arrow", head: v as "end" | "both" | "none" } as Partial<Layer>)} options={[["end", t("One end")], ["both", t("Both ends")], ["none", t("None (a line)")]]} />
          <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="accent-[var(--accent)]" checked={l.dash} onChange={(e) => set({ dash: e.target.checked })} />{t("Dashed")}</label>
          <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="accent-[var(--accent)]" checked={l.shadow} onChange={(e) => set({ shadow: e.target.checked })} />{t("Shadow")}</label>
        </>
      )}
      {l.kind === "pen" && (
        <>
          <Colours value={l.color} set={(v) => set({ color: v }, `${l.id}:color`)} label={t("Colour")} />
          <Num label={t("Width")} value={Math.round(l.sw)} min={1} max={Math.max(120, unit * 60)} set={(v) => set({ sw: v }, `${l.id}:sw`)} />
          <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="accent-[var(--accent)]" checked={l.brush === "highlighter"} onChange={(e) => set({ brush: e.target.checked ? "highlighter" : "pen" })} />{t("Highlighter (see-through)")}</label>
        </>
      )}
      {l.kind === "blur" && (
        <>
          <Choice label={t("Hide with")} value={l.mode} set={(v) => set({ mode: v as "pixel" | "blur" | "solid" })} options={[["pixel", t("Pixels")], ["blur", t("Blur")], ["solid", t("Solid box")]]} />
          {l.mode === "solid" ? <Colours value={l.color} set={(v) => set({ color: v }, `${l.id}:color`)} label={t("Colour")} /> : <Num label={t("Strength")} value={Math.round(l.amt)} min={2} max={Math.max(60, unit * 30)} set={(v) => set({ amt: v }, `${l.id}:amt`)} />}
          {l.mode === "blur" && <p className="text-[13px] text-muted">{t("For names and numbers, Pixels or Solid box can't be undone by anyone; a light blur sometimes can.")}</p>}
        </>
      )}
      {l.kind === "image" && (
        <>
          <label className="btn cursor-pointer"><Replace size={16} />{t("Replace with another picture")}<input type="file" accept="image/*,.heic,.heif" className="sr-only" onChange={(e) => { void replacePic(l, e.target.files?.[0]); e.target.value = ""; }} /></label>
          {l.hole && (
            <>
              <Choice label={t("Where it was")} value={l.hole.fill === "auto" ? "auto" : "colour"} set={(v) => set({ hole: { ...l.hole!, fill: v === "auto" ? "auto" : "#ffffff" } })} options={[["auto", t("Filled from around")], ["colour", t("One colour")]]} />
              {l.hole.fill !== "auto" && <Colours value={l.hole.fill} set={(v) => set({ hole: { ...l.hole!, fill: v } }, `${l.id}:hole`)} label={t("Fill colour")} />}
              <button type="button" className="btn" onClick={() => set({ hole: undefined })} title={t("The original stays where it was, so this becomes a copy")}>{t("Keep the original too")}</button>
              <button type="button" className="btn" onClick={() => restore(l)}>{t("Put it back")}</button>
            </>
          )}
        </>
      )}
      {l.kind === "recolor" && (
        <>
          <p className="text-[13px] text-muted">{t("Changes one colour to another. With the colour picker (I), click the picture to choose another colour to change.")}</p>
          <label className="flex items-center justify-between gap-2 text-[13px] font-medium text-muted">{t("Colour to change")}
            <input type="color" aria-label={t("Colour to change")} value={l.from} onChange={(e) => set({ from: e.target.value }, `${l.id}:from`)} className="h-8 w-12 cursor-pointer rounded-[8px] border border-line" />
          </label>
          <Colours value={l.to} set={(v) => set({ to: v }, `${l.id}:to`)} label={t("New colour")} />
          <Num label={t("Tolerance")} value={l.tol} min={0} max={100} set={(v) => set({ tol: v }, `${l.id}:tol`)} />
        </>
      )}
      {l.kind === "erase" && <><Choice label={t("Fill with")} value={l.fill === "auto" ? "auto" : "colour"} set={(v) => set({ fill: v === "auto" ? "auto" : "#ffffff" })} options={[["auto", t("What's around it")], ["colour", t("One colour")]]} />{l.fill !== "auto" && <Colours value={l.fill} set={(v) => set({ fill: v }, `${l.id}:fill`)} label={t("Colour")} />}</>}
      {l.kind === "step" && (
        <>
          <Num label={t("Number")} value={l.n} min={0} max={999} set={(v) => set({ n: v }, `${l.id}:n`)} />
          <Colours value={l.color} set={(v) => set({ color: v }, `${l.id}:color`)} label={t("Colour")} />
          <Num label={t("Size")} value={Math.round(l.w)} min={8} max={Math.max(200, unit * 80)} set={(v) => set({ x: l.x + (l.w - v) / 2, y: l.y + (l.h - v) / 2, w: v, h: v }, `${l.id}:size`)} />
        </>
      )}
      {l.kind !== "erase" && <Num label={t("Opacity")} value={l.op} min={0} max={100} unit="%" set={(v) => set({ op: v }, `${l.id}:op`)} />}
      {turns(l) && <Num label={t("Turn")} value={Math.round(l.rot)} min={0} max={359} unit="°" set={(v) => set({ rot: v }, `${l.id}:rot`)} />}
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className="icon-btn h-9 w-9" aria-label={t("Bring to front")} title={t("Bring to front")} onClick={() => reorder(l.id, "top")}><BringToFront size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9" aria-label={t("Bring forward")} title={t("Bring forward")} onClick={() => reorder(l.id, "up")}><ChevronUp size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9" aria-label={t("Send backward")} title={t("Send backward")} onClick={() => reorder(l.id, "down")}><ChevronDown size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9" aria-label={t("Send to back")} title={t("Send to back")} onClick={() => reorder(l.id, "bottom")}><SendToBack size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9" aria-label={t("Duplicate")} title={t("Duplicate (Ctrl+D)")} onClick={() => duplicate(l)}><Copy size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9" aria-label={t("Delete")} title={t("Delete")} onClick={() => remove(l.id)}><Trash2 size={16} /></button>
      </div>
    </>
  );
}

// ---------- small fields ----------

function Num({ label, value, min, max, step = 1, unit, set }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; set: (v: number) => void }) {
  const t = useKitT();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="grid gap-1 text-[13px] font-medium text-muted">
      <span className="flex items-center justify-between gap-2">
        <span>{label}</span>
        <span className="flex items-center gap-1">
          <input type="number" aria-label={t("{label} value", { label })} className="field h-7 w-[4.5rem] px-2 py-0 text-end tabular" min={min} step={step} value={draft ?? String(Math.round(value / step) * step)}
            onChange={(e) => { const v = e.target.value; setDraft(v); if (v.trim() !== "" && Number.isFinite(+v) && +v >= min) set(+v); }}
            onBlur={() => { if (draft !== null) { const n = +draft; if (draft.trim() === "" || !Number.isFinite(n) || n < min) set(min); setDraft(null); } }} />
          {unit && <span className="w-3">{unit}</span>}
        </span>
      </span>
      <input type="range" aria-label={label} min={min} max={Math.max(max, value)} step={step} value={value} onChange={(e) => set(+e.target.value)} />
    </div>
  );
}

function Choice<T extends string>({ label, value, set, options }: { label: string; value: T; set: (v: T) => void; options: [string, string][] }) {
  return <label className="grid gap-1 text-[13px] font-medium text-muted">{label}<select className="field" value={value} onChange={(e) => set(e.target.value as T)}>{options.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>;
}

function Colours({ value, set, label, none }: { value: string; set: (v: string) => void; label: string; none?: boolean }) {
  const t = useKitT();
  return (
    <div className="grid gap-1 text-[13px] font-medium text-muted">
      <span>{label}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {none && <button type="button" aria-label={t("{label}: none", { label })} aria-pressed={!value} onClick={() => set("")} className={`ie-swatch ie-none ${!value ? "ie-on" : ""}`} />}
        {SWATCHES.map((c) => <button key={c} type="button" aria-label={`${label}: ${c}`} aria-pressed={value === c} onClick={() => set(c)} className={`ie-swatch ${value === c ? "ie-on" : ""}`} style={{ background: c }} />)}
        <input type="color" aria-label={t("{label}: any colour", { label })} value={value || "#000000"} onChange={(e) => set(e.target.value)} className="h-7 w-9 cursor-pointer rounded-[8px] border border-line" />
      </div>
    </div>
  );
}

function ResizeBox({ W, H, apply }: { W: number; H: number; apply: (w: number, h: number) => void }) {
  const t = useKitT();
  const [w, setW] = useState(""), [h, setH] = useState("");
  const nw = +w || (h ? Math.round((+h * W) / H) : W), nh = +h || (w ? Math.round((+w * H) / W) : H);
  return (
    <div className="grid gap-1 text-[13px] font-medium text-muted">
      <span>{t("Resize (blank keeps the shape)")}</span>
      <div className="flex items-center gap-1.5">
        <input className="field h-8 w-20 tabular" inputMode="numeric" aria-label={t("Width in pixels")} placeholder={String(W)} value={w} onChange={(e) => { setW(e.target.value.replace(/\D/g, "")); setH(""); }} />
        ×
        <input className="field h-8 w-20 tabular" inputMode="numeric" aria-label={t("Height in pixels")} placeholder={String(H)} value={h} onChange={(e) => { setH(e.target.value.replace(/\D/g, "")); setW(""); }} />
        <button type="button" className="btn h-8 px-3" disabled={(!w && !h) || nw < 1 || nh < 1 || nw > 16384 || nh > 16384} onClick={() => { apply(nw, nh); setW(""); setH(""); }}>{t("Apply")}</button>
      </div>
    </div>
  );
}

function PadBox({ unit, apply }: { unit: number; apply: (p: number, colour: string) => void }) {
  const t = useKitT();
  const [p, setP] = useState(unit * 20), [c, setC] = useState("#ffffff");
  return (
    <div className="grid gap-1 text-[13px] font-medium text-muted">
      <span>{t("Space around")}</span>
      <div className="flex items-center gap-1.5">
        <input className="field h-8 w-20 tabular" type="number" min={1} aria-label={t("Space in pixels")} value={p} onChange={(e) => setP(Math.max(1, Math.min(4000, Math.round(+e.target.value) || 1)))} />
        <input type="color" aria-label={t("Space colour")} value={c} onChange={(e) => setC(e.target.value)} className="h-8 w-9 cursor-pointer rounded-[8px] border border-line" />
        <button type="button" className="btn h-8 px-3" onClick={() => apply(p, c)}>{t("Add")}</button>
      </div>
    </div>
  );
}
