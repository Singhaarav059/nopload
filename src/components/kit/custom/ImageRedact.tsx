"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileUp, Plus, Trash2, Undo2 } from "lucide-react";
import type { KitTool } from "@/lib/kit/types";
import { bytes } from "@/lib/kit/types";
import { Result } from "../KitWorkspace";
import { clearHandoff, peekHandoff } from "../handoff";
import { decode } from "@/lib/kit/lib/img";

type Style = "black" | "white" | "pixelate" | "blur";
// `strength` 1–10 (5 as before): how coarse pixelate and blur are, for boxes drawn with it.
type Box = { x: number; y: number; w: number; h: number; style: Style; strength?: number };

// Hide parts of an image by drawing boxes over them. The saved file is drawn
// again from pixels, so EXIF data (location, camera) doesn't come along.
export default function ImageRedact({ tool }: { tool: KitTool }) {
  const [img, setImg] = useState<ImageBitmap | null>(null);
  const [name, setName] = useState("image.png");
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [draft, setDraft] = useState<Box | null>(null);
  const [style, setStyle] = useState<Style>("black");
  const [strength, setStrength] = useState(5);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState<{ blob: Blob; name: string } | null>(null);
  const view = useRef<HTMLCanvasElement>(null), from = useRef<{ x: number; y: number } | null>(null);

  async function open(f?: File | null) {
    if (!f) return;
    setErr(""); setSaved(null);
    try { const b = await decode(f); setImg(b); setName(f.name); setBoxes([]); }
    catch (e) { setErr((e as Error).message || "Couldn't open that image."); }
  }
  useEffect(() => {
    const f = peekHandoff()?.files.find((x) => x.type.startsWith("image/") || /\.(heic|heif|tiff?|avif)$/i.test(x.name));
    clearHandoff();
    if (f) decode(f).then((b) => { setImg(b); setName(f.name); }, () => {});
  }, []);
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => { const f = e.clipboardData?.files[0]; if (f?.type.startsWith("image/")) void open(f); };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);
  useEffect(() => {
    const c = view.current; if (!c || !img) return;
    c.width = img.width; c.height = img.height;
    paint(c.getContext("2d")!, img, draft ? [...boxes, draft] : boxes);
    if (draft) { const g = c.getContext("2d")!; g.strokeStyle = "#e11d48"; g.lineWidth = Math.max(2, img.width / 400); g.setLineDash([8, 6]); g.strokeRect(draft.x, draft.y, draft.w, draft.h); }
  }, [img, boxes, draft]);

  const at = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(img!.width, ((e.clientX - r.left) / r.width) * img!.width)), y: Math.max(0, Math.min(img!.height, ((e.clientY - r.top) / r.height) * img!.height)) };
  };
  const rect = (a: { x: number; y: number }, b: { x: number; y: number }): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y), style, strength });
  // Without a mouse: add a box in the middle, then arrows move it and Shift+arrows resize it.
  const addBox = () => { if (!img) return; setSaved(null); setBoxes((all) => [...all, { x: img.width * 0.375, y: img.height * 0.375, w: img.width / 4, h: img.height / 4, style, strength }]); };
  const onKey = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (!img) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); addBox(); return; }
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
    if (!d || !boxes.length) return;
    e.preventDefault(); setSaved(null);
    const sx = (d[0] * img.width) / 50, sy = (d[1] * img.height) / 50;
    setBoxes((all) => all.map((b, i) => {
      if (i < all.length - 1) return b;
      if (e.shiftKey) { const w = Math.max(4, Math.min(img.width - b.x, b.w + sx)), h = Math.max(4, Math.min(img.height - b.y, b.h + sy)); return { ...b, w, h }; }
      return { ...b, x: Math.max(0, Math.min(img.width - b.w, b.x + sx)), y: Math.max(0, Math.min(img.height - b.h, b.y + sy)) };
    }));
  };

  async function save() {
    if (!img) return;
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    // JPEG only for formats that can't be transparent: GIF, AVIF, BMP and the rest keep their alpha as PNG.
    const type = /\.(jpe?g|jfif|heic|heif)$/i.test(name) ? "image/jpeg" : /\.webp$/i.test(name) ? "image/webp" : "image/png";
    const g = c.getContext("2d")!;
    if (type === "image/jpeg") { g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); } // JPEG writes transparency as black
    paint(g, img, boxes);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, type, 0.92));
    if (!blob) { setErr("This browser couldn't save the image."); return; }
    setSaved({ blob, name: `${name.replace(/\.[^.]+$/, "")}-redacted.${type.split("/")[1].replace("jpeg", "jpg")}` });
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="btn btn-primary cursor-pointer"><FileUp size={16} />{img ? "Open another image" : "Choose an image"}<input type="file" accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} /></label>
        <div role="radiogroup" aria-label="Box style" className="flex flex-wrap gap-1">
          {([["black", "Black box"], ["white", "White box"], ["pixelate", "Pixelate"], ["blur", "Blur"]] as const).map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={style === k} onClick={() => setStyle(k)} className={`pill h-9 px-3 ${style === k ? "bg-brand text-brand-ink" : ""}`}>{l}</button>
          ))}
        </div>
        {(style === "pixelate" || style === "blur") && (
          <label className="flex items-center gap-2 text-[13px] font-medium text-muted">Strength
            <input type="range" min={1} max={10} value={strength} onChange={(e) => setStrength(+e.target.value)} className="w-28 accent-(--brand)" />
            <span className="tabular text-ink">{strength}</span>
          </label>
        )}
        {img && <span className="text-[14px] text-muted">Drag over anything to hide it, or add a box and move it with the arrow keys (Shift resizes).</span>}
      </div>
      <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void open(e.dataTransfer.files[0]); }} className="card grid min-h-[320px] place-items-center overflow-hidden p-2">
        {img ? (
          <canvas ref={view} tabIndex={0} onKeyDown={onKey} className="max-h-[75vh] max-w-full cursor-crosshair touch-none" aria-label="Image: drag to draw a box over what to hide, or press Enter to add one, arrow keys to move it and Shift with arrow keys to resize it"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = at(e); setSaved(null); }}
            onPointerMove={(e) => { if (from.current) setDraft(rect(from.current, at(e))); }}
            onPointerUp={(e) => { const a = from.current; from.current = null; setDraft(null); if (!a) return; const b = rect(a, at(e)); if (b.w > 2 && b.h > 2) setBoxes((all) => [...all, b]); }}
            onPointerCancel={() => { from.current = null; setDraft(null); }} />
        ) : <span className="text-muted">Choose, drop or paste an image, then drag over faces, names, numbers or addresses.</span>}
      </div>
      {img && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary" onClick={save} disabled={!boxes.length}><Download size={16} />Save redacted image</button>
          <button type="button" className="btn" onClick={addBox}><Plus size={16} />Add a box</button>
          <button type="button" className="btn" onClick={() => setBoxes((b) => b.slice(0, -1))} disabled={!boxes.length}><Undo2 size={16} />Undo</button>
          <button type="button" className="btn" onClick={() => setBoxes([])} disabled={!boxes.length}><Trash2 size={16} />Clear boxes</button>
          <span className="tabular text-[14px] text-muted">{boxes.length} {boxes.length === 1 ? "box" : "boxes"} · {img.width} × {img.height}</span>
        </div>
      )}
      {boxes.some((b) => b.style === "pixelate" || b.style === "blur") && <p className="text-[14px] text-muted">Pixelate and blur can sometimes be reversed on short text. For passwords, card or ID numbers, use a black or white box.</p>}
      {err && <Result out={{ error: err }} tool={tool} />}
      {saved && <Result out={{ image: saved.blob, name: saved.name, note: `${bytes(saved.blob.size)} · location and camera details removed` }} tool={tool} />}
    </div>
  );
}

