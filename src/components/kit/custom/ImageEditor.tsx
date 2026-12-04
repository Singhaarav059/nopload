"use client";

// The Image Editor: a picture with layers that stay editable until it's saved, like a
// document. Text already in the picture (screenshots above all) is read on this device
// and can be clicked and retyped in place; new text gets a Word-style toolbar. Shapes,
// arrows, pen and highlighter, blur, erase, numbered steps and pictures sit on top.

import { useCallback, useEffect, useMemo, useRef, useState, useLayoutEffect } from "react";
import {
  AlignCenter, AlignLeft, AlignRight, ArrowUpRight, Bold, BringToFront, ChevronDown, ChevronUp, Circle, ClipboardCopy, Copy, Crop, Download, Droplets, Eraser, Eye, EyeOff,
  FileUp, FlipHorizontal2, FlipVertical2, Hash, Highlighter, ImagePlus, Italic, Lock, Maximize, Minus, MousePointer2, Pencil, Redo2, RotateCcw, RotateCw, ScanText, SendToBack,
  Square, Strikethrough, Trash2, Type, Underline, Undo2, Unlock, ZoomIn, ZoomOut,
} from "lucide-react";
import type { KitTool, Out } from "@/lib/kit/types";
import { Result } from "../KitWorkspace";
import { clearHandoff, peekHandoff } from "../handoff";
import { canvas, ctx, decode, draw, encode, extOf, rename, resample, type Cv, type Fmt } from "@/lib/kit/lib/img";
import { CARD_FONTS, cardFont } from "@/lib/kit/lib/fonts";
import { firstBase, fit, fontOf, hit, isLine, lines as textLines, local, newId, readLines, render, turns, type Align, type Box, type Found, type Layer, type TextL } from "@/lib/kit/lib/layers";

type Adj = { b: number; c: number; s: number };
type Doc = { base: Cv; layers: Layer[]; adj: Adj };
type Tool = "select" | "text" | "rect" | "ellipse" | "arrow" | "line" | "pen" | "marker" | "blur" | "erase" | "step" | "crop";
type Drag =
  | { kind: "move"; id: string; x: number; y: number; from: Doc; moved: boolean }
  | { kind: "size"; id: string; h: string; from: Doc; o: Layer }
  | { kind: "turn"; id: string; from: Doc }
  | { kind: "end"; id: string; end: 1 | 2; from: Doc }
  | { kind: "make"; id: string; x: number; y: number; from: Doc }
  | { kind: "pen"; id: string; pts: [number, number][]; from: Doc }
  | { kind: "crop"; x: number; y: number };

