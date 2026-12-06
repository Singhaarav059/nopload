"use client";

// Saving the picture: a format, its quality, a size and a name, with the file's size worked out
// before saving (the picture is really encoded, so the number is the one you get). The picture
// is drawn again at full size from the original, so what is saved is sharper than what is
// shown on screen. Copy puts it on the clipboard to paste anywhere.
import { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardCopy, Download, X } from "lucide-react";
import type { Out } from "@/lib/kit/types";
import { Result } from "../../KitWorkspace";
import { canvas, ctx, encode, rename, resample, type Cv } from "@/lib/kit/lib/img";
import { holesOf, render } from "@/lib/kit/lib/layers";
import { settle } from "@/lib/kit/lib/fills";
import { adjust, toneFor } from "@/lib/kit/lib/filters";
import { withCut, type Doc } from "@/lib/kit/lib/editdoc";
import { Act, Colours, Num, Segs } from "./Fields";
import type { Ed } from "./Panels";

type SaveAs = "png" | "jpeg" | "webp" | "pdf";
const EXT: Record<SaveAs, string> = { png: "png", jpeg: "jpg", webp: "webp", pdf: "pdf" };

// The finished picture at full size: fills from around erased parts settled first.
export async function drawFull(d: Doc): Promise<Cv> {
  const base = d.base;
  await settle(base, holesOf(d.layers));
  const shown = withCut(adjust(base, d.adj, 1), d.cut);
  return render(base, d.layers, 1, { shown, tone: toneFor(d.adj, base.width, base.height) });
}

// Copies the picture as PNG; "" when done, else why not.
export async function copyPicture(d: Doc): Promise<string> {
  try {
    // The clipboard gets its picture within the click itself: Safari refuses a write that starts after an await.
    const png = drawFull(d).then((c) => c.convertToBlob({ type: "image/png" }));
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    return "";
  } catch (e) { return (e as Error).message || "blocked"; }
}

