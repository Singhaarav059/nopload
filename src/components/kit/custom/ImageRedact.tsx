"use client";

import { usePanels } from "@/components/panels";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Download, FileUp, Images, Plus, ScanText, Trash2, Undo2, X } from "lucide-react";
import type { KitTool } from "@/lib/kit/types";
import { bytes } from "@/lib/kit/types";
import { Result } from "../KitWorkspace";
import { clearHandoff, peekHandoff } from "../handoff";
import { decode, pixels, resample } from "@/lib/kit/lib/img";
import { headBoxes } from "@/lib/kit/lib/ai-engine";
import { FIND_KINDS, type FindKind } from "@/lib/kit/lib/findtext";
import { N_, useKitT } from "../words";

type Style = "black" | "white" | "color" | "pixelate" | "blur";
// `strength` 1–10 (5 as before): how coarse pixelate and blur are, for boxes drawn with it.
// `oval`: an ellipse inside the box instead of the whole box; `color`: the fill of a colour box.
type Box = { x: number; y: number; w: number; h: number; style: Style; strength?: number; oval?: boolean; color?: string; what?: string; off?: boolean };
type SaveAs = "same" | "png" | "jpeg" | "webp";
const STYLE_NAME: Record<Style, string> = { black: N_("Black"), white: N_("White"), color: N_("Colour"), pixelate: N_("Pixelate"), blur: N_("Blur") };
// The same with " oval" (a box list entry).
const OVAL_NAME: Record<Style, string> = { black: N_("Black oval"), white: N_("White oval"), color: N_("Colour oval"), pixelate: N_("Pixelate oval"), blur: N_("Blur oval") };
// FIND_KINDS' labels and what findText says it covered (lib/kit/lib/findtext), in words to translate.
const KIND_NAME: Record<FindKind, string> = {
  email: N_("Emails"), phone: N_("Phone numbers"), card: N_("Card numbers"), ids: N_("ID numbers (PAN, Aadhaar, SSN, IBAN)"), ip: N_("IP addresses"), url: N_("Web addresses"), all: N_("All text"),
};
const FOUND_NAME: Record<string, string> = { email: N_("email"), "web address": N_("web address"), "card number": N_("card number"), "ID number": N_("ID number"), "IP address": N_("IP address"), "phone number": N_("phone number"), face: N_("face") };

// Faces in a picture, boxed with room for hair and chin: the browser's own face detector where it
// has one, else the people model (MODNet, downloaded once, on this device) and where each head sits.
async function findFaces(bmp: ImageBitmap, say: (s: string) => void, t: (k: string, v?: Record<string, string | number>) => string): Promise<{ x: number; y: number; w: number; h: number }[]> {
  const FD = (globalThis as unknown as { FaceDetector?: new (o: object) => { detect(i: ImageBitmap): Promise<{ boundingBox: DOMRectReadOnly }[]> } }).FaceDetector;
  if (FD) {
    try {
      const faces = await new FD({ fastMode: false, maxDetectedFaces: 50 }).detect(bmp);
      return faces.map(({ boundingBox: b }) => {
        const x0 = Math.max(0, b.x - b.width * 0.2), y0 = Math.max(0, b.y - b.height * 0.3);
        return { x: x0, y: y0, w: Math.min(bmp.width, b.x + b.width * 1.2) - x0, h: Math.min(bmp.height, b.y + b.height * 1.15) - y0 };
      });
    } catch { /* fall through to the model */ }
  }
  const { aiMatte, matteSize } = await import("@/lib/kit/lib/ai");
  const [mw, mh] = matteSize("modnet", bmp.width, bmp.height);
  const m = await aiMatte("modnet", pixels(resample(bmp, mw, mh)).data, mw, mh, (p) => say(p.phase === "download" ? t("Loading the people model once ({pct}%)…", { pct: Math.round((100 * p.done) / Math.max(1, p.total)) }) : t("Looking for people…")));
  const kx = bmp.width / mw, ky = bmp.height / mh;
  return headBoxes(m, mw, mh).map((b) => ({ x: b.x * kx, y: b.y * ky, w: b.w * kx, h: b.h * ky }));
}