const TOOLS: [Tool, React.ReactNode, string, string][] = [
  ["select", <MousePointer2 key="v" size={16} />, "Select and move", "V"], ["text", <Type key="t" size={16} />, "Text", "T"], ["rect", <Square key="r" size={16} />, "Rectangle", "R"],
  ["ellipse", <Circle key="o" size={16} />, "Ellipse", "O"], ["arrow", <ArrowUpRight key="a" size={16} />, "Arrow", "A"], ["line", <Minus key="l" size={16} />, "Line", "L"],
  ["pen", <Pencil key="p" size={16} />, "Pen", "P"], ["marker", <Highlighter key="h" size={16} />, "Highlighter", "H"], ["blur", <Droplets key="b" size={16} />, "Blur or hide", "B"],
  ["erase", <Eraser key="e" size={16} />, "Erase (fill from around)", "E"], ["step", <Hash key="n" size={16} />, "Numbered step", "N"], ["crop", <Crop key="c" size={16} />, "Crop", "C"],
];
const NAMES: Record<Layer["kind"], string> = { text: "Text", rect: "Rectangle", ellipse: "Ellipse", arrow: "Arrow", line: "Line", pen: "Drawing", blur: "Blur", erase: "Erased area", step: "Step", image: "Picture" };
const SWATCHES = ["#e11d48", "#f97316", "#facc15", "#16a34a", "#2563eb", "#7c3aed", "#111111", "#ffffff"];
// Tesseract's language codes; data is fetched on first use.
const LANGS: [string, string][] = [["eng", "English"], ["hin", "Hindi"], ["spa", "Spanish"], ["fra", "French"], ["deu", "German"], ["por", "Portuguese"], ["ita", "Italian"], ["nld", "Dutch"], ["rus", "Russian"], ["ara", "Arabic"], ["ben", "Bengali"], ["tam", "Tamil"], ["tel", "Telugu"], ["mar", "Marathi"], ["chi_sim", "Chinese (simplified)"], ["jpn", "Japanese"], ["kor", "Korean"], ["tur", "Turkish"], ["pol", "Polish"], ["ind", "Indonesian"], ["vie", "Vietnamese"]];
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
const FAMILY0 = '"Kit Arimo", sans-serif';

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
function carry(layers: Layer[], m: Map2, turn: number, mirror: "h" | "v" | null): Layer[] {
  return layers.map((l) => {
    if (isLine(l)) { const [ax, ay] = m(l.x, l.y), [bx, by] = m(l.x + l.w, l.y + l.h); return { ...l, x: ax, y: ay, w: bx - ax, h: by - ay }; }
    const cover = l.kind === "text" && l.cover ? { ...l.cover, ...boxOf(m, l.cover) } : undefined;
    if (!turns(l)) return { ...l, ...boxOf(m, l) };
    const [cx, cy] = m(l.x + l.w / 2, l.y + l.h / 2);
    const rot = mirror ? -l.rot : l.rot + turn;
    const next = { ...l, x: cx - l.w / 2, y: cy - l.h / 2, rot: ((rot % 360) + 360) % 360 } as Layer;
    if (next.kind === "pen" && mirror) next.pts = next.pts.map(([px, py]) => (mirror === "h" ? [1 - px, py] : [px, 1 - py]));
    if (next.kind === "image" && mirror) { const c = canvas(next.src.width, next.src.height), g = ctx(c); g.translate(mirror === "h" ? c.width : 0, mirror === "v" ? c.height : 0); g.scale(mirror === "h" ? -1 : 1, mirror === "v" ? -1 : 1); g.drawImage(next.src, 0, 0); next.src = c; }
    if (next.kind === "text" && cover) next.cover = cover;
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
  const [save, setSave] = useState<{ fmt: Fmt; q: number; k: number }>({ fmt: "same", q: 92, k: 1 });
  const [out, setOut] = useState<Out | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [note, setNote] = useState("");
  const view = useRef<HTMLCanvasElement>(null), stage = useRef<HTMLDivElement>(null), typing = useRef<HTMLTextAreaElement>(null);
  const drag = useRef<Drag | null>(null);
  const clip = useRef<Layer | null>(null);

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
    const family = await cardFont(key, text, bold ? 700 : 400);
    const d = docRef.current;
    if (d) show({ ...d, layers: d.layers.map((l) => (l.id === id && l.kind === "text" ? fit({ ...l, font: key, family }) : l)) });
  };
  useEffect(() => {
    const f = () => setFontTick((t) => t + 1);
    document.fonts?.addEventListener?.("loadingdone", f);
    return () => document.fonts?.removeEventListener?.("loadingdone", f);
  }, []);

  // ---------- opening ----------
  const open = useCallback(async (f?: File | null) => {
    if (!f) return;
    setErr(""); setOut(null); setNote("");
    try {
      const bmp = await decode(f), c = draw(bmp);
      bmp.close?.();
      past.current = []; future.current = []; setHist({ undo: 0, redo: 0 });
      show({ base: c, layers: [], adj: { b: 0, c: 0, s: 0 } });
      setFile(f); setSel(null); setEditing(null); setFound(null); setCropBox(null); setTool("select"); setZoom("fit");
      void cardFont("arimo", "Aa", 400);
    } catch (e) { setErr((e as Error).message || "Couldn't open that image."); }
  }, []);
  useEffect(() => {
    const f = peekHandoff()?.files.find((x) => /^image\//.test(x.type) || /\.(heic|heif|tiff?|avif)$/i.test(x.name));
    clearHandoff();
    if (f) void Promise.resolve().then(() => open(f));
  }, [open]);

  const addPicture = async (f?: File | null) => {
    const d = docRef.current;
    if (!f || !d) return;
    const bmp = await decode(f), src = draw(bmp);
    bmp.close?.();
    const k = Math.min(1, (d.base.width * 0.5) / src.width, (d.base.height * 0.5) / src.height), w = src.width * k, h = src.height * k;
    const l: Layer = { kind: "image", id: newId(), src, x: (d.base.width - w) / 2, y: (d.base.height - h) / 2, w, h, rot: 0, op: 100 };
    commit({ ...d, layers: [...d.layers, l] }); setSel(l.id); setTool("select");
  };

  // Pasting: a picture opens (or, once one is open, goes on top); a copied layer comes back.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, [contenteditable]")) return;
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (f) { e.preventDefault(); if (docRef.current) void addPicture(f); else void open(f); return; }
      const c = clip.current, d = docRef.current;
      if (c && d) { e.preventDefault(); const n = { ...c, id: newId(), x: c.x + 20 * unit, y: c.y + 20 * unit } as Layer; commit({ ...d, layers: [...d.layers, n] }); setSel(n.id); }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  });

  // ---------- painting ----------
  useEffect(() => {
    const v = view.current;
    if (!doc || !base || !v) return;
    const h = setTimeout(() => {
      const k = Math.min(1, PREVIEW / Math.max(W, H));
      const c = render(base, doc.layers, k, editing ?? undefined);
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
    let t: TextL = {
      kind: "text", id: newId(), text: f.text, font: "arimo", family, size: f.size, bold: f.bold, italic: false, under: false, strike: false, color: f.ink, bg: "",
      align: "left", lh: 1.2, ls: 0, outline: "", ow: 0, shadow: false, fit: "auto", rot: 0, op: 100, x: f.x + Math.max(1, f.size * 0.08), y: 0, w: f.w, h: 0,
      cover: { x: f.x, y: f.y, w: f.w, h: f.h, fill: "auto" },
    };
    t.y = f.base - firstBase(t);
    // Spaced to the original's width, so unchanged words sit where they were.
    const natural = textLines(t).widths[0] ?? 0, want = f.w - 2 * Math.max(1, f.size * 0.08), n = [...f.text].length;
    if (n > 1 && natural > 0) t.ls = Math.max(-f.size * 0.08, Math.min(f.size * 0.15, (want - natural) / (n - 1)));
    t = fit(t);
    // Added to the picture as it is after the font came: a change made meanwhile stays, and a
    // turned, cropped or new picture no longer has this line where it was.
    const now = docRef.current;
    if (!now || now.base !== d.base) return;
    commit({ ...now, layers: [...now.layers, t] });
    setFound((list) => list?.filter((x) => x.id !== f.id) ?? null);
    startEdit(t.id);
  };

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = docRef.current;
    if (!d || e.button > 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("textarea")) return;
    if (editing) stopEdit();
    const [x, y] = at(e);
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
      const t = fit({ kind: "text", id: newId(), text: "", font: "arimo", family: FAMILY0, size, bold: true, italic: false, under: false, strike: false, color: ink, bg: "", align: "left", lh: 1.2, ls: 0, outline: "", ow: 0, shadow: false, fit: "auto", rot: 0, op: 100, x, y: y - size * 0.6, w: 0, h: 0 });
      commit({ ...d, layers: [...d.layers, t] }); setTool("select"); startEdit(t.id);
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
      l = { ...common, kind: "pen", pts: [[0, 0]], color: marker && ink === "#e11d48" ? "#facc15" : ink, sw: marker ? stroke * 6 : stroke, marker };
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
    const g = drag.current, d = docRef.current;
    if (!g || !d) return;
    const [x, y] = at(e);
    const put = (id: string, f: (l: Layer) => Layer) => show({ ...d, layers: d.layers.map((l) => (l.id === id ? f(l) : l)) });
    if (g.kind === "crop") {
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
          const t = hd.length === 2 ? fit({ ...o, size: Math.max(4, o.size * (w / o.w)), ow: o.ow * (w / o.w) }) : fit({ ...o, fit: "box", w });
          return { ...t, x: cx - t.w / 2, y: cy - t.h / 2 };
        }
        return { ...o, x: cx - w / 2, y: cy - h / 2, w, h } as Layer;
      });
    }
  };

  const up = () => {
    const g = drag.current, d = docRef.current;
    drag.current = null;
    if (!g || !d || g.kind === "crop") return;
    if (g.kind === "move" && !g.moved) return;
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
      const t = e.target as HTMLElement;
      if (!docRef.current || t.closest("input, textarea, select, [contenteditable]")) return;
      const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
      if (mod && k === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && k === "y") { e.preventDefault(); redo(); return; }
      const l = docRef.current.layers.find((x) => x.id === sel);
      if (l && mod && k === "d") { e.preventDefault(); duplicate(l); return; }
      if (l && mod && k === "c") { clip.current = l; return; }
      if (mod || e.altKey) return;
      if (l && (k === "delete" || k === "backspace")) { e.preventDefault(); remove(l.id); return; }
      if (l && k === "enter" && l.kind === "text") { e.preventDefault(); startEdit(l.id); return; }
      if (k === "escape") { setSel(null); setCropBox(null); setTool("select"); return; }
      if (l && k.startsWith("arrow") && !l.locked) {
        e.preventDefault();
        const s = (e.shiftKey ? 10 : 1) * unit, dx = k === "arrowleft" ? -s : k === "arrowright" ? s : 0, dy = k === "arrowup" ? -s : k === "arrowdown" ? s : 0;
        patch(l.id, { x: l.x + dx, y: l.y + dy }, `${l.id}:nudge`);
        return;
      }
      const tl = TOOLS.find((x) => x[3].toLowerCase() === k);
      if (tl) { setTool(tl[0]); if (tl[0] !== "crop") setCropBox(null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const remove = (id: string) => { setLayers((ls) => ls.filter((l) => l.id !== id)); setSel(null); };
  const duplicate = (l: Layer) => { const n = { ...l, id: newId(), x: l.x + 16 * unit, y: l.y + 16 * unit } as Layer; setLayers((ls) => [...ls, n]); setSel(n.id); };
  const reorder = (id: string, to: "up" | "down" | "top" | "bottom") => setLayers((ls) => {
    const i = ls.findIndex((l) => l.id === id), l = ls[i], rest = ls.filter((x) => x.id !== id);
    const j = to === "top" ? rest.length : to === "bottom" ? 0 : Math.max(0, Math.min(rest.length, i + (to === "up" ? 1 : -1)));
    return [...rest.slice(0, j), l, ...rest.slice(j)];
  });

  // A reading still going would land its lines where the text was before: it stops.
  const whole = (f: (d: Doc) => Doc) => { const d = docRef.current; if (d) { ocrStop.current?.abort(); commit(f(d)); setFound(null); setCropBox(null); } };
  const applyCrop = () => { const b = cropBox; if (!b || b.w < 2 || b.h < 2) return; whole((d) => { const c = canvas(Math.round(b.w), Math.round(b.h)); ctx(c).drawImage(d.base, -Math.round(b.x), -Math.round(b.y)); return shiftDoc(d, c, -Math.round(b.x), -Math.round(b.y)); }); setTool("select"); };

  async function readText() {
    const d = docRef.current;
    if (!d || !base) return;
    ocrStop.current?.abort();
    const ac = new AbortController();
    ocrStop.current = ac;
    setOcr((o) => ({ ...o, busy: true, msg: "Reading the text in the picture… The first time also fetches the reader." }));
    try {
      const list = await readLines(base, ocr.lang, ac.signal);
      // Not for this picture any more (turned, cropped, another opened) or a newer reading started.
      if (ac.signal.aborted || ocrStop.current !== ac || docRef.current?.base !== d.base) { setOcr((o) => ({ ...o, busy: false, msg: "" })); return; }
      setFound(list);
      setTool("select");
      setOcr((o) => ({ ...o, busy: false, msg: list.length ? `Found ${list.length} line${list.length === 1 ? "" : "s"} of text. Click any of them to change it.` : "No text found. Try another language, or a sharper picture." }));
    } catch (e) {
      setOcr((o) => ({ ...o, busy: false, msg: ac.signal.aborted ? "Stopped." : `Couldn't read the text: ${(e as Error).message}` }));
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
        setNote("Copied. Paste it anywhere.");
        return;
      }
      const c = await draw();
      const f: Fmt = save.fmt === "same" ? (/jpe?g/i.test(file.type) ? "jpeg" : /webp/.test(file.type) ? "webp" : "png") : save.fmt;
      const blob = await encode(c, f, save.q / 100);
      setOut({ image: blob, name: rename(file.name, extOf(f), "-edited"), note: `${c.width} × ${c.height} px` });
    } catch (e) { setErr(copy ? `Couldn't copy: ${(e as Error).message}. Save it instead.` : (e as Error).message); } finally { setBusy(false); }
  }

  // ---------- screens ----------
  if (!doc || !base) return (
    <div className="grid gap-4">
      <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void open(e.dataTransfer.files[0]); }} className="dropzone grid cursor-pointer place-items-center gap-3 rounded-[24px] border-2 border-dashed border-line bg-surface p-10 text-center">
        <FileUp size={28} className="text-muted" />
        <span className="btn btn-primary">Choose a picture</span>
        <span className="text-[14px] text-muted">A screenshot, photo or any picture. Drop it here or paste it (Ctrl+V or ⌘V). It never leaves your device.</span>
        <input type="file" accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {err && <Result out={{ error: err }} tool={kit} />}
    </div>
  );

  const t = layer?.kind === "text" ? layer : null;
  const ed = editing ? doc.layers.find((l) => l.id === editing) : null;
  const tx = ed?.kind === "text" ? ed : null;
  const cssW = zoom === "fit" ? undefined : W * zoom;
  const toolBtn = ([id, icon, label, key]: (typeof TOOLS)[number]) => (
    <button key={id} type="button" aria-pressed={tool === id} title={`${label} (${key})`} aria-label={label} onClick={() => { setTool(id); if (id !== "crop") setCropBox(null); if (id === "crop") setSel(null); }}
      className={`icon-btn h-9 w-9 shrink-0 ${tool === id ? "bg-brand text-brand-ink" : ""}`}>{icon}</button>
  );

  return (
    <div className="ie grid gap-3">
      <div className="ie-bar flex items-center gap-1.5 overflow-x-auto pb-1 lg:flex-wrap lg:overflow-visible" role="toolbar" aria-label="Tools">
        {TOOLS.map(toolBtn)}
        <span className="mx-1 h-6 w-px shrink-0 bg-line" />
        <button type="button" className="btn h-9 shrink-0 gap-2 px-3" onClick={readText} disabled={ocr.busy} title="Find the text already in the picture, to change it"><ScanText size={16} />{ocr.busy ? "Reading…" : "Edit text in picture"}</button>
        <label className="icon-btn h-9 w-9 shrink-0 cursor-pointer" title="Add a picture on top" aria-label="Add a picture on top"><ImagePlus size={16} /><input type="file" accept="image/*" className="sr-only" onChange={(e) => { void addPicture(e.target.files?.[0]); e.target.value = ""; }} /></label>
        <span className="mx-1 h-6 w-px shrink-0 bg-line" />
        <button type="button" className="icon-btn h-9 w-9 shrink-0" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!hist.undo} onClick={undo}><Undo2 size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9 shrink-0" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!hist.redo} onClick={redo}><Redo2 size={16} /></button>
        <span className="mx-1 h-6 w-px shrink-0 bg-line" />
        <button type="button" className="icon-btn h-9 w-9 shrink-0" aria-label="Zoom out" onClick={() => setZoom(Math.max(0.1, (zoom === "fit" ? z : zoom) / 1.25))}><ZoomOut size={16} /></button>
        <button type="button" className="pill h-9 shrink-0 px-2 tabular" onClick={() => setZoom(zoom === "fit" ? 1 : "fit")} title="Fit or actual size">{zoom === "fit" ? "Fit" : `${Math.round(zoom * 100)}%`}</button>
        <button type="button" className="icon-btn h-9 w-9 shrink-0" aria-label="Zoom in" onClick={() => setZoom(Math.min(8, (zoom === "fit" ? z : zoom) * 1.25))}><ZoomIn size={16} /></button>
        <span className="ms-auto shrink-0 ps-2 text-[13px] text-muted tabular">{W} × {H}</span>
      </div>
      {(ocr.msg || found?.length) ? (
        <p className="flex flex-wrap items-center gap-2 text-[14px] text-muted" aria-live="polite">
          {ocr.msg}
          {ocr.busy && <button type="button" className="pill h-7 px-2" onClick={() => ocrStop.current?.abort()}>Stop</button>}
          {!!found?.length && !ocr.busy && <button type="button" className="pill h-7 px-2" onClick={() => { setFound(null); setOcr((o) => ({ ...o, msg: "" })); }}>Hide boxes</button>}
        </p>
      ) : null}
      <div className="grid min-w-0 gap-3 lg:grid-cols-[1fr_300px]">
        <div className="card ie-canvas grid min-w-0 place-items-center self-start lg:sticky lg:top-4 overflow-auto bg-[repeating-conic-gradient(#0000000d_0_25%,transparent_0_50%)] bg-[length:20px_20px] p-2" style={{ maxHeight: "75vh" }}>
          <div ref={stage} className="relative touch-none select-none" style={{ width: cssW }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
            onMouseDown={(e) => { if (!(e.target as HTMLElement).closest("textarea")) e.preventDefault(); }}
            onDoubleClick={(e) => { const d = docRef.current; if (!d) return; const [x, y] = at(e); const l = hit(d.layers, x, y, tol); if (l?.kind === "text" && !l.locked) startEdit(l.id); }}>
            <canvas ref={view} className={`block ${zoom === "fit" ? "max-h-[70vh] max-w-full" : "w-full"} ${tool === "select" ? "" : tool === "text" ? "cursor-text" : "cursor-crosshair"}`} aria-label="Picture being edited" />
            {found?.map((f) => (
              <span key={f.id} className="ie-found" title={`Change “${f.text}”`} style={{ left: f.x * z, top: f.y * z, width: f.w * z, height: f.h * z }} />
            ))}
            {layer && !editing && !layer.hidden && <Selection l={layer} z={z} />}
            {cropBox && <span className="ie-dim"><span className="ie-crop" style={{ left: cropBox.x * z, top: cropBox.y * z, width: cropBox.w * z, height: cropBox.h * z }} /></span>}
            {tx && (
              <textarea ref={typing} aria-label="Text" spellCheck={false} value={tx.text} wrap={tx.fit === "box" ? "soft" : "off"}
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
        <div className="card grid min-w-0 content-start gap-3 p-4">
          {tool === "crop" ? (
            <>
              <p className="text-[14px] text-muted">Drag over the picture to choose what to keep.{cropBox && cropBox.w > 1 ? ` ${Math.round(cropBox.w)} × ${Math.round(cropBox.h)} px.` : ""}</p>
              <div className="flex gap-2">
                <button type="button" className="btn btn-primary" disabled={!cropBox || cropBox.w < 2 || cropBox.h < 2} onClick={applyCrop}><Crop size={16} />Crop</button>
                <button type="button" className="btn" onClick={() => { setCropBox(null); setTool("select"); }}>Cancel</button>
              </div>
            </>
          ) : layer ? (
            <LayerPanel key={layer.id} l={layer} t={t} unit={unit} patch={patch} setFont={setFont} startEdit={startEdit} remove={remove} duplicate={duplicate} reorder={reorder}
              restore={(l) => { remove(l.id); setOcr((o) => ({ ...o, msg: "The original text is back." })); }} />
          ) : (
            <>
              <div className="text-[13px] font-semibold">New layers</div>
              <Colours value={ink} set={setInk} label="Colour" />
              {["rect", "ellipse", "arrow", "line", "pen", "marker"].includes(tool) && <Num label="Line width" value={stroke} min={1} max={Math.max(40, unit * 20)} set={setWidth} />}
              {tool === "blur" && <Choice label="Hide with" value={blurMode} set={setBlurMode} options={[["pixel", "Pixels"], ["blur", "Blur"], ["solid", "Solid box"]]} />}
              <p className="text-[13px] text-muted">{HINT[tool]}</p>
              <hr className="border-line" />
              <div className="text-[13px] font-semibold">Text in the picture</div>
              <Choice label="Language" value={ocr.lang} set={(v) => setOcr((o) => ({ ...o, lang: v }))} options={LANGS} />
              <button type="button" className="btn" onClick={readText} disabled={ocr.busy}><ScanText size={16} />{ocr.busy ? "Reading…" : "Find text to change"}</button>
              <hr className="border-line" />
              <div className="text-[13px] font-semibold">Whole picture</div>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className="icon-btn h-9 w-9" aria-label="Rotate left" title="Rotate left" onClick={() => whole((d) => rotateDoc(d, -1))}><RotateCcw size={16} /></button>
                <button type="button" className="icon-btn h-9 w-9" aria-label="Rotate right" title="Rotate right" onClick={() => whole((d) => rotateDoc(d, 1))}><RotateCw size={16} /></button>
                <button type="button" className="icon-btn h-9 w-9" aria-label="Flip horizontally" title="Flip horizontally" onClick={() => whole((d) => flipDoc(d, true))}><FlipHorizontal2 size={16} /></button>
                <button type="button" className="icon-btn h-9 w-9" aria-label="Flip vertically" title="Flip vertically" onClick={() => whole((d) => flipDoc(d, false))}><FlipVertical2 size={16} /></button>
                <button type="button" className="icon-btn h-9 w-9" aria-label="Crop" title="Crop" onClick={() => { setTool("crop"); setSel(null); }}><Crop size={16} /></button>
              </div>
              <ResizeBox W={W} H={H} apply={(w, h) => whole((d) => scaleDoc(d, w, h))} />
              <PadBox unit={unit} apply={(p, colour) => whole((d) => { const c = canvas(d.base.width + 2 * p, d.base.height + 2 * p), g = ctx(c); g.fillStyle = colour; g.fillRect(0, 0, c.width, c.height); g.drawImage(d.base, p, p); return shiftDoc(d, c, p, p); })} />
              <Num label="Brightness" value={doc.adj.b} min={-100} max={100} set={(v) => commit({ ...doc, adj: { ...doc.adj, b: v } }, "adj:b")} />
              <Num label="Contrast" value={doc.adj.c} min={-100} max={100} set={(v) => commit({ ...doc, adj: { ...doc.adj, c: v } }, "adj:c")} />
              <Num label="Saturation" value={doc.adj.s} min={-100} max={100} set={(v) => commit({ ...doc, adj: { ...doc.adj, s: v } }, "adj:s")} />
            </>
          )}
          {doc.layers.length > 0 && (
            <>
              <hr className="border-line" />
              <div className="text-[13px] font-semibold">Layers</div>
              <ol className="grid gap-1" aria-label="Layers, top first">
                {[...doc.layers].reverse().map((l) => (
                  <li key={l.id} className={`flex items-center gap-1 rounded-[10px] px-2 py-1 text-[13px] ${l.id === sel ? "bg-brand/15" : ""}`}>
                    <button type="button" className="min-w-0 flex-1 truncate text-start" onClick={() => { setSel(l.id); setTool("select"); }}>{l.kind === "text" ? (l.text.trim() || (l.cover ? "Erased text" : "Text")) : l.kind === "step" ? `Step ${l.n}` : NAMES[l.kind]}</button>
                    <button type="button" className="icon-btn h-7 w-7" aria-label={l.hidden ? "Show" : "Hide"} onClick={() => patch(l.id, { hidden: !l.hidden })}>{l.hidden ? <EyeOff size={13} /> : <Eye size={13} />}</button>
                    <button type="button" className="icon-btn h-7 w-7" aria-label={l.locked ? "Unlock" : "Lock"} onClick={() => patch(l.id, { locked: !l.locked })}>{l.locked ? <Lock size={13} /> : <Unlock size={13} />}</button>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      </div>
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <Choice label="Save as" value={save.fmt} set={(v) => setSave({ ...save, fmt: v as Fmt })} options={[["same", "Same as original"], ["png", "PNG"], ["jpeg", "JPG"], ["webp", "WebP"], ["avif", "AVIF"]]} />
        {save.fmt !== "png" && !(save.fmt === "same" && !/jpe?g|webp/i.test(file?.type ?? "")) && <div className="w-44"><Num label="Quality" value={save.q} min={10} max={100} set={(v) => setSave({ ...save, q: v })} /></div>}
        <Choice label="Size" value={String(save.k)} set={(v) => setSave({ ...save, k: +v })} options={[["0.5", "Half"], ["1", "Same"], ["2", "Double"]]} />
        <button type="button" className="btn btn-primary" onClick={() => saveIt()} disabled={busy}><Download size={16} />{busy ? "Saving…" : "Save picture"}</button>
        <button type="button" className="btn" onClick={() => saveIt(true)} disabled={busy}><ClipboardCopy size={16} />Copy</button>
        <label className="btn cursor-pointer"><Maximize size={16} />Open another<input type="file" accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} /></label>
        {note && <span className="text-[14px] text-muted" aria-live="polite">{note}</span>}
      </div>
      <section aria-live="polite" aria-busy={busy} className="min-w-0">
        {err && <Result out={{ error: err }} tool={kit} />}
        {out && <Result out={out} tool={kit} />}
      </section>
    </div>
  );
}

const HINT: Record<Tool, string> = {
  select: "Click a layer to select it, drag to move it, double-click text to type. Shortcuts: V T R O A L P H B E N C, Delete, Ctrl+D, arrows.",
  text: "Click where the text should go and type. Click existing text to change it.",
  rect: "Drag to draw a rectangle. Shift keeps it square.", ellipse: "Drag to draw an ellipse. Shift keeps it round.",
  arrow: "Drag from the tail to the point. Shift snaps to 45°.", line: "Drag to draw a line. Shift snaps to 45°.",
  pen: "Draw freely.", marker: "Drag over words to highlight them.", blur: "Drag over what to hide: faces, names, numbers.",
  erase: "Drag over something to remove it; the place is filled from what's around it.", step: "Click to place numbered steps: 1, 2, 3…", crop: "",
};

// ---------- the selection frame ----------

function Selection({ l, z }: { l: Layer; z: number }) {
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
      {!l.locked && turns(l) && <span className="ie-h ie-rot" data-h="rot" title="Turn" />}
    </span>
  );
}

// ---------- the panel for the selected layer ----------

type PanelProps = {
  l: Layer; t: TextL | null; unit: number; patch: (id: string, p: Partial<Layer>, key?: string) => void; setFont: (id: string, key: string, bold: boolean, text: string) => Promise<void>;
  startEdit: (id: string) => void; remove: (id: string) => void; duplicate: (l: Layer) => void; reorder: (id: string, to: "up" | "down" | "top" | "bottom") => void; restore: (l: Layer) => void;
};
function LayerPanel({ l, t, unit, patch, setFont, startEdit, remove, duplicate, reorder, restore }: PanelProps) {
  const set = (p: Partial<Layer>, key?: string) => patch(l.id, p, key);
  const toggle = (on: boolean, icon: React.ReactNode, label: string, p: Partial<Layer>) => <button key={label} type="button" className={`icon-btn h-9 w-9 ${on ? "bg-brand text-brand-ink" : ""}`} aria-pressed={on} aria-label={label} title={label} onClick={() => set(p)}>{icon}</button>;
  return (
    <>
      <div className="flex items-center justify-between gap-2"><span className="text-[13px] font-semibold">{l.kind === "text" && l.cover ? "Text from the picture" : NAMES[l.kind]}</span>{l.locked && <span className="text-[12px] text-muted">Locked</span>}</div>
      {t && (
        <>
          <label className="grid gap-1 text-[13px] font-medium text-muted">Words<textarea className="field min-h-16" value={t.text} onChange={(e) => set({ text: e.target.value }, `${t.id}:text`)} /></label>
          <button type="button" className="btn" onClick={() => startEdit(t.id)}><Type size={16} />Type on the picture</button>
          <label className="grid gap-1 text-[13px] font-medium text-muted">Font<select className="field" value={t.font} onChange={(e) => void setFont(t.id, e.target.value, t.bold, t.text)}>{CARD_FONTS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
          <Num label="Size" value={Math.round(t.size)} min={4} max={Math.max(200, unit * 100)} set={(v) => set({ size: v }, `${t.id}:size`)} />
          <div className="flex flex-wrap gap-1.5">
            {toggle(t.bold, <Bold size={16} />, "Bold", { bold: !t.bold })}{toggle(t.italic, <Italic size={16} />, "Italic", { italic: !t.italic })}
            {toggle(t.under, <Underline size={16} />, "Underline", { under: !t.under })}{toggle(t.strike, <Strikethrough size={16} />, "Strikethrough", { strike: !t.strike })}
            <span className="mx-0.5 w-px bg-line" />
            {(["left", "center", "right"] as Align[]).map((a) => toggle(t.align === a, a === "left" ? <AlignLeft size={16} /> : a === "center" ? <AlignCenter size={16} /> : <AlignRight size={16} />, `Align ${a === "center" ? "centre" : a}`, { align: a }))}
          </div>
          <Colours value={t.color} set={(v) => set({ color: v }, `${t.id}:color`)} label="Colour" />
          <Colours value={t.bg} set={(v) => set({ bg: v }, `${t.id}:bg`)} label="Highlight" none />
          <Num label="Line spacing" value={Math.round(t.lh * 100)} min={70} max={300} unit="%" set={(v) => set({ lh: v / 100 }, `${t.id}:lh`)} />
          <Num label="Letter spacing" value={Math.round(t.ls * 10) / 10} min={-20} max={Math.max(40, unit * 20)} step={0.1} set={(v) => set({ ls: v }, `${t.id}:ls`)} />
          <Colours value={t.outline} set={(v) => set({ outline: v, ow: v && !t.ow ? Math.max(1, Math.round(t.size / 12)) : t.ow }, `${t.id}:outline`)} label="Outline" none />
          {t.outline && <Num label="Outline width" value={t.ow} min={0} max={Math.max(20, t.size / 3)} set={(v) => set({ ow: v }, `${t.id}:ow`)} />}
          <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="accent-[var(--accent)]" checked={t.shadow} onChange={(e) => set({ shadow: e.target.checked })} />Shadow</label>
          <Choice label="Width" value={t.fit} set={(v) => set({ fit: v as TextL["fit"] })} options={[["auto", "Grows with the words"], ["box", "Wraps in the box"]]} />
          {t.cover && (
            <>
              <Choice label="Behind the old words" value={t.cover.fill === "auto" ? "auto" : "colour"} set={(v) => set({ cover: { ...t.cover!, fill: v === "auto" ? "auto" : "#ffffff" } })} options={[["auto", "Filled from around"], ["colour", "One colour"]]} />
              {t.cover.fill !== "auto" && <Colours value={t.cover.fill} set={(v) => set({ cover: { ...t.cover!, fill: v } }, `${t.id}:cover`)} label="Fill colour" />}
              <button type="button" className="btn" onClick={() => restore(l)}>Put the original text back</button>
            </>
          )}
        </>
      )}
      {(l.kind === "rect" || l.kind === "ellipse") && (
        <>
          <Colours value={l.stroke} set={(v) => set({ stroke: v }, `${l.id}:stroke`)} label="Line colour" none />
          <Colours value={l.fill} set={(v) => set({ fill: v }, `${l.id}:fill`)} label="Fill" none />
          <Num label="Line width" value={l.sw} min={0} max={Math.max(40, unit * 20)} set={(v) => set({ sw: v }, `${l.id}:sw`)} />
          {l.kind === "rect" && <Num label="Rounded corners" value={l.radius} min={0} max={Math.max(100, unit * 50)} set={(v) => set({ radius: v }, `${l.id}:radius`)} />}
          <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="accent-[var(--accent)]" checked={l.dash} onChange={(e) => set({ dash: e.target.checked })} />Dashed</label>
          <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="accent-[var(--accent)]" checked={l.shadow} onChange={(e) => set({ shadow: e.target.checked })} />Shadow</label>
        </>
      )}
      {isLine(l) && (
        <>
          <Colours value={l.color} set={(v) => set({ color: v }, `${l.id}:color`)} label="Colour" />
          <Num label="Width" value={l.sw} min={1} max={Math.max(40, unit * 20)} set={(v) => set({ sw: v }, `${l.id}:sw`)} />
          <Choice label="Heads" value={l.kind === "line" ? "none" : l.head} set={(v) => set({ kind: v === "none" ? "line" : "arrow", head: v as "end" | "both" | "none" } as Partial<Layer>)} options={[["end", "One end"], ["both", "Both ends"], ["none", "None (a line)"]]} />
          <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="accent-[var(--accent)]" checked={l.dash} onChange={(e) => set({ dash: e.target.checked })} />Dashed</label>
          <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="accent-[var(--accent)]" checked={l.shadow} onChange={(e) => set({ shadow: e.target.checked })} />Shadow</label>
        </>
      )}
      {l.kind === "pen" && (
        <>
          <Colours value={l.color} set={(v) => set({ color: v }, `${l.id}:color`)} label="Colour" />
          <Num label="Width" value={Math.round(l.sw)} min={1} max={Math.max(120, unit * 60)} set={(v) => set({ sw: v }, `${l.id}:sw`)} />
          <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="accent-[var(--accent)]" checked={l.marker} onChange={(e) => set({ marker: e.target.checked })} />Highlighter (see-through)</label>
        </>
      )}
      {l.kind === "blur" && (
        <>
          <Choice label="Hide with" value={l.mode} set={(v) => set({ mode: v as "pixel" | "blur" | "solid" })} options={[["pixel", "Pixels"], ["blur", "Blur"], ["solid", "Solid box"]]} />
          {l.mode === "solid" ? <Colours value={l.color} set={(v) => set({ color: v }, `${l.id}:color`)} label="Colour" /> : <Num label="Strength" value={Math.round(l.amt)} min={2} max={Math.max(60, unit * 30)} set={(v) => set({ amt: v }, `${l.id}:amt`)} />}
          {l.mode === "blur" && <p className="text-[13px] text-muted">For names and numbers, Pixels or Solid box can&apos;t be undone by anyone; a light blur sometimes can.</p>}
        </>
      )}
      {l.kind === "erase" && <><Choice label="Fill with" value={l.fill === "auto" ? "auto" : "colour"} set={(v) => set({ fill: v === "auto" ? "auto" : "#ffffff" })} options={[["auto", "What's around it"], ["colour", "One colour"]]} />{l.fill !== "auto" && <Colours value={l.fill} set={(v) => set({ fill: v }, `${l.id}:fill`)} label="Colour" />}</>}
      {l.kind === "step" && (
        <>
          <Num label="Number" value={l.n} min={0} max={999} set={(v) => set({ n: v }, `${l.id}:n`)} />
          <Colours value={l.color} set={(v) => set({ color: v }, `${l.id}:color`)} label="Colour" />
          <Num label="Size" value={Math.round(l.w)} min={8} max={Math.max(200, unit * 80)} set={(v) => set({ x: l.x + (l.w - v) / 2, y: l.y + (l.h - v) / 2, w: v, h: v }, `${l.id}:size`)} />
        </>
      )}
      {l.kind !== "erase" && <Num label="Opacity" value={l.op} min={0} max={100} unit="%" set={(v) => set({ op: v }, `${l.id}:op`)} />}
      {turns(l) && <Num label="Turn" value={Math.round(l.rot)} min={0} max={359} unit="°" set={(v) => set({ rot: v }, `${l.id}:rot`)} />}
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className="icon-btn h-9 w-9" aria-label="Bring to front" title="Bring to front" onClick={() => reorder(l.id, "top")}><BringToFront size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9" aria-label="Bring forward" title="Bring forward" onClick={() => reorder(l.id, "up")}><ChevronUp size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9" aria-label="Send backward" title="Send backward" onClick={() => reorder(l.id, "down")}><ChevronDown size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9" aria-label="Send to back" title="Send to back" onClick={() => reorder(l.id, "bottom")}><SendToBack size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9" aria-label="Duplicate" title="Duplicate (Ctrl+D)" onClick={() => duplicate(l)}><Copy size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9" aria-label="Delete" title="Delete" onClick={() => remove(l.id)}><Trash2 size={16} /></button>
      </div>
    </>
  );
}

// ---------- small fields ----------

function Num({ label, value, min, max, step = 1, unit, set }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; set: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="grid gap-1 text-[13px] font-medium text-muted">
      <span className="flex items-center justify-between gap-2">
        <span>{label}</span>
        <span className="flex items-center gap-1">
          <input type="number" aria-label={`${label} value`} className="field h-7 w-[4.5rem] px-2 py-0 text-end tabular" min={min} step={step} value={draft ?? String(Math.round(value / step) * step)}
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
  return (
    <div className="grid gap-1 text-[13px] font-medium text-muted">
      <span>{label}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {none && <button type="button" aria-label={`${label}: none`} aria-pressed={!value} onClick={() => set("")} className={`ie-swatch ie-none ${!value ? "ie-on" : ""}`} />}
        {SWATCHES.map((c) => <button key={c} type="button" aria-label={`${label}: ${c}`} aria-pressed={value === c} onClick={() => set(c)} className={`ie-swatch ${value === c ? "ie-on" : ""}`} style={{ background: c }} />)}
        <input type="color" aria-label={`${label}: any colour`} value={value || "#000000"} onChange={(e) => set(e.target.value)} className="h-7 w-9 cursor-pointer rounded-[8px] border border-line" />
      </div>
    </div>
  );
}

function ResizeBox({ W, H, apply }: { W: number; H: number; apply: (w: number, h: number) => void }) {
  const [w, setW] = useState(""), [h, setH] = useState("");
  const nw = +w || (h ? Math.round((+h * W) / H) : W), nh = +h || (w ? Math.round((+w * H) / W) : H);
  return (
    <div className="grid gap-1 text-[13px] font-medium text-muted">
      <span>Resize (blank keeps the shape)</span>
      <div className="flex items-center gap-1.5">
        <input className="field h-8 w-20 tabular" inputMode="numeric" aria-label="Width in pixels" placeholder={String(W)} value={w} onChange={(e) => { setW(e.target.value.replace(/\D/g, "")); setH(""); }} />
        ×
        <input className="field h-8 w-20 tabular" inputMode="numeric" aria-label="Height in pixels" placeholder={String(H)} value={h} onChange={(e) => { setH(e.target.value.replace(/\D/g, "")); setW(""); }} />
        <button type="button" className="btn h-8 px-3" disabled={(!w && !h) || nw < 1 || nh < 1 || nw > 16384 || nh > 16384} onClick={() => { apply(nw, nh); setW(""); setH(""); }}>Apply</button>
      </div>
    </div>
  );
}

function PadBox({ unit, apply }: { unit: number; apply: (p: number, colour: string) => void }) {
  const [p, setP] = useState(unit * 20), [c, setC] = useState("#ffffff");
  return (
    <div className="grid gap-1 text-[13px] font-medium text-muted">
      <span>Space around</span>
      <div className="flex items-center gap-1.5">
        <input className="field h-8 w-20 tabular" type="number" min={1} aria-label="Space in pixels" value={p} onChange={(e) => setP(Math.max(1, Math.min(4000, Math.round(+e.target.value) || 1)))} />
        <input type="color" aria-label="Space colour" value={c} onChange={(e) => setC(e.target.value)} className="h-8 w-9 cursor-pointer rounded-[8px] border border-line" />
        <button type="button" className="btn h-8 px-3" onClick={() => apply(p, c)}>Add</button>
      </div>
    </div>
  );
}
