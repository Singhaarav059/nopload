"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Copy, Download, FileUp, Pipette, X } from "lucide-react";
import type { KitTool } from "@/lib/kit/types";
import { Result } from "../KitWorkspace";
import { useKitT } from "../words";
import { clearHandoff, peekHandoff } from "../handoff";
import { decode, draw, type Cv } from "@/lib/kit/lib/img";
import { formats, hex, onColor, type RGB } from "@/lib/kit/lib/color";

type EyeDropperCtor = new () => { open(): Promise<{ sRGBHex: string }> };
const LOUPE = 11; // pixels across the magnifier

export default function ColorPicker({ tool }: { tool: KitTool }) {
  const t = useKitT();
  const [img, setImg] = useState<Cv | null>(null);
  const [hover, setHover] = useState<{ c: RGB; x: number; y: number } | null>(null);
  const [picked, setPicked] = useState<RGB | null>(null);
  const [palette, setPalette] = useState<string[]>([]);
  const [avg, setAvg] = useState(1);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState("");
  const view = useRef<HTMLCanvasElement>(null), loupe = useRef<HTMLCanvasElement>(null);
  const hasDropper = typeof window !== "undefined" && "EyeDropper" in window;

  async function open(f?: File | null) {
    if (!f) return;
    setErr("");
    try { const b = await decode(f); setImg(draw(b)); b.close?.(); setHover(null); }
    catch (e) { setErr((e as Error).message || t("Couldn't open that image.")); }
  }
  // A file dropped on "Drop anything" opens straight away.
  useEffect(() => { const f = peekHandoff()?.files.find((x) => /^image\//.test(x.type) || /\.(heic|heif|tiff?|avif)$/i.test(x.name)); clearHandoff(); if (f) decode(f).then((b) => { setImg(draw(b)); b.close?.(); }, () => {}); }, []);
  const pasted = useEffectEvent((f: File) => void open(f));
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => { const f = e.clipboardData?.files[0]; if (f?.type.startsWith("image/")) pasted(f); };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);
  useEffect(() => {
    if (!img || !view.current) return;
    const v = view.current; v.width = img.width; v.height = img.height; v.getContext("2d")!.drawImage(img, 0, 0);
  }, [img]);
  useEffect(() => {
    const l = loupe.current; if (!l || !img || !hover) return;
    const g = l.getContext("2d")!; g.imageSmoothingEnabled = false; l.width = l.height = 132;
    g.fillStyle = "#fff"; g.fillRect(0, 0, 132, 132);
    g.drawImage(img, hover.x - (LOUPE >> 1), hover.y - (LOUPE >> 1), LOUPE, LOUPE, 0, 0, 132, 132);
    g.strokeStyle = onColor(hover.c); g.lineWidth = 2; g.strokeRect(60, 60, 12, 12);
  }, [img, hover]);

  const sample = (x: number, y: number): RGB => {
    const g = img!.getContext("2d")!, r = avg >> 1, x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), w = Math.min(img!.width, x + r + 1) - x0, h = Math.min(img!.height, y + r + 1) - y0;
    const d = g.getImageData(x0, y0, Math.max(1, w), Math.max(1, h)).data; let R = 0, G = 0, B = 0, A = 0; const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) { R += d[i]; G += d[i + 1]; B += d[i + 2]; A += d[i + 3]; }
    return { r: Math.round(R / n), g: Math.round(G / n), b: Math.round(B / n), a: Math.round((A / n / 255) * 100) / 100 };
  };
  const at = (e: React.PointerEvent<HTMLCanvasElement>) => { const r = e.currentTarget.getBoundingClientRect(); return [Math.min(img!.width - 1, Math.floor(((e.clientX - r.left) / r.width) * img!.width)), Math.min(img!.height - 1, Math.floor(((e.clientY - r.top) / r.height) * img!.height))] as const; };
  const pick = (c: RGB) => { setPicked(c); const h = hex(c); setPalette((p) => [h, ...p.filter((x) => x !== h)].slice(0, 24)); };
  const copy = (v: string) => { void navigator.clipboard?.writeText(v); setCopied(v); setTimeout(() => setCopied(""), 1200); };
  async function screen() {
    try { const r = await new (window as unknown as { EyeDropper: EyeDropperCtor }).EyeDropper().open(); const n = parseInt(r.sRGBHex.slice(1), 16); pick({ r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1 }); } catch { /* cancelled */ }
  }
  const shown = hover?.c ?? picked;
  const exportPalette = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([`:root {\n${palette.map((p, i) => `  --color-${i + 1}: ${p};`).join("\n")}\n}\n`], { type: "text/css" })); a.download = "palette.css"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="btn btn-primary cursor-pointer"><FileUp size={16} />{img ? t("Open another image") : t("Choose an image")}<input type="file" accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} /></label>
        {hasDropper && <button type="button" className="btn" onClick={screen}><Pipette size={16} />{t("Pick from anywhere on screen")}</button>}
        <label className="flex items-center gap-2 text-[14px] text-muted">{t("Sample")}<select className="field h-9 w-auto py-0" value={avg} onChange={(e) => setAvg(+e.target.value)}><option value={1}>{t("1 pixel")}</option><option value={3}>{t("{n} × {n} average", { n: 3 })}</option><option value={5}>{t("{n} × {n} average", { n: 5 })}</option><option value={11}>{t("{n} × {n} average", { n: 11 })}</option></select></label>
        <span className="text-[14px] text-muted">{t("or paste or drop an image")}</span>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void open(e.dataTransfer.files[0]); }} className="card grid min-h-[320px] place-items-center overflow-hidden p-2">
          {img ? (
            <canvas ref={view} className="max-h-[70vh] max-w-full cursor-crosshair touch-none" aria-label={t("Image: click to pick a colour")}
              onPointerMove={(e) => { const [x, y] = at(e); setHover({ c: sample(x, y), x, y }); }}
              onPointerLeave={() => setHover(null)}
              onPointerDown={(e) => { const [x, y] = at(e); pick(sample(x, y)); }} />
          ) : <span className="text-muted">{t("Your image appears here. Click any pixel to pick its colour.")}</span>}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-3">
          <div className="card grid gap-3 p-4">
            <div className="flex items-center gap-3">
              {img && hover ? <canvas ref={loupe} className="h-[88px] w-[88px] rounded-[14px] border border-line [image-rendering:pixelated]" aria-hidden /> : null}
              <div className="h-[88px] flex-1 rounded-[14px] border border-line" style={{ background: shown ? hex(shown) : "transparent" }} />
            </div>
            {hover && <div className="text-[13px] text-muted tabular">{t("x {x}, y {y} · click to keep", { x: hover.x, y: hover.y })}</div>}
            {shown ? (
              <dl className="grid gap-1 text-[14px]">
                {formats(shown).map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-2"><dt className="w-16 shrink-0 text-muted">{k}</dt><dd className="min-w-0 flex-1 truncate font-mono text-[13px]">{v}</dd>
                    <button type="button" className="icon-btn h-7 w-7" aria-label={t("Copy {x}", { x: k })} onClick={() => copy(v)}><Copy size={13} /></button></div>
                ))}
              </dl>
            ) : <p className="text-[14px] text-muted">{t("No colour picked yet.")}</p>}
            {copied && <p role="status" className="text-[13px] text-muted">{t("Copied {x}", { x: copied })}</p>}
          </div>
          {palette.length > 0 && (
            <div className="card grid gap-3 p-4">
              <div className="flex items-center justify-between text-[13px] font-medium text-muted">{t("Picked colours")}<span className="flex gap-1"><button type="button" className="icon-btn h-7 w-7" aria-label={t("Download as CSS")} onClick={exportPalette}><Download size={13} /></button><button type="button" className="icon-btn h-7 w-7" aria-label={t("Clear")} onClick={() => setPalette([])}><X size={13} /></button></span></div>
              <div className="flex flex-wrap gap-2">{palette.map((p) => <button key={p} type="button" title={t("{x} (click to copy)", { x: p })} onClick={() => copy(p)} className="h-9 w-9 rounded-[10px] border border-line" style={{ background: p }} />)}</div>
            </div>
          )}
        </div>
      </div>
      {err && <Result out={{ error: err }} tool={tool} />}
    </div>
  );
}
