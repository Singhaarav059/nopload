"use client";

// Saving the picture: PNG, JPG, WebP or PDF, the quality for the lossy ones, a size, a name. The
// file is really made before saving, so the size shown is the size you get; Save hands over that
// same file. Copy puts a PNG on the clipboard.
import { useEffect, useRef, useState } from "react";
import { ClipboardCopy, Download, X } from "lucide-react";
import { encode, resample } from "@/lib/kit/lib/img";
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
  const [scale, setScale] = useState(100);
  const [file, setFile] = useState(() => name.replace(/\.[^.]+$/, "") + "-edited");
  const [made, setMade] = useState<{ key: string; blob: Blob } | null>(null);
  const [msg, setMsg] = useState("");
  const full = useRef<OffscreenCanvas | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const key = `${fmt}|${q}|${scale}`;

  useEffect(() => { box.current?.querySelector<HTMLElement>("button")?.focus(); }, []);
  useEffect(() => {
    let live = true;
    const id = setTimeout(async () => {
      full.current ??= output(doc);
      const c = scale === 100 ? full.current : resample(full.current, Math.max(1, Math.round((full.current.width * scale) / 100)), Math.max(1, Math.round((full.current.height * scale) / 100)));
      const blob = await encode(c, fmt, q / 100);
      if (live) setMade({ key, blob });
    }, 120);
    return () => { live = false; clearTimeout(id); };
  }, [doc, fmt, q, scale, key]);

  const saveIt = () => {
    if (!made || made.key !== key) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(made.blob);
    a.download = `${file || "picture"}.${EXT[fmt]}`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    setMsg(t("Saved {name}", { name: a.download }));
  };
  const copy = async () => {
    try {
      const png = Promise.resolve().then(() => (full.current ??= output(doc)).convertToBlob({ type: "image/png" }));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      setMsg(t("Copied. Paste it anywhere."));
    } catch { setMsg(t("Your browser didn't allow copying. Save the file instead.")); }
  };
  const w = Math.round(((doc.crop?.w ?? doc.w) + (doc.frame.on ? 2 * doc.frame.pad : 0)) * scale / 100), h = Math.round(((doc.crop?.h ?? doc.h) + (doc.frame.on ? 2 * doc.frame.pad : 0)) * scale / 100);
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
        </div>
        <label className="shot-row"><span className="shot-lab">{t("Name")}</span><input className="shot-in" value={file} onChange={(e) => setFile(e.target.value)} aria-label={t("File name")} /></label>
        <p className="shot-meta tabular" data-size>{w} × {h} · {made?.key === key ? kb(made.blob.size) : t("Working out the size…")}</p>
        <div className="shot-acts">
          <button type="button" className="shot-pill shot-primary" disabled={made?.key !== key} onClick={saveIt}><Download size={16} />{t("Save {fmt}", { fmt: fmt === "jpeg" ? "JPG" : fmt.toUpperCase() })}</button>
          <button type="button" className="shot-pill" onClick={() => void copy()}><ClipboardCopy size={16} />{t("Copy")}</button>
        </div>
        {msg && <p className="shot-meta" role="status">{msg}</p>}
      </div>
    </div>
  );
}