// Does the picture have see-through pixels? (Sampled, so a big picture is quick.)
function hasClear(c: Cv): boolean {
  const k = Math.min(1, 512 / Math.max(c.width, c.height)), s = k < 1 ? resample(c, Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k))) : c;
  const d = ctx(s).getImageData(0, 0, s.width, s.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(n >= 10485760 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function ExportDialog({ ed, close }: { ed: Ed; close: () => void }) {
  const { t, kit, file, doc } = ed;
  const [fmt, setFmt] = useState<SaveAs>(() => (/jpe?g/i.test(file.type) ? "jpeg" : /webp/i.test(file.type) ? "webp" : "png"));
  const [q, setQ] = useState(90);
  const [pct, setPct] = useState(100);
  const [matte, setMatte] = useState("#ffffff");
  const [name, setName] = useState(() => file.name.replace(/\.[^.]+$/, "") + "-edited");
  const [full, setFull] = useState<{ c: Cv; clear: boolean } | null>(null);
  const [est, setEst] = useState<{ key: string; blob: Blob } | null>(null);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<Out | null>(null);
  const [note, setNote] = useState("");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  // Drawn once when the dialog opens; every setting below only resizes and encodes it.
  useEffect(() => {
    let live = true;
    drawFull(doc).then((c) => { if (live) setFull({ c, clear: hasClear(c) }); }).catch((e) => { if (live) setOut({ error: (e as Error).message }); });
    return () => { live = false; };
  }, [doc]);

  const W = Math.max(1, Math.round(doc.base.width * pct / 100)), H = Math.max(1, Math.round(doc.base.height * pct / 100));
  const key = `${fmt}|${q}|${pct}|${matte}`;
  const lossy = fmt === "jpeg" || fmt === "webp";

  const encodeNow = useMemo(() => async (): Promise<Blob> => {
    if (!full) throw new Error("not ready");
    let c = pct !== 100 ? resample(full.c, W, H) : full.c;
    if (fmt === "jpeg" && full.clear) { const f = canvas(c.width, c.height), g = ctx(f); g.fillStyle = matte; g.fillRect(0, 0, f.width, f.height); g.drawImage(c, 0, 0); c = f; }
    if (fmt === "pdf") {
      // One page the size of the picture (96 pixels to the inch), the picture kept sharp as PNG.
      const { PDFDocument } = await import("pdf-lib");
      const pdf = await PDFDocument.create(), png = await pdf.embedPng(new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer()));
      pdf.addPage([c.width * 0.75, c.height * 0.75]).drawImage(png, { x: 0, y: 0, width: c.width * 0.75, height: c.height * 0.75 });
      pdf.setTitle(file.name.replace(/\.[^.]+$/, ""));
      return new Blob([(await pdf.save()) as BlobPart], { type: "application/pdf" });
    }
    return encode(c, fmt, q / 100);
  }, [full, pct, W, H, fmt, matte, q, file.name]);

  // The file's size, worked out a moment after the settings stop changing.
  useEffect(() => {
    if (!full) return;
    let live = true;
    const h = setTimeout(() => { encodeNow().then((blob) => { if (live) setEst({ key, blob }); }).catch(() => undefined); }, 300);
    return () => { live = false; clearTimeout(h); };
  }, [encodeNow, key, full]);

  const save = async () => {
    setBusy(true); setOut(null); setNote("");
    try {
      const blob = est?.key === key ? est.blob : await encodeNow();
      const fname = rename(`${name.trim() || "picture"}.x`, EXT[fmt]);
      // The file is saved by this button itself: no second "Download" to find in a result below.
      const url = URL.createObjectURL(blob), link = document.createElement("a");
      link.href = url; link.download = fname; link.rel = "noopener";
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      setNote(`${fname} · ${W} × ${H} px · ${kb(blob.size)}`);
    } catch (e) { setOut({ error: (e as Error).message }); } finally { setBusy(false); }
  };

  const copy = async () => {
    setBusy(true); setOut(null); setNote("");
    const r = await copyPicture(doc);
    if (r) setOut({ error: t("Couldn't copy: {error}. Save it instead.", { error: r }) }); else setNote(t("Copied. Paste it anywhere."));
    setBusy(false);
  };

  const size = !full ? t("Preparing…") : est?.key === key ? kb(est.blob.size) : t("Working it out…");
  const formats: [SaveAs, React.ReactNode, string][] = [["png", "PNG", t("PNG: sharp, keeps see-through parts")], ["jpeg", "JPG", t("JPG: small, for photos")], ["webp", "WebP", t("WebP: smallest, keeps see-through parts")], ["pdf", "PDF", t("PDF: one page")]];

  return (
    <div className="ied-modal" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="ied-export-title" className="ied-dialog">
        <div className="ied-dialog-head">
          <h2 id="ied-export-title">{t("Export")}</h2>
          <button type="button" className="ied-ib" aria-label={t("Close")} onClick={close}><X size={17} /></button>
        </div>
        <div className="ied-dialog-body">
          <Segs label={t("Format")} value={fmt} set={(v) => { setFmt(v); setOut(null); }} options={formats} wide />
          <p className="ied-help">{formats.find((f) => f[0] === fmt)?.[2]}</p>
          {lossy && <Num label={t("Quality")} value={q} min={10} max={100} unit="%" set={(v) => setQ(Math.min(100, v))} />}
          {fmt === "jpeg" && full?.clear && <Colours value={matte} set={setMatte} label={t("JPG has no see-through parts: put them on")} />}
          <div className="grid gap-1.5">
            <Num label={t("Size")} value={pct} min={5} max={400} unit="%" set={(v) => setPct(Math.min(400, v))} />
            <div className="ied-segs flex flex-wrap gap-1" role="group" aria-label={t("Quick sizes")}>
              {[25, 50, 100, 200].map((p) => <button key={p} type="button" className={`ied-seg ied-seg-text ${pct === p ? "ied-on" : ""}`} aria-pressed={pct === p} onClick={() => setPct(p)}>{p}%</button>)}
            </div>
          </div>
          <label className="grid gap-1 text-[12.5px] font-medium text-muted">{t("File name")}
            <span className="flex items-center gap-1"><input className="field ied-mini h-9 min-w-0 flex-1 text-[13.5px]" value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} /><span className="text-[13px]">.{EXT[fmt]}</span></span>
          </label>
          <dl className="ied-facts">
            <div><dt>{t("Picture")}</dt><dd className="tabular">{W} × {H} px</dd></div>
            <div><dt>{t("File size")}</dt><dd className="tabular" aria-live="polite" data-size>{size}</dd></div>
          </dl>
        </div>
        <div className="ied-dialog-foot">
          <Act icon={<ClipboardCopy size={15} />} label={t("Copy")} onClick={copy} disabled={busy} title={t("Copy the picture, to paste it anywhere")} />
          <Act primary icon={<Download size={15} />} label={busy ? t("Working…") : t("Save picture")} onClick={save} disabled={busy || !full} />
        </div>
        {note && <p role="status" className="px-4 pb-3 text-[13px] text-muted">{note}</p>}
        {out && <div className="ied-dialog-out"><Result out={out} tool={kit} /></div>}
      </div>
    </div>
  );
}
