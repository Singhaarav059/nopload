"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Crop, Download, Eraser, FileUp, FlipHorizontal2, FlipVertical2, Pencil, RotateCcw, RotateCw, Type, Undo2 } from "lucide-react";
import type { KitTool, Out } from "@/lib/kit/types";
import { Result } from "../KitWorkspace";
import { clearHandoff, peekHandoff } from "../handoff";
import { canvas, convolve, ctx, decode, draw, encode, extOf, pixels, put, rename, resample, type Cv, type Fmt } from "@/lib/kit/lib/img";
import { adjust, boxBlur, FILTERS } from "@/lib/kit/images";
import { dilate, maskWindow, stampBrush } from "@/lib/kit/lib/ai-engine";
import { inWorker } from "@/lib/kit/lib/fills";
import { N_, useKitT } from "../words";
import { PhotoPerspective, rectifyPhoto } from "./PhotoPerspective";
import type { PerspectivePlan } from "@/lib/kit/lib/photo-perspective";

type Adj = { exp: number; b: number; c: number; s: number; vib: number; temp: number; tint: number; h: number; blur: number; sharp: number; vig: number; filter: string; amt: number };
const ZERO: Adj = { exp: 0, b: 0, c: 0, s: 0, vib: 0, temp: 0, tint: 0, h: 0, blur: 0, sharp: 0, vig: 0, filter: "none", amt: 100 };
// [key, label, slider min, slider max, typed max (past the slider's end)]
const SLIDERS: [keyof Adj, string, number, number, number?][] = [["exp", N_("Exposure"), -100, 100], ["b", N_("Brightness"), -100, 100], ["c", N_("Contrast"), -100, 100], ["s", N_("Saturation"), -100, 100], ["vib", N_("Vibrance"), -100, 100], ["temp", N_("Warmth"), -100, 100], ["tint", N_("Tint"), -100, 100], ["h", N_("Hue"), -180, 180], ["blur", N_("Blur"), 0, 40, 200], ["sharp", N_("Sharpen"), 0, 100], ["vig", N_("Vignette"), 0, 100]];
type Stroke = { color: string; size: number; pts: [number, number][] };
const RATIOS: [string, number][] = [[N_("Free"), 0], ["1:1", 1], ["4:5", 4 / 5], ["2:3", 2 / 3], ["3:2", 3 / 2], ["3:4", 3 / 4], ["4:3", 4 / 3], ["16:9", 16 / 9], ["9:16", 9 / 16], ["21:9", 21 / 9]];
type Box = { x: number; y: number; w: number; h: number };
// Text placed on the photo, centred on (x, y) in full-size pixels.
type Txt = { text: string; x: number; y: number; size: number; color: string; font: string; bold: boolean; outline: boolean };
const FONTS: [string, string][] = [["sans-serif", N_("Sans")], ["serif", N_("Serif")], ["monospace", N_("Monospace")], ["cursive", N_("Handwriting")], ["Impact, 'Arial Black', sans-serif", N_("Poster")]];
// The filters (FILTERS in lib/kit/images) by name; one not listed shows its key.
const FILTER_NAMES: Record<string, string> = {
  grayscale: N_("Grayscale"), sepia: N_("Sepia"), invert: N_("Invert"), vintage: N_("Vintage"), warm: N_("Warm"), cool: N_("Cool"), vivid: N_("Vivid"), dramatic: N_("Dramatic"),
  fade: N_("Fade"), noir: N_("Noir"), "golden-hour": N_("Golden hour"), cyberpunk: N_("Cyberpunk"), polaroid: N_("Polaroid"), kodachrome: N_("Kodachrome"),
};

// The photo turned by `deg` and enlarged just enough that no blank corner shows; same size out.
function straighten(s: Cv, deg: number): Cv {
  const a = (Math.abs(deg) * Math.PI) / 180, w = s.width, h = s.height;
  const k = Math.cos(a) + Math.max(w / h, h / w) * Math.sin(a);
  const c = canvas(w, h), g = ctx(c);
  g.imageSmoothingQuality = "high";
  g.translate(w / 2, h / 2); g.rotate((deg * Math.PI) / 180); g.scale(k, k);
  g.drawImage(s, -w / 2, -h / 2);
  return c;
}

function drawTexts(out: Cv, texts: Txt[], scale: number) {
  const g = ctx(out);
  g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
  for (const t of texts) {
    const size = t.size * scale, lines = t.text.split("\n");
    g.font = `${t.bold ? 700 : 400} ${size}px ${t.font}`;
    // A dark outline for light text and a light one for dark text, so it reads on any photo.
    const [r, gr, b] = [1, 3, 5].map((i) => parseInt(t.color.slice(i, i + 2), 16) || 0);
    g.strokeStyle = 0.299 * r + 0.587 * gr + 0.114 * b > 140 ? "#000" : "#fff";
    g.lineWidth = Math.max(1, size / 7);
    g.fillStyle = t.color;
    lines.forEach((line, i) => {
      const y = (t.y + (i - (lines.length - 1) / 2) * t.size * 1.2) * scale;
      if (t.outline) g.strokeText(line, t.x * scale, y);
      g.fillText(line, t.x * scale, y);
    });
  }
}

