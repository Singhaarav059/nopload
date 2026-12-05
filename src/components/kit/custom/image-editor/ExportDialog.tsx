"use client";

// Saving the picture: a format, a quality and a size, then Save (the result appears here to
// download) or Copy (to paste anywhere). The picture is drawn again at full size from the
// original, so what is saved is sharper than what is shown on screen.
import { useEffect, useRef, useState } from "react";
import { ClipboardCopy, Download, X } from "lucide-react";
import type { Out } from "@/lib/kit/types";
import { Result } from "../../KitWorkspace";
import { encode, extOf, rename, resample, type Fmt } from "@/lib/kit/lib/img";
import { holesOf, render } from "@/lib/kit/lib/layers";
import { settle } from "@/lib/kit/lib/fills";
import { adjust, toneFor } from "@/lib/kit/lib/filters";
import { withCut } from "@/lib/kit/lib/editdoc";
import { Act, Choice, Num } from "./Fields";
import type { Ed } from "./Panels";

type SaveAs = "same" | "png" | "jpeg" | "webp" | "pdf";

export function ExportDialog({ ed, close }: { ed: Ed; close: () => void }) {
  const { t, kit, file, doc } = ed;
  const [fmt, setFmt] = useState<SaveAs>("same");
  const [q, setQ] = useState(90);
  const [pct, setPct] = useState(100);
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

  // The finished picture at the chosen size: fills from around erased parts settled first.
  const drawFull = async () => {
    const d = doc, base = d.base;
    await settle(base, holesOf(d.layers));
    const shown = withCut(adjust(base, d.adj, 1), d.cut);
    const c = render(base, d.layers, 1, { shown, tone: toneFor(d.adj, base.width, base.height) });
    const k = pct / 100;
    return k !== 1 ? resample(c, Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k))) : c;
  };

  const save = async () => {
    setBusy(true); setOut(null); setNote("");
    try {
      const c = await drawFull();
      if (fmt === "pdf") {
        // One page the size of the picture (96 pixels to the inch), the picture kept sharp as PNG.
        const { PDFDocument } = await import("pdf-lib");
        const pdf = await PDFDocument.create(), png = await pdf.embedPng(new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer()));
        pdf.addPage([c.width * 0.75, c.height * 0.75]).drawImage(png, { x: 0, y: 0, width: c.width * 0.75, height: c.height * 0.75 });
        pdf.setTitle(file.name.replace(/\.[^.]+$/, ""));
        setOut({ pdf: new Blob([(await pdf.save()) as BlobPart], { type: "application/pdf" }), name: rename(file.name, "pdf", "-edited"), note: `${c.width} × ${c.height} px` });
      } else {
        const f: Fmt = fmt === "same" ? (/jpe?g/i.test(file.type) ? "jpeg" : /webp/.test(file.type) ? "webp" : "png") : fmt;
        const blob = await encode(c, f, q / 100);
        setOut({ image: blob, name: rename(file.name, extOf(f), "-edited"), note: `${c.width} × ${c.height} px` });
      }
    } catch (e) { setOut({ error: (e as Error).message }); } finally { setBusy(false); }
  };

  const copy = async () => {
    setBusy(true); setOut(null); setNote("");
    try {
      // The clipboard gets its picture within the click itself: Safari refuses a write that starts after an await.
      const png = drawFull().then((c) => c.convertToBlob({ type: "image/png" }));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      setNote(t("Copied. Paste it anywhere."));
    } catch (e) { setOut({ error: t("Couldn't copy: {error}. Save it instead.", { error: (e as Error).message }) }); } finally { setBusy(false); }
  };

  return (
    <div className="ied-modal" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t("Export")} className="ied-dialog grid gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold">{t("Export")}</h2>
          <button type="button" className="ied-ib" aria-label={t("Close")} onClick={close}><X size={17} /></button>
        </div>
        <Choice label={t("Save as")} value={fmt} set={setFmt} options={[["same", t("Same as the original")], ["png", "PNG"], ["jpeg", "JPEG"], ["webp", "WebP"], ["pdf", "PDF"]]} />
        {(fmt === "jpeg" || fmt === "webp" || fmt === "same") && <Num label={t("Quality")} value={q} min={10} max={100} unit="%" set={(v) => setQ(Math.min(100, v))} />}
        <Num label={t("Size")} value={pct} min={5} max={400} unit="%" set={setPct} />
        <p className="tabular text-[12.5px] text-muted">{Math.max(1, Math.round(doc.base.width * pct / 100))} × {Math.max(1, Math.round(doc.base.height * pct / 100))} px</p>
        <div className="grid grid-cols-2 gap-2">
          <Act primary icon={<Download size={15} />} label={busy ? t("Working…") : t("Save")} onClick={save} disabled={busy} />
          <Act icon={<ClipboardCopy size={15} />} label={t("Copy")} onClick={copy} disabled={busy} title={t("Copy the picture, to paste it anywhere")} />
        </div>
        {note && <p role="status" className="text-[13px] text-muted">{note}</p>}
        {out && <Result out={out} tool={kit} />}
      </div>
    </div>
  );
}
