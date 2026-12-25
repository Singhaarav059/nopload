"use client";

// Saving the picture: PNG, JPG, WebP or PDF, the quality for the lossy ones, a size, a name. The
// file is really made before saving, so the size shown is the size you get; Save hands over that
// same file. Copy puts a PNG on the clipboard.
import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardCopy, Download, X } from "lucide-react";
import { encode, MAX_AREA, MAX_SIDE, resample } from "@/lib/kit/lib/img";
import { useKitT } from "../../words";
import type { Doc } from "./doc";
import { output } from "./render";

type Fmt = "png" | "jpeg" | "webp" | "pdf";
const EXT: Record<Fmt, string> = { png: "png", jpeg: "jpg", webp: "webp", pdf: "pdf" };
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function ExportPop({ doc, name, close }: { doc: Doc; name: string; close: () => void }) {
  const t = useKitT();
  const [fmt, setFmt] = useState<Fmt>("png");
  const [q, setQ] = useState(90);
  const [scale, setScale] = useState<number | "custom">(100);
  const [custom, setCustom] = useState<{ axis: "width" | "height"; value: string } | null>(null);
  const [file, setFile] = useState(() => name.replace(/\.[^.]+$/, "") + "-edited");
  const [made, setMade] = useState<{ doc: Doc; key: string; blob?: Blob; failed?: true } | null>(null);
  const [msg, setMsg] = useState("");
  const full = useRef<{ doc: Doc; canvas: OffscreenCanvas } | null>(null);
  const source = useCallback(() => {
    if (full.current?.doc !== doc) full.current = { doc, canvas: output(doc) };
    return full.current.canvas;
  }, [doc]);
  const box = useRef<HTMLDivElement>(null);
  const padding = doc.frame.on ? 2 * Math.round(doc.frame.pad) : 0;
  const sourceWidth = Math.max(1, Math.round(doc.crop?.w ?? doc.w)) + padding;
  const sourceHeight = Math.max(1, Math.round(doc.crop?.h ?? doc.h)) + padding;
  const size = Number(custom?.value);
  const widthDriven = custom?.axis !== "height";
  const w = scale === "custom" ? (widthDriven ? size : Math.max(1, Math.round(sourceWidth * size / sourceHeight))) : Math.max(1, Math.round(sourceWidth * scale / 100));
  const h = scale === "custom" ? (widthDriven ? Math.max(1, Math.round(sourceHeight * size / sourceWidth)) : size) : Math.max(1, Math.round(sourceHeight * scale / 100));
  const valid = Number.isSafeInteger(w) && Number.isSafeInteger(h) && w > 0 && h > 0 && w <= MAX_SIDE && h <= MAX_SIDE && w * h <= MAX_AREA;
  const key = `${fmt}|${q}|${w}|${h}`;
  const current = made?.doc === doc && made.key === key ? made : null;

  useEffect(() => { box.current?.querySelector<HTMLElement>("button")?.focus(); }, []);
  useEffect(() => {
    if (!valid) return;
    let live = true;
    const id = setTimeout(async () => {
      try {
        const original = source();
        const c = original.width === w && original.height === h ? original : resample(original, w, h);
        const blob = await encode(c, fmt, q / 100);
        if (live) setMade({ doc, key, blob });
      } catch { if (live) setMade({ doc, key, failed: true }); }
    }, 120);
    return () => { live = false; clearTimeout(id); };
  }, [doc, fmt, q, w, h, key, valid, source]);

  const saveIt = () => {
    if (!valid || !current?.blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(current.blob);
    a.download = `${file || "picture"}.${EXT[fmt]}`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    setMsg(t("Saved {name}", { name: a.download }));
  };
  const copy = async () => {
    try {
      const png = Promise.resolve().then(() => source().convertToBlob({ type: "image/png" }));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      setMsg(t("Copied. Paste it anywhere."));
    } catch { setMsg(t("Your browser didn't allow copying. Save the file instead.")); }
  };
  return (
    <div className="shot-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="shot-dialog" role="dialog" aria-modal="true" aria-label={t("Export")} ref={box} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
        <div className="shot-dialog-top"><h2>{t("Export")}</h2><button type="button" className="shot-ib" aria-label={t("Close")} onClick={close}><X size={17} /></button></div>
        <div className="shot-seg shot-fmts" role="group" aria-label={t("Format")}>
          {(["png", "jpeg", "webp", "pdf"] as Fmt[]).map((f) => <button key={f} type="button" aria-pressed={fmt === f} onClick={() => setFmt(f)}>{f === "jpeg" ? "JPG" : f.toUpperCase()}</button>)}
        </div>
        {(fmt === "jpeg" || fmt === "webp") && (
          <label className="shot-row shot-slider"><span className="shot-lab">{t("Quality")}</span><input type="range" min={40} max={100} value={q} onChange={(e) => setQ(+e.target.value)} aria-label={t("Quality")} /><span className="shot-val tabular">{q}</span></label>
        )}
        <div className="shot-seg" role="group" aria-label={t("Size")}>
          {[50, 100, 200].map((s) => <button key={s} type="button" aria-pressed={scale === s} onClick={() => setScale(s)}>{s === 100 ? t("Actual size") : `${s / 100}×`}</button>)}
          <button type="button" aria-pressed={scale === "custom"} onClick={() => { setCustom((c) => c ?? { axis: "width", value: String(sourceWidth) }); setScale("custom"); }}>{t("Custom size")}</button>
        </div>
        {scale === "custom" && (["width", "height"] as const).map((axis) => (
          <label className="shot-row" key={axis}><span className="shot-lab">{axis === "width" ? t("Width (px)") : t("Height (px)")}</span>
            <input className="shot-in tabular" type="number" min={1} max={MAX_SIDE} step={1} inputMode="numeric" value={custom?.axis === axis ? custom.value : size > 0 ? axis === "width" ? w : h : ""} onChange={(e) => setCustom({ axis, value: e.target.value })} />
          </label>
        ))}
        <label className="shot-row"><span className="shot-lab">{t("Name")}</span><input className="shot-in" value={file} onChange={(e) => setFile(e.target.value)} aria-label={t("File name")} /></label>
        <p className="shot-meta tabular" data-size aria-live="polite">
          {!valid ? t("Choose smaller whole-number dimensions above zero.") : current?.failed ? t("Could not create this export. Try a smaller size or a different format.") : <>{w} × {h} · {current?.blob ? kb(current.blob.size) : t("Working out the size…")}</>}
        </p>
        <div className="shot-acts">
          <button type="button" className="shot-pill shot-primary" disabled={!valid || !current?.blob} onClick={saveIt}><Download size={16} />{t("Save {fmt}", { fmt: fmt === "jpeg" ? "JPG" : fmt.toUpperCase() })}</button>
          <button type="button" className="shot-pill" onClick={() => void copy()}><ClipboardCopy size={16} />{t("Copy")}</button>
        </div>
        {msg && <p className="shot-meta" role="status">{msg}</p>}
      </div>
    </div>
  );
}