// Apply everything to a copy of `src`; `scale` maps full-size coordinates onto `src`.
function render(src: Cv, a: Adj, strokes: Stroke[], scale: number, texts: Txt[] = []): Cv {
  const c = draw(src);
  const p = pixels(c), d = p.data;
  if (a.filter !== "none" && FILTERS[a.filter]) {
    if (a.amt >= 100) FILTERS[a.filter](d);
    else { const copy = new Uint8ClampedArray(d); FILTERS[a.filter](copy); const t = a.amt / 100; for (let i = 0; i < d.length; i++) d[i] = d[i] + (copy[i] - d[i]) * t; }
  }
  if (a.exp || a.b || a.c || a.s || a.vib || a.temp || a.tint || a.h) adjust(d, a);
  if (a.blur) boxBlur(d, c.width, c.height, Math.max(1, Math.round(a.blur * scale)));
  if (a.vig) {
    const cx = c.width / 2, cy = c.height / 2, max = Math.hypot(cx, cy), k = a.vig / 100;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const r = Math.hypot(x - cx, y - cy) / max, f = 1 - k * Math.max(0, (r - 0.35) / 0.65) ** 1.6, i = (y * c.width + x) * 4; d[i] *= f; d[i + 1] *= f; d[i + 2] *= f; }
  }
  put(c, p);
  const out = a.sharp ? convolve(c, [0, -1, 0, -1, 5, -1, 0, -1, 0], a.sharp / 100) : c;
  if (strokes.length) {
    const g = ctx(out); g.lineCap = g.lineJoin = "round";
    for (const s of strokes) { g.strokeStyle = s.color; g.lineWidth = s.size * scale; g.beginPath(); s.pts.forEach(([x, y], i) => (i ? g.lineTo(x * scale, y * scale) : g.moveTo(x * scale, y * scale))); if (s.pts.length === 1) g.lineTo(s.pts[0][0] * scale + 0.1, s.pts[0][1] * scale); g.stroke(); }
  }
  if (texts.length) drawTexts(out, texts, scale);
  return out;
}

