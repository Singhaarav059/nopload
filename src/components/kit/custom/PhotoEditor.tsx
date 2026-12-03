"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Crop, Download, FileUp, FlipHorizontal2, FlipVertical2, Pencil, RotateCcw, RotateCw, Undo2 } from "lucide-react";
import type { KitTool, Out } from "@/lib/kit/types";
import { Result } from "../KitWorkspace";
import { clearHandoff, peekHandoff } from "../handoff";
import { canvas, convolve, ctx, decode, draw, encode, extOf, pixels, put, rename, type Cv, type Fmt } from "@/lib/kit/lib/img";
import { adjust, boxBlur, FILTERS } from "@/lib/kit/images";

type Adj = { exp: number; b: number; c: number; s: number; vib: number; temp: number; tint: number; h: number; blur: number; sharp: number; vig: number; filter: string; amt: number };
const ZERO: Adj = { exp: 0, b: 0, c: 0, s: 0, vib: 0, temp: 0, tint: 0, h: 0, blur: 0, sharp: 0, vig: 0, filter: "none", amt: 100 };
// [key, label, slider min, slider max, typed max (past the slider's end)]
const SLIDERS: [keyof Adj, string, number, number, number?][] = [["exp", "Exposure", -100, 100], ["b", "Brightness", -100, 100], ["c", "Contrast", -100, 100], ["s", "Saturation", -100, 100], ["vib", "Vibrance", -100, 100], ["temp", "Warmth", -100, 100], ["tint", "Tint", -100, 100], ["h", "Hue", -180, 180], ["blur", "Blur", 0, 40, 200], ["sharp", "Sharpen", 0, 100], ["vig", "Vignette", 0, 100]];
type Stroke = { color: string; size: number; pts: [number, number][] };
const RATIOS: [string, number][] = [["Free", 0], ["1:1", 1], ["4:5", 4 / 5], ["2:3", 2 / 3], ["3:2", 3 / 2], ["3:4", 3 / 4], ["4:3", 4 / 3], ["16:9", 16 / 9], ["9:16", 9 / 16], ["21:9", 21 / 9]];
type Box = { x: number; y: number; w: number; h: number };

// Apply everything to a copy of `src`; `scale` maps full-size coordinates onto `src`.
function render(src: Cv, a: Adj, strokes: Stroke[], scale: number): Cv {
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
  return out;
}