// Hide parts of an image by drawing boxes over them. The saved file is drawn
// again from pixels, so EXIF data (location, camera) doesn't come along.
export default function ImageRedact({ tool }: { tool: KitTool }) {
  const t = useKitT();
  const what = (w: string) => (FOUND_NAME[w] ? t(FOUND_NAME[w]) : w);
  const [img, setImg] = useState<ImageBitmap | null>(null);
  const [name, setName] = useState("image.png");
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [draft, setDraft] = useState<Box | null>(null);
  const [style, setStyle] = useState<Style>("black");
  const [strength, setStrength] = useState(5);
  const [oval, setOval] = useState(false);
  const [color, setColor] = useState("#e11d48");
  const [saveAs, setSaveAs] = useState<SaveAs>("same");
  const [kinds, setKinds] = useState<Set<FindKind>>(new Set(["email", "phone", "card", "ids"]));
  const [words, setWords] = useState("");
  const [faces, setFaces] = useState(true);
  const [finding, setFinding] = useState("");
  const [batch, setBatch] = useState<{ files: { name: string; blob: Blob }[]; note: string } | null>(null);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState<{ blob: Blob; name: string } | null>(null);
  const view = useRef<HTMLCanvasElement>(null), from = useRef<{ x: number; y: number } | null>(null);

  async function open(f?: File | null) {
    if (!f) return;
    setErr(""); setSaved(null);
    try { const b = await decode(f); setImg(b); setName(f.name); setBoxes([]); }
    catch (e) { setErr((e as Error).message || t("Couldn't open that image.")); }
  }
  useEffect(() => {
    const f = peekHandoff()?.files.find((x) => x.type.startsWith("image/") || /\.(heic|heif|tiff?|avif)$/i.test(x.name));
    clearHandoff();
    if (f) decode(f).then((b) => { setImg(b); setName(f.name); }, () => {});
  }, []);
  const openPasted = useEffectEvent((f: File) => void open(f));
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => { const f = e.clipboardData?.files[0]; if (f?.type.startsWith("image/")) openPasted(f); };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);
  const live = useMemo(() => boxes.filter((b) => !b.off), [boxes]);
  useEffect(() => {
    const c = view.current; if (!c || !img) return;
    c.width = img.width; c.height = img.height;
    paint(c.getContext("2d")!, img, draft ? [...live, draft] : live);
    // Suggestions that are unticked stay visible: just their outline.
    const og = c.getContext("2d")!; og.save(); og.strokeStyle = "#e11d48"; og.lineWidth = Math.max(2, img.width / 400); og.setLineDash([8, 6]);
    for (const b of boxes) if (b.off) { og.beginPath(); if (b.oval) og.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2); else og.rect(b.x, b.y, b.w, b.h); og.stroke(); }
    og.restore();
    if (draft) { const g = c.getContext("2d")!; g.strokeStyle = "#e11d48"; g.lineWidth = Math.max(2, img.width / 400); g.setLineDash([8, 6]); if (draft.oval) { g.beginPath(); g.ellipse(draft.x + draft.w / 2, draft.y + draft.h / 2, draft.w / 2, draft.h / 2, 0, 0, Math.PI * 2); g.stroke(); } else g.strokeRect(draft.x, draft.y, draft.w, draft.h); }
  }, [img, boxes, draft, live]);

  const at = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(img!.width, ((e.clientX - r.left) / r.width) * img!.width)), y: Math.max(0, Math.min(img!.height, ((e.clientY - r.top) / r.height) * img!.height)) };
  };
  const look = { style, strength, oval, color };
  const rect = (a: { x: number; y: number }, b: { x: number; y: number }): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y), ...look });
  // Without a mouse: add a box in the middle, then arrows move it and Shift+arrows resize it.
  const addBox = () => { if (!img) return; setSaved(null); setBoxes((all) => [...all, { x: img.width * 0.375, y: img.height * 0.375, w: img.width / 4, h: img.height / 4, ...look }]); };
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

  // The file type to write: the original's where it can be written, or the one chosen.
  const typeFor = (n: string) => saveAs !== "same" ? `image/${saveAs}` : /\.(jpe?g|jfif|heic|heif)$/i.test(n) ? "image/jpeg" : /\.webp$/i.test(n) ? "image/webp" : "image/png";
  async function render(src: ImageBitmap, bs: Box[], n: string) {
    const c = document.createElement("canvas"); c.width = src.width; c.height = src.height;
    // JPEG only for formats that can't be transparent: GIF, AVIF, BMP and the rest keep their alpha as PNG.
    const type = typeFor(n), g = c.getContext("2d")!;
    if (type === "image/jpeg") { g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); } // JPEG writes transparency as black
    paint(g, src, bs);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, type, 0.92));
    return blob ? { blob, name: `${n.replace(/\.[^.]+$/, "")}-redacted.${type.split("/")[1].replace("jpeg", "jpg")}` } : null;
  }
  async function save() {
    if (!img) return;
    const r = await render(img, live, name);
    if (!r) { setErr(t("This browser couldn't save the image.")); return; }
    setSaved(r);
  }
  // The same boxes, at the same place in percent, on more pictures (a series of screenshots).
  async function many(list: FileList | null) {
    if (!img || !list?.length || !live.length) return;
    setBatch(null); setErr("");
    const files: { name: string; blob: Blob }[] = [], bad: string[] = [];
    for (const f of [...list]) {
      try {
        const b = await decode(f), kx = b.width / img.width, ky = b.height / img.height;
        const r = await render(b, live.map((x) => ({ ...x, x: x.x * kx, y: x.y * ky, w: x.w * kx, h: x.h * ky })), f.name);
        if (r) files.push(r); else bad.push(f.name);
      } catch { bad.push(f.name); }
    }
    if (!files.length) { setErr(t("None of those could be opened as pictures.")); return; }
    const done = t("{n|one:# picture|other:# pictures} with the same boxes ({boxes}, placed by percent)", { n: files.length, boxes: live.length });
    setBatch({ files, note: bad.length ? `${done} · ${t("couldn't open {names}", { names: bad.join(", ") })}` : done });
  }
  async function find() {
    if (!img) return;
    setFinding(t("Reading the text in the picture (on this device)…")); setErr("");
    try {
      const found: { x: number; y: number; w: number; h: number; what: string; oval?: boolean }[] = [];
      let read = 0;
      if (kinds.size || words.trim()) {
        const { findText } = await import("@/lib/kit/lib/findtext");
        const r = await findText(img, kinds, words.split(",").map((w) => w.trim()).filter(Boolean));
        found.push(...r.found); read = r.words;
      }
      if (faces) { setFinding(t("Looking for faces…")); found.push(...(await findFaces(img, setFinding, t)).map((f) => ({ ...f, oval: true, what: "face" }))); }
      if (found.length) { setSaved(null); setBoxes((all) => [...all, ...found.map((f) => ({ ...f, ...look, oval: f.oval ?? look.oval }))]); }
      setFinding(found.length ? t("Found {n}: {what}. Untick any you want to keep. Reading is not perfect, so draw boxes over anything missed.", { n: found.length, what: [...new Set(found.map((f) => what(f.what)))].join(", ") }) : read ? t("Read {n} words but found nothing of those kinds. Draw boxes over anything you want hidden.", { n: read }) : t("Found nothing to hide in this picture. Draw boxes over anything you want hidden."));
    } catch (e) { setFinding(""); setErr((e as Error).message || t("Couldn't read the text.")); }
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="btn btn-primary cursor-pointer"><FileUp size={16} />{img ? t("Open another image") : t("Choose an image")}<input type="file" accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} /></label>
        <div role="radiogroup" aria-label={t("Box style")} className="flex flex-wrap gap-1">
          {([["black", t("Black box")], ["white", t("White box")], ["color", t("Colour box")], ["pixelate", t("Pixelate")], ["blur", t("Blur")]] as const).map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={style === k} onClick={() => setStyle(k)} className={`pill h-11 px-3 sm:h-9 ${style === k ? "bg-brand text-brand-ink" : ""}`}>{l}</button>
          ))}
        </div>
        {style === "color" && <label className="flex items-center gap-2 text-[13px] font-medium text-muted">{t("Colour")}<input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-11 cursor-pointer rounded-lg border border-line bg-surface p-1" /></label>}
        {(style === "pixelate" || style === "blur") && (
          <label className="flex items-center gap-2 text-[13px] font-medium text-muted">{t("Strength")}
            <input type="range" min={1} max={10} value={strength} onChange={(e) => setStrength(+e.target.value)} className="w-28 accent-(--brand)" />
            <input type="number" min={1} max={10} value={strength} aria-label={t("Strength, 1 to 10")} onChange={(e) => { const v = Math.round(+e.target.value); if (v >= 1 && v <= 10) setStrength(v); }} className="field h-9 w-16 py-0 tabular" />
          </label>
        )}
        <div role="radiogroup" aria-label={t("Box shape")} className="flex gap-1">
          {([[false, t("Rectangle")], [true, t("Oval")]] as const).map(([k, l]) => (
            <button key={l} type="button" role="radio" aria-checked={oval === k} onClick={() => setOval(k)} className={`pill h-11 px-3 sm:h-9 ${oval === k ? "bg-brand text-brand-ink" : ""}`}>{l}</button>
          ))}
        </div>
        {img && <span className="text-[14px] text-muted">{t("Drag over anything to hide it, or add a box and move it with the arrow keys (Shift resizes).")}</span>}
      </div>
      <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void open(e.dataTransfer.files[0]); }} className="card grid min-h-[200px] place-items-center overflow-hidden p-2">
        {img ? (
          <canvas ref={view} tabIndex={0} onKeyDown={onKey} className="max-h-[min(75vh,calc(100dvh-340px))] max-w-full cursor-crosshair touch-none" aria-label={t("Image: drag to draw a box over what to hide, or press Enter to add one, arrow keys to move it and Shift with arrow keys to resize it")}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = at(e); setSaved(null); }}
            onPointerMove={(e) => { if (from.current) setDraft(rect(from.current, at(e))); }}
            onPointerUp={(e) => { const a = from.current; from.current = null; setDraft(null); if (!a) return; const b = rect(a, at(e)); if (b.w > 2 && b.h > 2) setBoxes((all) => [...all, b]); }}
            onPointerCancel={() => { from.current = null; setDraft(null); }} />
        ) : <span className="text-muted">{t("Choose, drop or paste an image, then drag over faces, names, numbers or addresses.")}</span>}
      </div>
      {img && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary" onClick={save} disabled={!live.length}><Download size={16} />{t("Save redacted image")}</button>
          <button type="button" className="btn" onClick={addBox}><Plus size={16} />{t("Add a box")}</button>
          <button type="button" className="btn" onClick={() => setBoxes((b) => b.slice(0, -1))} disabled={!boxes.length}><Undo2 size={16} />{t("Undo")}</button>
          <button type="button" className="btn" onClick={() => setBoxes([])} disabled={!boxes.length}><Trash2 size={16} />{t("Clear boxes")}</button>
          <label className="flex items-center gap-2 whitespace-nowrap text-[13px] font-medium text-muted">{t("Save as")}
            <select className="field h-9 py-0" value={saveAs} onChange={(e) => { setSaveAs(e.target.value as SaveAs); setSaved(null); }}>
              <option value="same">{t("Same as original")}</option><option value="png">PNG</option><option value="jpeg">JPG</option><option value="webp">WebP</option>
            </select>
          </label>
          <label className={`btn ${live.length ? "cursor-pointer" : "pointer-events-none opacity-50"}`}><Images size={16} />{t("Same boxes on more images…")}<input type="file" multiple accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" disabled={!live.length} onChange={(e) => { void many(e.target.files); e.target.value = ""; }} /></label>
          <span className="tabular text-[14px] text-muted">{t("{n|one:# box|other:# boxes}", { n: live.length })} · {img.width} × {img.height}</span>
        </div>
      )}
      {img && boxes.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={t("Boxes")}>
          {boxes.map((b, i) => (
            <li key={i} className={`pill h-11 gap-1 pe-1 ps-3 text-[13px] sm:h-8 ${b.off ? "opacity-60" : ""}`}>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 sm:min-h-0"><input type="checkbox" className="size-4 accent-(--brand)" checked={!b.off} aria-label={t("Hide box {n}", { n: i + 1 })} onChange={() => { setSaved(null); setBoxes((all) => all.map((x, j) => (j === i ? { ...x, off: !x.off } : x))); }} />
                {b.color && b.style === "color" && <span className="size-3 rounded-sm border border-line" style={{ background: b.color }} />}
                {i + 1}. {t(b.oval ? OVAL_NAME[b.style] : STYLE_NAME[b.style])}{b.what ? ` · ${what(b.what)}` : ""}</label>
              <button type="button" className="grid size-11 place-items-center rounded-full hover:bg-surface-2 sm:size-6" aria-label={t("Remove box {n}", { n: i + 1 })} onClick={() => { setSaved(null); setBoxes((all) => all.filter((_, j) => j !== i)); }}><X size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      {img && (
        <details className="card p-3 text-[14px]">
          <summary className="cursor-pointer font-medium"><ScanText size={16} className="me-1 inline" />{t("Find faces and text to hide")}</summary>
          <div className="mt-3 grid gap-3">
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {FIND_KINDS.map(([k, l]) => (
                <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={kinds.has(k)} onChange={(e) => setKinds((cur) => { const n = new Set(cur); if (e.target.checked) n.add(k); else n.delete(k); return n; })} className="accent-(--brand)" />{t(KIND_NAME[k] ?? l)}</label>
              ))}
            </div>
            <label className="flex items-center gap-2"><input type="checkbox" checked={faces} onChange={(e) => setFaces(e.target.checked)} className="accent-(--brand)" />{t("Faces and people")}</label>
            <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Names or words too (comma separated)")}<input className="field" value={words} onChange={(e) => setWords(e.target.value)} placeholder={t("Ada Lovelace, Flat 4B")} /></label>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn" onClick={find} disabled={!!finding && /…$/.test(finding) || (!faces && !kinds.size && !words.trim())}>{t("Find and cover")}</button>
              <span className="text-[13px] text-muted" role="status">{finding || t("Reads the text on this device (English letters and numbers; the reader loads once, about 10 MB). Faces use the browser's detector, or a 26 MB people model downloaded once.")}</span>
            </div>
          </div>
        </details>
      )}
      {boxes.some((b) => b.style === "pixelate" || b.style === "blur") && <p className="text-[14px] text-muted">{t("Pixelate and blur can sometimes be reversed on short text. For passwords, card or ID numbers, use a black or white box.")}</p>}
      {err && <Result out={{ error: err }} tool={tool} />}
      {saved && <CoverCheck blob={saved.blob} boxes={live}/>}
      {saved && <Result out={{ image: saved.blob, name: saved.name, note: `${bytes(saved.blob.size)} · ${t("location and camera details removed")}` }} tool={tool} />}
      {batch && <Result out={{ files: batch.files, zip: "redacted.zip", note: batch.note }} tool={tool} />}
    </div>
  );
}

// The image with every box applied, at full size.
function paint(g: CanvasRenderingContext2D, img: ImageBitmap, boxes: Box[]) {
  g.imageSmoothingEnabled = true;
  g.drawImage(img, 0, 0);
  for (const b of boxes) {
    const x = Math.round(b.x), y = Math.round(b.y), w = Math.max(1, Math.round(b.w)), h = Math.max(1, Math.round(b.h));
    // Everything drawn for this box stays inside its shape.
    const shape = () => { g.beginPath(); if (b.oval) g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); else g.rect(x, y, w, h); };
    if (b.style === "black" || b.style === "white" || b.style === "color") { g.fillStyle = b.style === "black" ? "#000" : b.style === "white" ? "#fff" : b.color || "#000"; shape(); g.fill(); continue; }
    // Shrink the area and draw it back: hard edges for pixelate, smoothed (three passes) for blur.
    // Cells across the longer side: 14 (pixelate) or 10 (blur) at strength 5, fewer when stronger.
    // Blur and pixelation can retain identifiable detail.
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
    g.save(); shape(); g.clip();
    g.imageSmoothingEnabled = b.style === "blur";
    g.drawImage(small, 0, 0, sw, sh, x, y, w, h);
    if (b.style === "blur") for (let i = 0; i < 2; i++) { s.drawImage(g.canvas, x, y, w, h, 0, 0, sw, sh); g.drawImage(small, 0, 0, sw, sh, x, y, w, h); }
    g.restore();
  }
  g.imageSmoothingEnabled = true;
}

function CoverCheck({blob,boxes}:{blob:Blob;boxes:Box[]}){
 const pm=usePanels();
 const [report,set]=useState<{file:Blob;message:string}>();
 async function inspect(){
   set({file:blob,message:pm("Reading saved image…")});
   try{
    const bitmap=await decode(blob);
    try{
      const c=document.createElement("canvas");
      c.width=c.height=64;
      const g=c.getContext("2d",{willReadFrequently:true})!;
      const messages=boxes.map((b,i)=>{
        const title=pm("Area {n}",{n:i+1})+" · ";
        if(b.style==="blur"||b.style==="pixelate")return title+pm("Details may remain. Use an opaque fill for sensitive text.");
        g.fillStyle=b.style==="white"?"#fff":b.style==="black"?"#000":b.color||"#000";
        g.fillRect(0,0,1,1);
        const expected=g.getImageData(0,0,1,1).data;
        const w=Math.max(1,Math.round(b.w)),h=Math.max(1,Math.round(b.h));
        let checked=0,bad=0;
        for(let y=1;y<h-1;y+=64)for(let x=1;x<w-1;x+=64){
          g.clearRect(0,0,64,64);
          g.drawImage(bitmap,Math.round(b.x)+x,Math.round(b.y)+y,64,64,0,0,64,64);
          const data=g.getImageData(0,0,64,64).data;
          for(let dy=0;dy<64&&y+dy<h-1;dy++)for(let dx=0;dx<64&&x+dx<w-1;dx++){
            if(b.oval&&Math.hypot((x+dx+.5-w/2)/(w/2-1),(y+dy+.5-h/2)/(h/2-1))>=1)continue;
            const k=(dy*64+dx)*4;
            checked++;
            if(data[k+3]!==255||data[k]!==expected[0]||data[k+1]!==expected[1]||data[k+2]!==expected[2])bad++;
          }
        }
        return title+(!checked?pm("Too small to check."):bad?pm("Interior pixels that differ: {n}. Overlaps or compression can cause this. Check a PNG export.",{n:bad}):pm("Interior pixels that match the opaque fill: {n}.",{n:checked}));
      });
      set({file:blob,message:messages.join("\n")||pm("No covered regions.")});
    }finally{bitmap.close()}
   }catch{set({file:blob,message:pm("Could not verify this image.")})}
 }
 return <div className="text-sm">
 <button type="button" className="btn btn-sm" onClick={inspect}>{pm("Check saved covers")}</button>
 <p className="whitespace-pre-wrap" role="status">{report?.file===blob&&report.message}</p>
 <p>{pm("Inspect the edges and surrounding text yourself. This checks the inside of each marked area.")}</p></div>
}