export default function PhotoEditor({ tool }: { tool: KitTool }) {
  const t = useKitT();
  const [file, setFile] = useState<File | null>(null);
  const [base, setBase] = useState<Cv | null>(null);
  const [hist, setHist] = useState<{ base: Cv; strokes: Stroke[]; adj: Adj; texts: Txt[]; tilt: number }[]>([]);
  const [adj, setAdj] = useState<Adj>(ZERO);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [mode, setMode] = useState<"adjust" | "crop" | "draw" | "text" | "erase">("adjust");
  const [texts, setTexts] = useState<Txt[]>([]);
  const [style, setStyle] = useState(() => ({ text: t("Your text"), size: 64, color: "#ffffff", font: "sans-serif", bold: true, outline: true }));
  // Straighten: degrees, shown in the preview until applied.
  const [tilt, setTilt] = useState(0);
  const [ratio, setRatio] = useState(0);
  const [ownRatio, setOwnRatio] = useState("");
  const [perspective, setPerspective] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const [pen, setPen] = useState({ color: "#ef4444", size: 12 });
  const [fmt, setFmt] = useState<Fmt>("same"), [q, setQ] = useState(90), [maxSide, setMaxSide] = useState(0);
  const [out, setOut] = useState<Out | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const view = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const live = useRef<Stroke | null>(null);
  // Object eraser: what is painted over (a byte a pixel of the photo, 255 = remove) and the strokes drawn on the overlay.
  const [eraser, setEraser] = useState(40), [filling, setFilling] = useState(""), [markedOn, setMarkedOn] = useState<Cv | null>(null);
  const mask = useRef<{ base: Cv; m: Uint8Array } | null>(null), marks = useRef<{ r: number; pts: [number, number][] }[]>([]), mark = useRef<HTMLCanvasElement>(null), paint = useRef<{ r: number; pts: [number, number][] } | null>(null);

  const scale = base ? Math.min(1, 1400 / Math.max(base.width, base.height)) : 1;
  // A scaled copy for fast previews; adjustments re-run on this, not the full image.
  const small = useMemo(() => (base ? draw(base, Math.round(base.width * scale), Math.round(base.height * scale)) : null), [base, scale]);

  const perspectiveSource = useMemo(() => {
    if (!perspective || !small) return null;
    const photo = tilt ? straighten(small, tilt) : small;
    return strokes.length || texts.length ? render(photo, ZERO, strokes, scale, texts) : photo;
  }, [perspective, small, tilt, strokes, texts, scale]);
  const finishPerspectivePreview = useMemo(() => (p: Cv) => render(p, adj, [], 1), [adj]);

  async function open(f?: File | null) {
    if (!f) return;
    setErr(""); setOut(null);
    try { const bmp = await decode(f); setBase(draw(bmp)); bmp.close?.(); setFile(f); setHist([]); setAdj(ZERO); setStrokes([]); setTexts([]); setTilt(0); setBox(null); setPerspective(false); setMode("adjust"); }
    catch (e) { setErr((e as Error).message || t("Couldn't open that image.")); }
  }
  // A file dropped on "Drop anything" opens straight away.
  useEffect(() => { const f = peekHandoff()?.files.find((x) => /^image\//.test(x.type) || /\.(heic|heif|tiff?|avif)$/i.test(x.name)); clearHandoff(); if (f) decode(f).then((bmp) => { setBase(draw(bmp)); bmp.close?.(); setFile(f); }, () => {}); }, []);
  // Text already on the photo can be picked, moved and changed: a click picks it, a second click types in it.
  const [selT, setSelT] = useState<number | null>(null), [hovT, setHovT] = useState<number | null>(null);
  const [draggingText, setDraggingText] = useState(false);
  const tdrag = useRef<{ i: number; x: number; y: number; ox: number; oy: number; moved: boolean; again: boolean } | null>(null);
  const snapped = useRef(false), txtRef = useRef<HTMLTextAreaElement>(null), gauge = useRef<CanvasRenderingContext2D | null>(null);
  const sel = selT !== null && texts[selT] ? selT : null;
  const cur = sel !== null ? texts[sel] : style;
  const setCur = (p: Partial<Txt>) => {
    if (sel === null) { setStyle((v) => ({ ...v, ...p })); return; }
    if (!snapped.current) { snapshot(); snapped.current = true; }
    setTexts((all) => all.map((x, i) => (i === sel ? { ...x, ...p } : x)));
    if (!("text" in p)) setStyle((v) => ({ ...v, ...p }));
  };
  const pick = (i: number | null) => { snapped.current = false; setSelT(i); };
  // Where a text sits on the photo, in the photo's pixels (centred on its point).
  const boxOfText = (x: Txt) => {
    const g = (gauge.current ??= document.createElement("canvas").getContext("2d"));
    const lines = x.text.split("\n");
    let w = x.size;
    if (g) { g.font = `${x.bold ? 700 : 400} ${x.size}px ${x.font}`; w = Math.max(x.size * 0.6, ...lines.map((l) => g.measureText(l).width)); }
    const h = lines.length * x.size * 1.2;
    return { x: x.x - w / 2, y: x.y - h / 2, w, h };
  };
  const textAt = (px: number, py: number, tol: number) => {
    for (let i = texts.length - 1; i >= 0; i--) { const b = boxOfText(texts[i]); if (px >= b.x - tol && px <= b.x + b.w + tol && py >= b.y - tol && py <= b.y + b.h + tol) return i; }
    return null;
  };
  const snapshot = () => base && setHist((h) => [...h.slice(-19), { base, strokes, adj, texts, tilt }]);
  const undo = () => { const last = hist[hist.length - 1]; if (!last) return; setBase(last.base); setStrokes(last.strokes); setAdj(last.adj); setTexts(last.texts); setHist(hist.slice(0, -1)); setTilt(last.tilt); setBox(null); setPerspective(false); setOut(null); };

  // The red marks over the preview, redrawn whenever the preview is (it resizes the canvas).
  const drawMarks = () => {
    const m = mark.current, v = view.current;
    if (!m || !v || !base) return;
    if (m.width !== v.width || m.height !== v.height) { m.width = v.width; m.height = v.height; }
    const g = m.getContext("2d")!; g.clearRect(0, 0, m.width, m.height);
    if (mode !== "erase") return;
    const k = m.width / base.width;
    g.lineCap = g.lineJoin = "round"; g.strokeStyle = "rgb(239 68 68 / .55)"; g.fillStyle = "rgb(239 68 68 / .55)";
    for (const s of mask.current?.base === base ? marks.current : []) {
      g.lineWidth = s.r * 2 * k; g.beginPath(); s.pts.forEach(([x, y], i) => (i ? g.lineTo(x * k, y * k) : g.moveTo(x * k, y * k)));
      if (s.pts.length === 1) { g.beginPath(); g.arc(s.pts[0][0] * k, s.pts[0][1] * k, s.r * k, 0, Math.PI * 2); g.fill(); } else g.stroke();
    }
  };
  const clearMarks = () => { marks.current = []; mask.current = null; paint.current = null; setMarkedOn(null); drawMarks(); };
  // Paint the preview.
  useEffect(() => {
    if (perspective || !small || !view.current) return;
    const h = setTimeout(() => {
      const v = view.current;
      if (!v) return;
      const c = render(tilt ? straighten(small, tilt) : small, adj, strokes, scale, texts);
      v.width = c.width; v.height = c.height;
      const g = v.getContext("2d")!; g.drawImage(c, 0, 0);
      drawMarks();
      if (mode === "crop" && box) {
        g.fillStyle = "rgb(0 0 0 / .5)"; g.beginPath(); g.rect(0, 0, v.width, v.height); g.rect(box.x * scale, box.y * scale, box.w * scale, box.h * scale); g.fill("evenodd");
        g.strokeStyle = "#fff"; g.lineWidth = 2; g.setLineDash([6, 4]); g.strokeRect(box.x * scale, box.y * scale, box.w * scale, box.h * scale);
      }
    }, 16);
    return () => clearTimeout(h);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [small, adj, strokes, texts, tilt, mode, box, scale, perspective]);

  const at = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => { const r = e.currentTarget.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * base!.width, ((e.clientY - r.top) / r.height) * base!.height]; };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!base || mode === "adjust") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = at(e);
    if (mode === "erase") {
      if (mask.current?.base !== base) { mask.current = { base, m: new Uint8Array(base.width * base.height) }; marks.current = []; }
      const rect = e.currentTarget.getBoundingClientRect(), r = (eraser / 2) * (base.width / rect.width);
      paint.current = { r, pts: [[x, y]] }; marks.current.push(paint.current);
      stampBrush(new Uint8Array(0), mask.current.m, base.width, base.height, { mode: "erase", r, pts: [[x, y]] });
      setMarkedOn(base); drawMarks();
    }
    else if (mode === "crop") { drag.current = { x, y }; setBox({ x, y, w: 0, h: 0 }); }
    else if (mode === "text") {
      const rect = e.currentTarget.getBoundingClientRect(), hit = textAt(x, y, 10 * (base.width / rect.width));
      if (hit !== null) { tdrag.current = { i: hit, x, y, ox: texts[hit].x, oy: texts[hit].y, moved: false, again: sel === hit }; setDraggingText(true); pick(hit); }
      else if (sel !== null) pick(null);
      else if (style.text.trim()) { snapshot(); setTexts((all) => [...all, { ...style, x, y }]); snapped.current = true; setSelT(texts.length); }
    }
    else { live.current = { ...pen, pts: [[x, y]] }; snapshot(); setStrokes((s) => [...s, live.current!]); }
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!base) return;
    const [x, y] = at(e);
    const td = tdrag.current;
    if (td) {
      const r = e.currentTarget.getBoundingClientRect();
      if (!td.moved && Math.hypot(x - td.x, y - td.y) * (r.width / base.width) < 4) return;
      if (!td.moved) { td.moved = true; snapshot(); snapped.current = true; }
      setTexts((all) => all.map((q, i) => (i === td.i ? { ...q, x: Math.max(0, Math.min(base.width, td.ox + x - td.x)), y: Math.max(0, Math.min(base.height, td.oy + y - td.y)) } : q)));
      return;
    }
    if (mode === "text") { const r = e.currentTarget.getBoundingClientRect(), h = textAt(x, y, 10 * (base.width / r.width)); if (h !== hovT) setHovT(h); }
    if (mode === "crop" && drag.current) {
      const o = drag.current; let w = x - o.x, h = y - o.y;
      if (ratio) { const sw = Math.sign(w) || 1, sh = Math.sign(h) || 1; if (Math.abs(w) / ratio > Math.abs(h)) h = (Math.abs(w) / ratio) * sh; else w = Math.abs(h) * ratio * sw; }
      const bx = Math.max(0, Math.min(o.x, o.x + w)), by = Math.max(0, Math.min(o.y, o.y + h));
      setBox({ x: bx, y: by, w: Math.min(base.width - bx, Math.abs(w)), h: Math.min(base.height - by, Math.abs(h)) });
    } else if (mode === "erase" && paint.current && mask.current) {
      const p = paint.current; p.pts.push([x, y]);
      stampBrush(new Uint8Array(0), mask.current.m, base.width, base.height, { mode: "erase", r: p.r, pts: p.pts }, 1, p.pts.length - 1);
      drawMarks();
    } else if (mode === "draw" && live.current) {
      live.current.pts.push([x, y]); setStrokes((s) => [...s.slice(0, -1), { ...live.current! }]);
    }
  };
  const up = () => {
    const td = tdrag.current;
    tdrag.current = null;
    if (td) setDraggingText(false);
    if (td && !td.moved && td.again) { txtRef.current?.focus(); txtRef.current?.select(); }
    drag.current = null; live.current = null; paint.current = null; };

  useEffect(() => {
    if (mode !== "text") return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "Escape") pick(null);
      else if ((e.key === "Delete" || e.key === "Backspace") && sel !== null) { e.preventDefault(); snapshot(); setTexts((all) => all.filter((_, i) => i !== sel)); pick(null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const marked = markedOn === base;
  const geo = (f: (src: Cv) => Cv) => { if (!base) return; snapshot(); setBase(f(base)); setStrokes([]); setTexts([]); setTilt(0); setBox(null); setPerspective(false); };
  // A pending straighten, drawing and text are baked in before geometry changes, as the preview shows them.
  const bake = (s: Cv) => { const u = tilt ? straighten(s, tilt) : s; return strokes.length || texts.length ? render(u, ZERO, strokes, 1, texts) : u; };
  const rot = (deg: 90 | -90) => geo((s0) => { const s = bake(s0), c = canvas(s.height, s.width), g = ctx(c); g.translate(c.width / 2, c.height / 2); g.rotate((deg * Math.PI) / 180); g.drawImage(s, -s.width / 2, -s.height / 2); return c; });
  const flip = (hz: boolean) => geo((s0) => { const s = bake(s0), c = canvas(s.width, s.height), g = ctx(c); g.translate(hz ? c.width : 0, hz ? 0 : c.height); g.scale(hz ? -1 : 1, hz ? 1 : -1); g.drawImage(s, 0, 0); return c; });
  const applyTilt = () => { if (tilt) geo(bake); };
  async function applyPerspective(plan: PerspectivePlan) {
    if (!base || busy) return;
    setBusy(true); setErr("");
    try {
      await new Promise((resolve) => setTimeout(resolve, 20));
      const corrected = rectifyPhoto(bake(base), plan);
      geo(() => corrected);
      setOut(null); setMode("adjust");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  // A ratio starts the crop box at the largest centred area of that shape.
  const pickRatio = (r: number) => { setRatio(r); if (r && base) { const w = Math.min(base.width, base.height * r), h = w / r; setBox({ x: (base.width - w) / 2, y: (base.height - h) / 2, w, h }); } };
  const applyCrop = () => { if (!box || box.w < 2 || box.h < 2) return; geo((s) => { const b = bake(s), c = canvas(box.w, box.h); ctx(c).drawImage(b, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h); return c; }); setMode("adjust"); };

  // Fills the painted places from what is around them (inpaint.ts, in a worker), working on a window round them.
  async function remove() {
    if (!base || mask.current?.base !== base) return;
    const W = base.width, H = base.height, m = mask.current.m, tight = maskWindow(m, W, H, 0);
    if (!tight) return;
    setFilling(t("Filling…")); setErr("");
    try {
      await new Promise((r) => setTimeout(r, 20));
      const win = maskWindow(m, W, H, Math.max(48, Math.max(tight.w, tight.h)))!;
      const sub = new Uint8Array(win.w * win.h);
      for (let y = 0; y < win.h; y++) sub.set(m.subarray((win.y + y) * W + win.x, (win.y + y) * W + win.x + win.w), y * win.w);
      const hole = dilate(sub, win.w, win.h, 3);
      const src = ctx(base).getImageData(win.x, win.y, win.w, win.h);
      const k = Math.min(1, Math.sqrt(1.2e6 / (win.w * win.h))), sw = Math.max(1, Math.round(win.w * k)), sh = Math.max(1, Math.round(win.h * k));
      let px = new Uint8ClampedArray(src.data), sm = new Uint8Array(hole);
      if (k < 1) {
        const c = canvas(win.w, win.h); put(c, src); px = new Uint8ClampedArray(pixels(resample(c, sw, sh)).data);
        sm = new Uint8Array(sw * sh);
        for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) sm[y * sw + x] = hole[Math.min(win.h - 1, Math.floor(y / k)) * win.w + Math.min(win.w - 1, Math.floor(x / k))];
      }
      const done = await inWorker(px, sw, sh, sm, "auto");
      let fill = done;
      if (k < 1) { const c = canvas(sw, sh); put(c, new ImageData(new Uint8ClampedArray(done), sw, sh)); fill = pixels(resample(c, win.w, win.h)).data; }
      const d = src.data;
      for (let j = 0; j < hole.length; j++) if (hole[j]) { d[j * 4] = fill[j * 4]; d[j * 4 + 1] = fill[j * 4 + 1]; d[j * 4 + 2] = fill[j * 4 + 2]; }
      const nc = draw(base);
      ctx(nc).putImageData(src, win.x, win.y);
      snapshot(); setBase(nc); setOut(null); clearMarks();
    } catch (e) { setErr((e as Error).message || t("Couldn't fill that place.")); } finally { setFilling(""); }
  }

  async function save() {
    if (!base || !file) return;
    setBusy(true); setErr("");
    try {
      await new Promise((r) => setTimeout(r, 20));
      const full = render(tilt ? straighten(base, tilt) : base, adj, strokes, 1, texts), side = Math.max(full.width, full.height);
      const c = maxSide && side > maxSide ? resample(full, Math.max(1, Math.round((full.width * maxSide) / side)), Math.max(1, Math.round((full.height * maxSide) / side))) : full;
      const isAvif = /^image\/avif$/i.test(file.type) || /\.avif$/i.test(file.name);
      const requested = fmt === "same" ? (isAvif ? "avif" : /png|gif|svg|bmp/i.test(file.type) ? "png" : /webp/.test(file.type) ? "webp" : "jpeg") : fmt;
      let actual = requested, blob: Blob;
      try {
        blob = await encode(c, requested, q / 100);
      } catch (error) {
        if (requested !== "avif") throw error;
        // PNG can preserve the cropped alpha; never silently flatten to JPG.
        actual = "png";
        blob = await encode(c, actual);
      }
      const size = `${c.width} × ${c.height} px`;
      const note = actual === requested ? size : `${t("The AVIF encoder failed on this picture.")} ${t("Save as")}: PNG · ${size}`;
      setOut({ image: blob, name: rename(file.name, extOf(actual), "-edited"), note });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  if (!base) return (
    <div className="grid gap-4">
      <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void open(e.dataTransfer.files[0]); }} className="dropzone grid cursor-pointer place-items-center gap-3 rounded-[24px] border-2 border-dashed border-line bg-surface p-10 text-center">
        <FileUp size={28} className="text-muted" />
        <span className="btn btn-primary">{t("Choose a photo")}</span>
        <span className="text-[14px] text-muted">{t("JPG, PNG, WebP, HEIC, AVIF, TIFF… or drop one here. It never leaves your device.")}</span>
        <input type="file" accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {err && <Result out={{ error: err }} tool={tool} />}
    </div>
  );

  const tab = (m: typeof mode, icon: React.ReactNode, label: string) => <button key={m} type="button" role="tab" aria-selected={mode === m} disabled={busy} onClick={() => { setMode(m); setBox(null); setPerspective(false); if (m === "erase" && (tilt || strokes.length || texts.length)) geo(bake); }} className={`pill h-11 gap-2 px-3 sm:h-9 ${mode === m ? "bg-brand text-brand-ink" : ""}`}>{icon}{label}</button>;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-2" role="tablist">{tab("adjust", null, t("Adjust"))}{tab("crop", <Crop size={15} />, t("Crop"))}{tab("draw", <Pencil size={15} />, t("Draw"))}{tab("text", <Type size={15} />, t("Text"))}{tab("erase", <Eraser size={15} />, t("Erase"))}</div>
        <span className="mx-1 h-6 w-px bg-line" />
        <button type="button" className="icon-btn h-11 w-11 sm:h-9 sm:w-9" aria-label={t("Rotate left")} disabled={busy} onClick={() => rot(-90)}><RotateCcw size={16} /></button>
        <button type="button" className="icon-btn h-11 w-11 sm:h-9 sm:w-9" aria-label={t("Rotate right")} disabled={busy} onClick={() => rot(90)}><RotateCw size={16} /></button>
        <button type="button" className="icon-btn h-11 w-11 sm:h-9 sm:w-9" aria-label={t("Flip horizontally")} disabled={busy} onClick={() => flip(true)}><FlipHorizontal2 size={16} /></button>
        <button type="button" className="icon-btn h-11 w-11 sm:h-9 sm:w-9" aria-label={t("Flip vertically")} disabled={busy} onClick={() => flip(false)}><FlipVertical2 size={16} /></button>
        <button type="button" className="icon-btn h-11 w-11 sm:h-9 sm:w-9" aria-label={t("Undo")} disabled={!hist.length || busy} onClick={undo}><Undo2 size={16} /></button>
        <span className="ms-auto text-[13px] text-muted tabular">{base.width} × {base.height}</span>
      </div>
      {perspectiveSource ? <PhotoPerspective source={perspectiveSource} width={base.width} height={base.height} busy={busy}
        finishPreview={finishPerspectivePreview} onApply={(plan) => void applyPerspective(plan)} onCancel={() => setPerspective(false)} /> : <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <div className="card grid place-items-center overflow-hidden bg-[repeating-conic-gradient(#0000000d_0_25%,transparent_0_50%)] bg-[length:20px_20px] p-2">
          <div className="relative grid max-w-full">
            <canvas ref={view} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} className={`block max-h-[min(70vh,calc(100dvh-300px))] min-h-[160px] max-w-full touch-none ${mode === "adjust" ? "" : mode === "text" ? "cursor-text" : "cursor-crosshair"}`} aria-label={t("Photo preview")} style={mode === "text" && (hovT !== null || draggingText) ? { cursor: "pointer" } : undefined} />
            {mode === "text" && base && [hovT, sel].map((i, k) => (i === null || (k === 0 && i === sel) || !texts[i]) ? null : (() => { const b = boxOfText(texts[i]); return <span key={k} aria-hidden className={`pointer-events-none absolute rounded-sm ${k ? "outline outline-2 outline-[var(--accent)]" : "outline-dashed outline-1 outline-[var(--accent)]"}`} style={{ left: `${(b.x / base.width) * 100}%`, top: `${(b.y / base.height) * 100}%`, width: `${(b.w / base.width) * 100}%`, height: `${(b.h / base.height) * 100}%` }} />; })())}
            <canvas ref={mark} aria-hidden className="pointer-events-none absolute inset-0 size-full" />
          </div>
        </div>
        <div className="card grid content-start gap-3 p-4">
          {mode === "adjust" && (
            <>
              <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Filter")}<select className="field" value={adj.filter} onChange={(e) => setAdj({ ...adj, filter: e.target.value })}><option value="none">{t("None")}</option>{Object.keys(FILTERS).map((f) => <option key={f} value={f}>{FILTER_NAMES[f] ? t(FILTER_NAMES[f]) : f[0].toUpperCase() + f.slice(1).replace("-", " ")}</option>)}</select></label>
              {adj.filter !== "none" && <Slider label={t("Filter strength")} value={adj.amt} min={0} max={100} set={(v) => setAdj({ ...adj, amt: v })} />}
              {SLIDERS.map(([k, label, min, max, typedMax]) => <Slider key={k} label={t(label)} value={adj[k] as number} min={min} max={max} typedMax={typedMax} set={(v) => setAdj({ ...adj, [k]: v })} />)}
              <button type="button" className="btn" onClick={() => setAdj(ZERO)}>{t("Reset adjustments")}</button>
            </>
          )}
          {mode === "crop" && (
            <>
              <div className="text-[13px] font-medium text-muted">{t("Aspect ratio")}</div>
              <div className="flex flex-wrap gap-2">{RATIOS.map(([l, r]) => <button key={l} type="button" className={`pill h-8 px-3 ${ratio === r ? "bg-brand text-brand-ink" : ""}`} onClick={() => pickRatio(r)}>{r ? l : t(l)}</button>)}</div>
              <label className="flex items-center gap-2 text-[13px] font-medium text-muted">{t("Your own (width:height)")}
                <input className="field h-8 w-28" placeholder="5:7" value={ownRatio} onChange={(e) => { setOwnRatio(e.target.value); const [a, b] = e.target.value.split(/\s*[:x×/]\s*/i).map(Number); if (a > 0 && b > 0 && Number.isFinite(a / b)) pickRatio(a / b); }} />
              </label>
              <p className="text-[14px] text-muted">{t("Drag on the photo to choose the area.")}{box && box.w > 1 ? ` ${Math.round(box.w)} × ${Math.round(box.h)} px.` : ""}</p>
              <button type="button" className="btn btn-primary" disabled={!box || box.w < 2} onClick={applyCrop}><Crop size={16} />{t("Apply crop")}</button>
              <hr className="border-line" />
              <Slider label={t("Straighten (degrees)")} value={tilt} min={-45} max={45} set={setTilt} />
              <p className="text-[14px] text-muted">{t("Turns the photo and enlarges it just enough that no blank corners show.")}</p>
              <button type="button" className="btn" disabled={!tilt} onClick={applyTilt}>{t("Apply straighten")}</button>
              <button type="button" className="btn min-h-11" onClick={() => setPerspective(true)}>{t("Perspective correction")}</button>
            </>
          )}
          {mode === "text" && (
            <>
              <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Text")}<textarea ref={txtRef} aria-label={t("Text")} className="field min-h-20" value={cur.text} onChange={(e) => setCur({ text: e.target.value })} /></label>
              <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Font")}<select className="field" value={cur.font} onChange={(e) => setCur({ font: e.target.value })}>{FONTS.map(([v, l]) => <option key={l} value={v}>{t(l)}</option>)}</select></label>
              <Slider label={t("Size")} value={cur.size} min={8} max={300} typedMax={2000} set={(v) => setCur({ size: v })} />
              <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Colour")}<input type="color" value={cur.color} onChange={(e) => setCur({ color: e.target.value })} className="h-10 w-full cursor-pointer rounded-[12px] border border-line" /></label>
              <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="accent-[var(--accent)]" checked={cur.bold} onChange={(e) => setCur({ bold: e.target.checked })} />{t("Bold")}</label>
              <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="accent-[var(--accent)]" checked={cur.outline} onChange={(e) => setCur({ outline: e.target.checked })} />{t("Outline, so it reads on any photo")}</label>
              <p className="text-[14px] text-muted">{sel !== null ? t("Drag it to move it. Click it again to type in it. Delete removes it; click an empty place to let go.") : t("Click the photo where the text should go. Click a text to change it. Undo removes the last one.")}</p>
              {sel !== null && <button type="button" className="btn" onClick={() => { snapshot(); setTexts((all) => all.filter((_, i) => i !== sel)); pick(null); }}>{t("Delete this text")}</button>}
              <button type="button" className="btn" disabled={!texts.length} onClick={() => { snapshot(); setTexts([]); }}>{t("Remove all text")}</button>
            </>
          )}
          {mode === "erase" && (
            <>
              <Slider label={t("Brush size")} value={eraser} min={4} max={200} set={setEraser} />
              <p className="text-[14px] text-muted">{t("Paint over what to remove, then press Remove. It is filled in from what is around it.")}</p>
              <button type="button" className="btn btn-primary min-h-11" disabled={!marked || !!filling} onClick={() => void remove()}><Eraser size={16} />{filling || t("Remove")}</button>
              <button type="button" className="btn min-h-11" disabled={!marked || !!filling} onClick={clearMarks}>{t("Clear marks")}</button>
            </>
          )}
          {mode === "draw" && (
            <>
              <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Colour")}<input type="color" value={pen.color} onChange={(e) => setPen({ ...pen, color: e.target.value })} className="h-10 w-full cursor-pointer rounded-[12px] border border-line" /></label>
              <Slider label={t("Brush size")} value={pen.size} min={1} max={120} typedMax={500} set={(v) => setPen({ ...pen, size: v })} />
              <p className="text-[14px] text-muted">{t("Draw on the photo. Undo removes the last stroke.")}</p>
              <button type="button" className="btn" disabled={!strokes.length} onClick={() => { snapshot(); setStrokes([]); }}>{t("Clear drawing")}</button>
            </>
          )}
        </div>
      </div>}
      {!perspectiveSource && <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Save as")}<select className="field w-36" value={fmt} onChange={(e) => setFmt(e.target.value as Fmt)}><option value="same">{t("Same as original")}</option><option value="jpeg">JPG</option><option value="png">PNG</option><option value="webp">WebP</option><option value="avif">AVIF</option></select></label>
        {fmt !== "png" && <div className="w-48"><Slider label={t("Quality")} value={q} min={10} max={100} set={setQ} /></div>}
        <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Size")}<select className="field w-40" value={maxSide} onChange={(e) => setMaxSide(+e.target.value)}><option value={0}>{t("Full size")}</option>{[4096, 2048, 1920, 1280, 1080, 800].map((n) => <option key={n} value={n}>{t("Longest side {n} px", { n })}</option>)}</select></label>
        <button type="button" className="btn btn-primary" onClick={save} disabled={busy}><Download size={16} />{busy ? t("Saving…") : t("Save photo")}</button>
        <label className="btn cursor-pointer">{t("Open another")}<input type="file" accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} /></label>
      </div>}
      <section aria-live="polite" aria-busy={busy} className="min-w-0">
        {err && <Result out={{ error: err }} tool={tool} />}
        {out && <Result out={out} tool={tool} />}
      </section>
    </div>
  );
}

// A slider with the value typed beside it, from min to typedMax (max when not given).
function Slider({ label, value, min, max, typedMax = max, set }: { label: string; value: number; min: number; max: number; typedMax?: number; set: (v: number) => void }) {
  const t = useKitT();
  const [draft, setDraft] = useState<string | null>(null);
  const ok = (n: number) => Number.isFinite(n) && n >= min && n <= typedMax;
  return (
    <div className="grid gap-1 text-[13px] font-medium text-muted">
      <span className="flex items-center justify-between gap-2">
        <span>{label}</span>
        <span className="flex items-center gap-1">
          <input type="number" aria-label={t("{x} value", { x: label })} className="field h-7 w-[4.5rem] px-2 py-0 text-end tabular" min={min} max={typedMax} value={draft ?? String(value)}
            onChange={(e) => { const v = e.target.value; setDraft(v); if (v.trim() !== "" && ok(+v)) set(Math.round(+v)); }}
            onBlur={() => { if (draft !== null) { const n = Math.round(+draft); set(draft.trim() !== "" && Number.isFinite(n) ? Math.min(typedMax, Math.max(min, n)) : value); setDraft(null); } }} />
          <button type="button" className="icon-btn h-7 w-7" onClick={() => set(min < 0 ? 0 : min)} aria-label={t("Reset {x}", { x: label })} title={t("Reset")}><RotateCcw size={13} /></button>
        </span>
      </span>
      <input type="range" aria-label={label} min={min} max={max} value={Math.min(max, value)} onChange={(e) => set(+e.target.value)} />
    </div>
  );
}