export default function PhotoEditor({ tool }: { tool: KitTool }) {
  const [file, setFile] = useState<File | null>(null);
  const [base, setBase] = useState<Cv | null>(null);
  const [hist, setHist] = useState<{ base: Cv; strokes: Stroke[]; adj: Adj }[]>([]);
  const [adj, setAdj] = useState<Adj>(ZERO);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [mode, setMode] = useState<"adjust" | "crop" | "draw">("adjust");
  const [ratio, setRatio] = useState(0);
  const [ownRatio, setOwnRatio] = useState("");
  const [box, setBox] = useState<Box | null>(null);
  const [pen, setPen] = useState({ color: "#ef4444", size: 12 });
  const [fmt, setFmt] = useState<Fmt>("same"), [q, setQ] = useState(90);
  const [out, setOut] = useState<Out | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const view = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const live = useRef<Stroke | null>(null);

  const scale = base ? Math.min(1, 1400 / Math.max(base.width, base.height)) : 1;
  // A scaled copy for fast previews; adjustments re-run on this, not the full image.
  const small = useMemo(() => (base ? draw(base, Math.round(base.width * scale), Math.round(base.height * scale)) : null), [base, scale]);

  async function open(f?: File | null) {
    if (!f) return;
    setErr(""); setOut(null);
    try { const bmp = await decode(f); setBase(draw(bmp)); bmp.close?.(); setFile(f); setHist([]); setAdj(ZERO); setStrokes([]); setBox(null); setMode("adjust"); }
    catch (e) { setErr((e as Error).message || "Couldn't open that image."); }
  }
  // A file dropped on "Drop anything" opens straight away.
  useEffect(() => { const f = peekHandoff()?.files.find((x) => /^image\//.test(x.type) || /\.(heic|heif|tiff?|avif)$/i.test(x.name)); clearHandoff(); if (f) decode(f).then((bmp) => { setBase(draw(bmp)); bmp.close?.(); setFile(f); }, () => {}); }, []);
  const snapshot = () => base && setHist((h) => [...h.slice(-19), { base, strokes, adj }]);
  const undo = () => { const last = hist[hist.length - 1]; if (!last) return; setBase(last.base); setStrokes(last.strokes); setAdj(last.adj); setHist(hist.slice(0, -1)); setBox(null); };

  // Paint the preview.
  useEffect(() => {
    if (!small || !view.current) return;
    const h = setTimeout(() => {
      const c = render(small, adj, strokes, scale), v = view.current!;
      v.width = c.width; v.height = c.height;
      const g = v.getContext("2d")!; g.drawImage(c, 0, 0);
      if (mode === "crop" && box) {
        g.fillStyle = "rgb(0 0 0 / .5)"; g.beginPath(); g.rect(0, 0, v.width, v.height); g.rect(box.x * scale, box.y * scale, box.w * scale, box.h * scale); g.fill("evenodd");
        g.strokeStyle = "#fff"; g.lineWidth = 2; g.setLineDash([6, 4]); g.strokeRect(box.x * scale, box.y * scale, box.w * scale, box.h * scale);
      }
    }, 16);
    return () => clearTimeout(h);
  }, [small, adj, strokes, mode, box, scale]);

  const at = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => { const r = e.currentTarget.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * base!.width, ((e.clientY - r.top) / r.height) * base!.height]; };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!base || mode === "adjust") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = at(e);
    if (mode === "crop") { drag.current = { x, y }; setBox({ x, y, w: 0, h: 0 }); }
    else { live.current = { ...pen, pts: [[x, y]] }; snapshot(); setStrokes((s) => [...s, live.current!]); }
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!base) return;
    const [x, y] = at(e);
    if (mode === "crop" && drag.current) {
      const o = drag.current; let w = x - o.x, h = y - o.y;
      if (ratio) { const sw = Math.sign(w) || 1, sh = Math.sign(h) || 1; if (Math.abs(w) / ratio > Math.abs(h)) h = (Math.abs(w) / ratio) * sh; else w = Math.abs(h) * ratio * sw; }
      const bx = Math.max(0, Math.min(o.x, o.x + w)), by = Math.max(0, Math.min(o.y, o.y + h));
      setBox({ x: bx, y: by, w: Math.min(base.width - bx, Math.abs(w)), h: Math.min(base.height - by, Math.abs(h)) });
    } else if (mode === "draw" && live.current) {
      live.current.pts.push([x, y]); setStrokes((s) => [...s.slice(0, -1), { ...live.current! }]);
    }
  };
  const up = () => { drag.current = null; live.current = null; };

  const geo = (f: (src: Cv) => Cv) => { if (!base) return; snapshot(); setBase(f(base)); setStrokes([]); setBox(null); };
  const rot = (deg: 90 | -90) => geo((s) => { const c = canvas(s.height, s.width), g = ctx(c); g.translate(c.width / 2, c.height / 2); g.rotate((deg * Math.PI) / 180); g.drawImage(s, -s.width / 2, -s.height / 2); return c; });
  const flip = (hz: boolean) => geo((s) => { const c = canvas(s.width, s.height), g = ctx(c); g.translate(hz ? c.width : 0, hz ? 0 : c.height); g.scale(hz ? -1 : 1, hz ? 1 : -1); g.drawImage(s, 0, 0); return c; });
  // Drawing is baked in before geometry changes, so strokes stay where they were drawn.
  const bake = (s: Cv) => (strokes.length ? render(s, ZERO, strokes, 1) : s);
  // A ratio starts the crop box at the largest centred area of that shape.
  const pickRatio = (r: number) => { setRatio(r); if (r && base) { const w = Math.min(base.width, base.height * r), h = w / r; setBox({ x: (base.width - w) / 2, y: (base.height - h) / 2, w, h }); } };
  const applyCrop = () => { if (!box || box.w < 2 || box.h < 2) return; geo((s) => { const b = bake(s), c = canvas(box.w, box.h); ctx(c).drawImage(b, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h); return c; }); setMode("adjust"); };

  async function save() {
    if (!base || !file) return;
    setBusy(true); setErr("");
    try {
      await new Promise((r) => setTimeout(r, 20));
      const c = render(base, adj, strokes, 1), f = fmt === "same" ? (/png|gif|svg|bmp/i.test(file.type) ? "png" : /webp/.test(file.type) ? "webp" : "jpeg") : fmt;
      const blob = await encode(c, f, q / 100);
      setOut({ image: blob, name: rename(file.name, extOf(f), "-edited"), note: `${c.width} × ${c.height} px` });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  if (!base) return (
    <div className="grid gap-4">
      <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void open(e.dataTransfer.files[0]); }} className="dropzone grid cursor-pointer place-items-center gap-3 rounded-[24px] border-2 border-dashed border-line bg-surface p-10 text-center">
        <FileUp size={28} className="text-muted" />
        <span className="btn btn-primary">Choose a photo</span>
        <span className="text-[14px] text-muted">JPG, PNG, WebP, HEIC, AVIF, TIFF… or drop one here. It never leaves your device.</span>
        <input type="file" accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {err && <Result out={{ error: err }} tool={tool} />}
    </div>
  );

  const tab = (m: typeof mode, icon: React.ReactNode, label: string) => <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setBox(null); }} className={`pill h-9 gap-2 px-3 ${mode === m ? "bg-brand text-white" : ""}`}>{icon}{label}</button>;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-2" role="tablist">{tab("adjust", null, "Adjust")}{tab("crop", <Crop size={15} />, "Crop")}{tab("draw", <Pencil size={15} />, "Draw")}</div>
        <span className="mx-1 h-6 w-px bg-line" />
        <button type="button" className="icon-btn h-9 w-9" aria-label="Rotate left" onClick={() => rot(-90)}><RotateCcw size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9" aria-label="Rotate right" onClick={() => rot(90)}><RotateCw size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9" aria-label="Flip horizontally" onClick={() => flip(true)}><FlipHorizontal2 size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9" aria-label="Flip vertically" onClick={() => flip(false)}><FlipVertical2 size={16} /></button>
        <button type="button" className="icon-btn h-9 w-9" aria-label="Undo" disabled={!hist.length} onClick={undo}><Undo2 size={16} /></button>
        <span className="ms-auto text-[13px] text-muted tabular">{base.width} × {base.height}</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <div className="card grid place-items-center overflow-hidden bg-[repeating-conic-gradient(#0000000d_0_25%,transparent_0_50%)] bg-[length:20px_20px] p-2">
          <canvas ref={view} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} className={`max-h-[70vh] max-w-full touch-none ${mode === "adjust" ? "" : "cursor-crosshair"}`} aria-label="Photo preview" />
        </div>
        <div className="card grid content-start gap-3 p-4">
          {mode === "adjust" && (
            <>
              <label className="grid gap-1 text-[13px] font-medium text-muted">Filter<select className="field" value={adj.filter} onChange={(e) => setAdj({ ...adj, filter: e.target.value })}><option value="none">None</option>{Object.keys(FILTERS).map((f) => <option key={f} value={f}>{f[0].toUpperCase() + f.slice(1).replace("-", " ")}</option>)}</select></label>
              {adj.filter !== "none" && <Slider label="Filter strength" value={adj.amt} min={0} max={100} set={(v) => setAdj({ ...adj, amt: v })} />}
              {SLIDERS.map(([k, label, min, max, typedMax]) => <Slider key={k} label={label} value={adj[k] as number} min={min} max={max} typedMax={typedMax} set={(v) => setAdj({ ...adj, [k]: v })} />)}
              <button type="button" className="btn" onClick={() => setAdj(ZERO)}>Reset adjustments</button>
            </>
          )}
          {mode === "crop" && (
            <>
              <div className="text-[13px] font-medium text-muted">Aspect ratio</div>
              <div className="flex flex-wrap gap-2">{RATIOS.map(([l, r]) => <button key={l} type="button" className={`pill h-8 px-3 ${ratio === r ? "bg-brand text-white" : ""}`} onClick={() => pickRatio(r)}>{l}</button>)}</div>
              <label className="flex items-center gap-2 text-[13px] font-medium text-muted">Your own (width:height)
                <input className="field h-8 w-28" placeholder="5:7" value={ownRatio} onChange={(e) => { setOwnRatio(e.target.value); const [a, b] = e.target.value.split(/\s*[:x×/]\s*/i).map(Number); if (a > 0 && b > 0 && Number.isFinite(a / b)) pickRatio(a / b); }} />
              </label>
              <p className="text-[14px] text-muted">Drag on the photo to choose the area.{box && box.w > 1 ? ` ${Math.round(box.w)} × ${Math.round(box.h)} px.` : ""}</p>
              <button type="button" className="btn btn-primary" disabled={!box || box.w < 2} onClick={applyCrop}><Crop size={16} />Apply crop</button>
            </>
          )}
          {mode === "draw" && (
            <>
              <label className="grid gap-1 text-[13px] font-medium text-muted">Colour<input type="color" value={pen.color} onChange={(e) => setPen({ ...pen, color: e.target.value })} className="h-10 w-full cursor-pointer rounded-[12px] border border-line" /></label>
              <Slider label="Brush size" value={pen.size} min={1} max={120} typedMax={500} set={(v) => setPen({ ...pen, size: v })} />
              <p className="text-[14px] text-muted">Draw on the photo. Undo removes the last stroke.</p>
              <button type="button" className="btn" disabled={!strokes.length} onClick={() => { snapshot(); setStrokes([]); }}>Clear drawing</button>
            </>
          )}
        </div>
      </div>
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="grid gap-1 text-[13px] font-medium text-muted">Save as<select className="field w-36" value={fmt} onChange={(e) => setFmt(e.target.value as Fmt)}><option value="same">Same as original</option><option value="jpeg">JPG</option><option value="png">PNG</option><option value="webp">WebP</option><option value="avif">AVIF</option></select></label>
        {fmt !== "png" && <div className="w-48"><Slider label="Quality" value={q} min={10} max={100} set={setQ} /></div>}
        <button type="button" className="btn btn-primary" onClick={save} disabled={busy}><Download size={16} />{busy ? "Saving…" : "Save photo"}</button>
        <label className="btn cursor-pointer">Open another<input type="file" accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} /></label>
      </div>
      <section aria-live="polite" aria-busy={busy} className="min-w-0">
        {err && <Result out={{ error: err }} tool={tool} />}
        {out && <Result out={out} tool={tool} />}
      </section>
    </div>
  );
}