// The image with every box applied, at full size.
function paint(g: CanvasRenderingContext2D, img: ImageBitmap, boxes: Box[]) {
  g.imageSmoothingEnabled = true;
  g.drawImage(img, 0, 0);
  for (const b of boxes) {
    const x = Math.round(b.x), y = Math.round(b.y), w = Math.max(1, Math.round(b.w)), h = Math.max(1, Math.round(b.h));
    if (b.style === "black" || b.style === "white") { g.fillStyle = b.style === "black" ? "#000" : "#fff"; g.fillRect(x, y, w, h); continue; }
    // Shrink the area and draw it back: hard edges for pixelate, smoothed (three passes) for blur.
    // Cells across the longer side: 14 (pixelate) or 10 (blur) at strength 5, fewer when stronger.
    // Never more than 24, and never under 6 px, so a weak setting still can't be read back.
    const across = Math.min(24, Math.max(2, Math.round(((b.style === "pixelate" ? 14 : 10) * 5) / (b.strength ?? 5))));
    const cell = Math.max(6, Math.round(Math.max(w, h) / across));
    const sw = Math.max(1, Math.round(w / cell)), sh = Math.max(1, Math.round(h / cell));
    const small = document.createElement("canvas"); small.width = sw; small.height = sh;
    const s = small.getContext("2d")!; s.imageSmoothingEnabled = true;
    // Each cell is the true average of every pixel under it. drawImage's downscale
    // only samples a few pixels, so a thin line or small text could survive intact.
    const cx = Math.max(0, x), cy = Math.max(0, y), cw = Math.min(g.canvas.width, x + w) - cx, ch = Math.min(g.canvas.height, y + h) - cy;
    if (cw > 0 && ch > 0) {
      const src = g.getImageData(cx, cy, cw, ch).data, sum = new Float64Array(sw * sh * 5);
      for (let py = 0; py < ch; py++) for (let px = 0; px < cw; px++) {
        const k = (Math.min(sh - 1, Math.floor(((py + cy - y) * sh) / h)) * sw + Math.min(sw - 1, Math.floor(((px + cx - x) * sw) / w))) * 5, i = (py * cw + px) * 4;
        sum[k] += src[i]; sum[k + 1] += src[i + 1]; sum[k + 2] += src[i + 2]; sum[k + 3] += src[i + 3]; sum[k + 4]++;
      }
      const out = s.createImageData(sw, sh);
      for (let j = 0; j < sw * sh; j++) { const n = sum[j * 5 + 4] || 1; for (let c = 0; c < 4; c++) out.data[j * 4 + c] = Math.round(sum[j * 5 + c] / n); }
      s.putImageData(out, 0, 0);
    }
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.imageSmoothingEnabled = b.style === "blur";
    g.drawImage(small, 0, 0, sw, sh, x, y, w, h);
    if (b.style === "blur") for (let i = 0; i < 2; i++) { s.drawImage(g.canvas, x, y, w, h, 0, 0, sw, sh); g.drawImage(small, 0, 0, sw, sh, x, y, w, h); }
    g.restore();
  }
  g.imageSmoothingEnabled = true;
}
