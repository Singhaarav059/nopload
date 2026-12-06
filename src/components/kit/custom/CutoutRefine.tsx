"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Eraser, FileUp, ImagePlus, Undo2, Wand2 } from "lucide-react";
import type { KitTool, Out } from "@/lib/kit/types";
import { bytes } from "@/lib/kit/types";
import { Result } from "../KitWorkspace";
import { clearHandoff, peekHandoff } from "../handoff";
import { canvas, ctx, decode, draw, encode, pixels, put, rename, resample, type Cv } from "@/lib/kit/lib/img";
import { aiMatte, matteSize, type AiProgress } from "@/lib/kit/lib/ai";
import { edgeMask, mixAlpha, stampBrush, type Brush, type Rect } from "@/lib/kit/lib/ai-engine";
import { useKitT } from "../words";

type Opts = { model: "any" | "people"; detail: number; bg: "clear" | "color" | "blur" | "mask"; color: string; blur: number; edge: "natural" | "crisp" | "soft"; grow: number; crop: boolean; pad: number };
const DEFAULTS: Opts = { model: "any", detail: 1024, bg: "clear", color: "#ffffff", blur: 16, edge: "natural", grow: 0, crop: false, pad: 4 };
const PREVIEW = 1400;

// The subject's mask as a canvas at the model's size (alpha = subject), from the on-device model.
async function matteCanvas(bmp: ImageBitmap, o: Opts, progress: (p: AiProgress) => void, signal?: AbortSignal): Promise<Cv> {
  const model = o.model === "people" ? "modnet" : "birefnet";
  const [mw, mh] = matteSize(model, bmp.width, bmp.height, o.detail);
  const m = await aiMatte(model, pixels(resample(bmp, mw, mh)).data, mw, mh, progress, signal);
  const mc = canvas(mw, mh), md = new ImageData(mw, mh);
  for (let j = 0; j < m.length; j++) { md.data[j * 4] = md.data[j * 4 + 1] = md.data[j * 4 + 2] = 255; md.data[j * 4 + 3] = m[j]; }
  return put(mc, md);
}
// That mask at w × h, one byte a pixel.
function maskAt(mc: Cv, w: number, h: number): Uint8Array {
  const d = pixels(draw(mc, w, h)).data, a = new Uint8Array(w * h);
  for (let j = 0; j < a.length; j++) a[j] = d[j * 4 + 3];
  return a;
}
// What lies behind the subject: a colour, the photo blurred, or (for a preview) a chequerboard.
function behind(src: Cv, o: Opts, k: number, checker: boolean): Cv | null {
  const w = src.width, h = src.height, c = canvas(w, h), g = ctx(c);
  if (o.bg === "color") { g.fillStyle = o.color; g.fillRect(0, 0, w, h); return c; }
  if (o.bg === "blur") { g.drawImage(src, 0, 0); g.filter = `blur(${o.blur * k}px)`; g.drawImage(src, 0, 0); g.filter = "none"; return c; }
  if (!checker || o.bg === "mask") return null;
  const d = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = ((x >> 4) + (y >> 4)) & 1 ? 224 : 244, i = (y * w + x) * 4; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
  g.putImageData(d, 0, 0);
  return c;
}
// The finished picture: `src` with `a` as its alpha over the chosen backdrop, cropped to the subject if asked.
function compose(src: Cv, a: Uint8Array, o: Opts): Cv {
  const W = src.width, H = src.height, base = draw(src), d = pixels(base), p = d.data;
  if (o.bg === "mask") for (let j = 0; j < a.length; j++) { p[j * 4] = p[j * 4 + 1] = p[j * 4 + 2] = a[j]; p[j * 4 + 3] = 255; }
  else for (let j = 0; j < a.length; j++) p[j * 4 + 3] = (p[j * 4 + 3] * a[j]) / 255;
  let cv: Cv = put(base, d);
  const under = behind(src, o, 1, false);
  if (under) { ctx(under).drawImage(cv, 0, 0); cv = under; }
  if (o.crop) {
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a[y * W + x] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 >= 0) {
      const m = Math.round((Math.max(x1 - x0, y1 - y0) * o.pad) / 100);
      x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m);
      const out = canvas(x1 - x0 + 1, y1 - y0 + 1);
      ctx(out).drawImage(cv, -x0, -y0);
      cv = out;
    }
  }
  return cv;
}