// A slider with the value typed beside it, from min to typedMax (max when not given).
function Slider({ label, value, min, max, typedMax = max, set }: { label: string; value: number; min: number; max: number; typedMax?: number; set: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const ok = (n: number) => Number.isFinite(n) && n >= min && n <= typedMax;
  return (
    <div className="grid gap-1 text-[13px] font-medium text-muted">
      <span className="flex items-center justify-between gap-2">
        <span>{label}</span>
        <span className="flex items-center gap-1">
          <input type="number" aria-label={`${label} value`} className="field h-7 w-[4.5rem] px-2 py-0 text-end tabular" min={min} max={typedMax} value={draft ?? String(value)}
            onChange={(e) => { const t = e.target.value; setDraft(t); if (t.trim() !== "" && ok(+t)) set(Math.round(+t)); }}
            onBlur={() => { if (draft !== null) { const n = Math.round(+draft); set(draft.trim() !== "" && Number.isFinite(n) ? Math.min(typedMax, Math.max(min, n)) : value); setDraft(null); } }} />
          <button type="button" className="icon-btn h-7 w-7" onClick={() => set(min < 0 ? 0 : min)} aria-label={`Reset ${label}`} title="Reset"><RotateCcw size={13} /></button>
        </span>
      </span>
      <input type="range" aria-label={label} min={min} max={max} value={Math.min(max, value)} onChange={(e) => set(+e.target.value)} />
    </div>
  );
}