export default function CutoutRefine({ tool }: { tool: KitTool }) {
  const t = useKitT();
  const [o, setO] = useState<Opts>(DEFAULTS);
  const [file, setFile] = useState<File | null>(null);
  const [bmp, setBmp] = useState<ImageBitmap | null>(null);
  const [cut, setCut] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [out, setOut] = useState<Out | null>(null);
  const [many, setMany] = useState<File[]>([]);
  const [brush, setBrush] = useState<"keep" | "erase">("keep");
  const [size, setSize] = useState(36);
  const [nStrokes, setNStrokes] = useState(0);
  const url = useMemo(() => (file ? URL.createObjectURL(file) : ""), [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const view = useRef<HTMLCanvasElement>(null), ring = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  const mc = useRef<Cv | null>(null), strokes = useRef<Brush[]>([]), live = useRef<Brush | null>(null);
  // The preview's layers, rebuilt when a setting changes and touched up as the brush moves.
  const pv = useRef<{ w: number; h: number; k: number; src: ImageData; back: Uint8ClampedArray | null; base: Uint8Array; keep: Uint8Array; erase: Uint8Array; a: Uint8Array; img: ImageData } | null>(null);

  async function open(files?: FileList | File[] | null) {
    const list = [...(files ?? [])].filter((f) => /^image\//.test(f.type) || /\.(heic|heif|tiff?|avif)$/i.test(f.name));
    if (!list.length) return;
    setErr(""); setOut(null); setCut(false); setMany(list.length > 1 ? list : []); strokes.current = []; setNStrokes(0); mc.current = null;
    try { const b = await decode(list[0]); setBmp(b); setFile(list[0]); } catch (e) { setErr((e as Error).message || t("Couldn't open that image.")); }
  }
  useEffect(() => {
    const f = peekHandoff()?.files.find((x) => /^image\//.test(x.type) || /\.(heic|heif|tiff?|avif)$/i.test(x.name));
    clearHandoff();
    if (f) decode(f).then((b) => { setBmp(b); setFile(f); }, () => {});
  }, []);

  // The model's download shown as a bar: megabytes so far and a time left worked out from the speed.
  const [bar, setBar] = useState<{ pct: number; done: number; total: number; eta: number | null } | null>(null);
  const t0 = useRef(0);
  const progress = (p: AiProgress) => {
    if (p.phase !== "download") { setBar(null); }
    else {
      if (!t0.current || p.done === 0) t0.current = performance.now();
      const secs = (performance.now() - t0.current) / 1000;
      setBar({ pct: Math.round((100 * p.done) / Math.max(1, p.total)), done: p.done, total: p.total, eta: p.done > 0 && secs > 2 ? (secs * (p.total - p.done)) / p.done : null });
    }
    setBusy(p.phase === "download" ? t("Downloading the model once: {pct}%", { pct: Math.round((100 * p.done) / Math.max(1, p.total)) }) : t("Finding the subject…"));
  };
  async function run() {
    if (!bmp) return;
    setErr(""); setOut(null); setBusy(t("Finding the subject…"));
    abort.current = new AbortController();
    try {
      mc.current = await matteCanvas(bmp, o, progress, abort.current.signal);
      strokes.current = []; setNStrokes(0); setCut(true);
    } catch (e) { if (!abort.current?.signal.aborted) setErr((e as Error).message || t("The AI model failed.")); } finally { setBusy(""); }
  }

  // The settings that decide the mask under the brush.
  const key = `${o.edge}|${o.grow}|${o.bg}|${o.color}|${o.blur}`;
  const rebuild = () => {
    const v = view.current;
    if (!v || !bmp || !mc.current) return;
    const k = Math.min(1, PREVIEW / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    const src = draw(bmp, w, h), base = edgeMask(maskAt(mc.current, w, h), w, h, o.edge, Math.round(o.grow * k));
    const keep = new Uint8Array(w * h), erase = new Uint8Array(w * h);
    for (const s of strokes.current) stampBrush(keep, erase, w, h, s, k);
    const back = behind(src, o, k, true), a = mixAlpha(base, keep, erase);
    pv.current = { w, h, k, src: pixels(src), back: back ? pixels(back).data : null, base, keep, erase, a, img: new ImageData(w, h) };
    v.width = w; v.height = h;
    shade({ x: 0, y: 0, w, h });
  };
  // Draws `area` of the preview: the photo through the mask over its backdrop.
  const shade = (area: Rect) => {
    const p = pv.current, v = view.current;
    if (!p || !v) return;
    const d = p.img.data, s = p.src.data;
    for (let y = area.y; y < area.y + area.h; y++) for (let x = area.x; x < area.x + area.w; x++) {
      const j = y * p.w + x, i = j * 4, a = p.a[j];
      if (o.bg === "mask") { d[i] = d[i + 1] = d[i + 2] = a; d[i + 3] = 255; continue; }
      for (let c = 0; c < 3; c++) d[i + c] = (s[i + c] * a + (p.back ? p.back[i + c] : 244) * (255 - a)) / 255;
      d[i + 3] = 255;
    }
    v.getContext("2d")!.putImageData(p.img, 0, 0, area.x, area.y, area.w, area.h);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(rebuild, [cut, bmp, key]);

  const at = (e: React.PointerEvent<HTMLCanvasElement>): [number, number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * bmp!.width, ((e.clientY - r.top) / r.height) * bmp!.height, r.width];
  };
  const touch = (b: Brush, from: number) => {
    const p = pv.current;
    if (!p) return;
    const area = stampBrush(p.keep, p.erase, p.w, p.h, b, p.k, from);
    if (!area) return;
    mixAlpha(p.base, p.keep, p.erase, p.a, area, p.w);
    shade(area);
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!cut || !bmp) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y, cw] = at(e);
    live.current = { mode: brush, r: (size / 2) * (bmp.width / cw), pts: [[x, y]] };
    strokes.current.push(live.current); setOut(null);
    touch(live.current, 0);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rg = ring.current;
    if (rg) { const r = e.currentTarget.getBoundingClientRect(); rg.style.transform = `translate(${e.clientX - r.left - size / 2}px, ${e.clientY - r.top - size / 2}px)`; rg.style.opacity = "1"; }
    if (!live.current || !bmp) return;
    const [x, y] = at(e);
    live.current.pts.push([x, y]);
    touch(live.current, live.current.pts.length - 1);
  };
  const up = () => { if (live.current) { live.current = null; setNStrokes(strokes.current.length); } };
  const undo = () => { strokes.current.pop(); setNStrokes(strokes.current.length); setOut(null); rebuild(); };

  // The full-size picture with every setting and stroke applied.
  function finish(src: ImageBitmap, matte: Cv, list: Brush[]) {
    const W = src.width, H = src.height, a = edgeMask(maskAt(matte, W, H), W, H, o.edge, o.grow);
    if (list.length) { const keep = new Uint8Array(W * H), erase = new Uint8Array(W * H); for (const s of list) stampBrush(keep, erase, W, H, s); mixAlpha(a, keep, erase, a); }
    return compose(draw(src), a, o);
  }
  async function save() {
    if (!bmp || !file || !mc.current) return;
    setBusy(t("Saving…")); setErr("");
    try {
      await new Promise((r) => setTimeout(r, 20));
      const blob = await encode(finish(bmp, mc.current, strokes.current), "png");
      setOut({ image: blob, name: rename(file.name, "png", "-cutout"), note: `${bytes(blob.size)}` });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  // Several pictures: each is cut out with these settings, no brushing.
  async function all() {
    setBusy(t("Working…")); setErr(""); setOut(null);
    abort.current = new AbortController();
    const files: { name: string; blob: Blob }[] = [], bad: string[] = [];
    try {
      for (const [i, f] of many.entries()) {
        setBusy(t("Picture {i} of {n}…", { i: i + 1, n: many.length }));
        try {
          const b = await decode(f), m = await matteCanvas(b, o, progress, abort.current.signal);
          files.push({ name: rename(f.name, "png", "-cutout"), blob: await encode(finish(b, m, []), "png") });
        } catch (e) { if (abort.current.signal.aborted) throw e; bad.push(f.name); }
      }
      if (!files.length) throw new Error(t("None of those could be cut out."));
      setOut({ files, zip: "cutouts.zip", note: bad.length ? t("{n} done · couldn't do {names}", { n: files.length, names: bad.join(", ") }) : t("{n|one:# picture|other:# pictures}", { n: files.length }) });
    } catch (e) { if (!abort.current?.signal.aborted) setErr((e as Error).message); } finally { setBusy(""); }
  }

  const set = <K extends keyof Opts>(k: K, v: Opts[K]) => { setO((x) => ({ ...x, [k]: v })); setOut(null); };
  const chip = (on: boolean) => `pill h-11 gap-2 px-3 sm:h-9 ${on ? "bg-brand text-brand-ink" : ""}`;

  if (!bmp) return (
    <div className="grid gap-4">
      <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void open(e.dataTransfer.files); }} className="dropzone grid cursor-pointer place-items-center gap-3 rounded-[24px] border-2 border-dashed border-line bg-surface p-10 text-center">
        <FileUp size={28} className="text-muted" />
        <span className="btn btn-primary">{t("Choose a photo")}</span>
        <span className="text-[14px] text-muted">{t("JPG, PNG, WebP, HEIC… or drop one or more here. The subject is found on this device; nothing is uploaded.")}</span>
        <input type="file" multiple accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { void open(e.target.files); e.target.value = ""; }} />
      </label>
      {err && <Result out={{ error: err }} tool={tool} />}
    </div>
  );

  const panel = "grid content-start gap-3 p-4 lg:max-h-[calc(100dvh-300px)] lg:overflow-y-auto";
  const lab = "grid gap-1 text-[13px] font-medium text-muted";
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="btn min-h-11 cursor-pointer sm:min-h-0"><ImagePlus size={16} />{t("Open another")}<input type="file" multiple accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { void open(e.target.files); e.target.value = ""; }} /></label>
        <select aria-label={t("Subject")} className="field h-11 w-auto sm:h-9" value={o.model} onChange={(e) => set("model", e.target.value as Opts["model"])}>
          <option value="any">{t("Anything (181 MB model)")}</option><option value="people">{t("People only, faster (26 MB model)")}</option>
        </select>
        {o.model === "any" && (
          <select aria-label={t("Detail")} className="field h-11 w-auto sm:h-9" value={o.detail} onChange={(e) => set("detail", +e.target.value)}>
            <option value={1024}>{t("Best (1024 px)")}</option><option value={768}>{t("Balanced (768 px)")}</option><option value={512}>{t("Fast (512 px)")}</option>
          </select>
        )}
        <button type="button" className="btn btn-primary min-h-11 sm:min-h-0" disabled={!!busy} onClick={many.length ? all : run}><Wand2 size={16} />{many.length ? t("Remove background from {n} pictures", { n: many.length }) : cut ? t("Cut out again") : t("Remove background")}</button>
        {busy && <><span className="text-[14px] text-muted" role="status">{busy}</span>{bar && (
          <span className="grid w-full min-w-[220px] max-w-sm gap-1">
            <span className="block h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={bar.pct}><span className="block h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${bar.pct}%` }} /></span>
            <span className="flex justify-between text-[12px] tabular-nums text-muted"><span>{(bar.done / 1e6).toFixed(0)} / {(bar.total / 1e6).toFixed(0)} MB</span><span>{bar.eta !== null ? `≈ ${Math.floor(bar.eta / 60)}:${String(Math.round(bar.eta % 60)).padStart(2, "0")}` : ""}</span></span>
          </span>
        )}<button type="button" className="btn min-h-11 sm:min-h-0" onClick={() => abort.current?.abort()}>{t("Stop")}</button></>}
        <span className="ms-auto text-[13px] text-muted tabular">{bmp.width} × {bmp.height}</span>
      </div>
      {many.length > 0 && <p className="text-[14px] text-muted">{t("{n} pictures: each is cut out with the settings below. Open one picture to refine the edges by hand.", { n: many.length })}</p>}
      {!cut && !many.length && !busy && <p className="text-[14px] text-muted">{o.model === "any" ? t("The model downloads once (181 MB) and stays on this device; after that it works offline.") : t("The model downloads once (26 MB) and stays on this device; after that it works offline.")}</p>}
      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <div className="card grid min-h-[200px] place-items-center overflow-hidden bg-surface-2 p-2">
          <div className="relative grid max-w-full" onPointerLeave={() => { if (ring.current) ring.current.style.opacity = "0"; }}>
            {cut ? <canvas ref={view} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} className="block max-h-[min(70vh,calc(100dvh-340px))] min-h-[160px] max-w-full cursor-none touch-none" aria-label={t("Cut-out: paint to bring the subject back or to erase it")} />
              : <canvas ref={view} className="hidden" />}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {!cut && <img alt="" src={url} className="block max-h-[min(70vh,calc(100dvh-340px))] max-w-full" />}
            {cut && <div ref={ring} aria-hidden className="pointer-events-none absolute start-0 top-0 rounded-full border-2 border-white opacity-0 mix-blend-difference" style={{ width: size, height: size }} />}
          </div>
        </div>
        <div className="card">
          <div className={panel}>
            {cut && (
              <>
                <div role="radiogroup" aria-label={t("Brush")} className="flex flex-wrap gap-2">
                  <button type="button" role="radio" aria-checked={brush === "keep"} className={chip(brush === "keep")} onClick={() => setBrush("keep")}><Wand2 size={15} />{t("Keep")}</button>
                  <button type="button" role="radio" aria-checked={brush === "erase"} className={chip(brush === "erase")} onClick={() => setBrush("erase")}><Eraser size={15} />{t("Erase")}</button>
                  <button type="button" className="icon-btn h-11 w-11 sm:h-9 sm:w-9" aria-label={t("Undo")} disabled={!nStrokes} onClick={undo}><Undo2 size={16} /></button>
                </div>
                <label className={lab}>{t("Brush size")}<input type="range" min={8} max={160} value={size} onChange={(e) => setSize(+e.target.value)} className="h-11 sm:h-auto" /></label>
                <p className="text-[14px] text-muted">{t("Paint over the picture: Keep brings the subject back, Erase removes what is left of the background.")}</p>
                <hr className="border-line" />
              </>
            )}
            <label className={lab}>{t("Background")}
              <select className="field" value={o.bg} onChange={(e) => set("bg", e.target.value as Opts["bg"])}>
                <option value="clear">{t("Transparent")}</option><option value="color">{t("A colour")}</option><option value="blur">{t("The photo, blurred")}</option><option value="mask">{t("Just the mask (white on black)")}</option>
              </select>
            </label>
            {o.bg === "color" && <label className={lab}>{t("Colour")}<input type="color" value={o.color} onChange={(e) => set("color", e.target.value)} className="h-11 w-full cursor-pointer rounded-[12px] border border-line sm:h-10" /></label>}
            {o.bg === "blur" && <label className={lab}>{t("Blur")}: {o.blur} px<input type="range" min={2} max={60} value={o.blur} onChange={(e) => set("blur", +e.target.value)} className="h-11 sm:h-auto" /></label>}
            <label className={lab}>{t("Edge")}
              <select className="field" value={o.edge} onChange={(e) => set("edge", e.target.value as Opts["edge"])}>
                <option value="natural">{t("Natural (keeps hair soft)")}</option><option value="crisp">{t("Crisp")}</option><option value="soft">{t("Extra soft")}</option>
              </select>
            </label>
            <label className={lab}>{t("Grow or shrink the cut-out")}: {o.grow} px<input type="range" min={-10} max={10} value={o.grow} onChange={(e) => set("grow", +e.target.value)} className="h-11 sm:h-auto" /></label>
            <label className="flex min-h-11 items-center gap-2 text-[14px] sm:min-h-0"><input type="checkbox" className="size-4 accent-(--brand)" checked={o.crop} onChange={(e) => set("crop", e.target.checked)} />{t("Crop to the subject")}</label>
            {o.crop && <label className={lab}>{t("Margin around it")}: {o.pad}%<input type="range" min={0} max={30} value={o.pad} onChange={(e) => set("pad", +e.target.value)} className="h-11 sm:h-auto" /></label>}
          </div>
        </div>
      </div>
      {cut && (
        <div className="card flex flex-wrap items-center gap-3 p-4">
          <button type="button" className="btn btn-primary min-h-11 sm:min-h-0" onClick={save} disabled={!!busy}><Download size={16} />{t("Save PNG")}</button>
          <span className="text-[13px] text-muted">{nStrokes ? t("{n|one:# brush stroke|other:# brush strokes}", { n: nStrokes }) : t("Nothing brushed yet")}</span>
        </div>
      )}
      <section aria-live="polite" aria-busy={!!busy} className="min-w-0">
        {err && <Result out={{ error: err }} tool={tool} />}
        {out && <Result out={out} tool={tool} />}
      </section>
    </div>
  );
}
