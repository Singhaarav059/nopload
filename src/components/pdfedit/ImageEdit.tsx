"use client";

// A picture of the PDF, edited in the Screenshot & Image Editor and put back (M2). The picture is
// taken out as it is in the file (the session's imageFile: alone on a one-page PDF, decoded by
// pdf.js whatever its kind, its soft mask as transparency), opened in the image editor with every
// tool it has, and on "Put back in the PDF" drawn at its own size, a crop kept as transparency so
// it stays exactly where it was on the page. The session's editImage op swaps the picture in
// without touching the page's drawing (session.ts).
import { useEffect, useState } from "react";
import type { EditClient } from "@/lib/pdf/edit/client";
import type { NewImage } from "@/lib/pdf/edit/types";
import type { KitStrings } from "@/lib/kit/i18n";
import type { Doc } from "../kit/custom/shot/doc";
import { KitWordsProvider } from "../kit/words";

type EditorT = typeof import("../kit/custom/shot/Editor").Editor;
type Open = { Editor: EditorT; doc: Doc; s?: KitStrings; jpeg: boolean; paint: typeof import("../kit/custom/shot/render").paint };

// The picture as it will go back: the whole of it, what was cropped away made clear.
function flat(d: Doc, paint: Open["paint"]): OffscreenCanvas {
  const c = new OffscreenCanvas(d.w, d.h), g = c.getContext("2d")!;
  paint(g, c, d, null);
  if (d.crop) {
    const { x, y, w, h } = d.crop;
    g.save(); g.beginPath(); g.rect(0, 0, d.w, d.h); g.rect(x, y, w, h); g.clip("evenodd"); g.clearRect(0, 0, d.w, d.h); g.restore();
  }
  return c;
}

// JPEG where it was one and nothing is see-through (no bigger than it was); PNG otherwise, which
// keeps every pixel and the transparency (a soft mask in the PDF).
async function encode(c: OffscreenCanvas, jpeg: boolean): Promise<NewImage> {
  const a = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  let opaque = true;
  for (let i = 3; i < a.length; i += 4) if (a[i] !== 255) { opaque = false; break; }
  const kind = jpeg && opaque ? "jpeg" : "png";
  const b = await c.convertToBlob(kind === "jpeg" ? { type: "image/jpeg", quality: 0.92 } : { type: "image/png" });
  return { kind, bytes: new Uint8Array(await b.arrayBuffer()), w: c.width, h: c.height };
}

export function ImageEdit({ client, page, id, name, locale, done, close, fail }: {
  client: EditClient; page: number; id: string; name: string; locale: string;
  done: (img: NewImage) => Promise<void>; close: () => void; fail: () => void;
}) {
  const [open, setOpen] = useState<Open | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const f = await client.imageFile(page, id);
      if (!f) throw new Error("not a picture");
      const [{ decodeImagePdf }, A, D, E, R, K] = await Promise.all([
        import("@/lib/pdf/pdfjsimage"), import("../kit/custom/shot/assets"), import("../kit/custom/shot/doc"),
        import("../kit/custom/shot/Editor"), import("../kit/custom/shot/render"), import("@/lib/kit/i18n"),
      ]);
      const r = await decodeImagePdf(f.bytes);
      if (!r) throw new Error("not decoded");
      const { w, h, ch, data } = r.px, rgba = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        const k = i * ch;
        rgba[i * 4] = data[k]; rgba[i * 4 + 1] = data[ch >= 3 ? k + 1 : k]; rgba[i * 4 + 2] = data[ch >= 3 ? k + 2 : k];
        rgba[i * 4 + 3] = r.alpha ? r.alpha[i] : ch === 4 ? data[k + 3] : 255;
      }
      const s = locale === "en" ? undefined : await K.kitStrings(locale as Parameters<typeof K.kitStrings>[0], "opts").catch(() => undefined);
      if (!live) return;
      setOpen({ Editor: E.Editor, doc: D.newDoc(A.keep(A.fromPixels(rgba, w, h)), w, h), s, jpeg: f.jpeg, paint: R.paint });
    })().catch(() => { if (live) fail(); });
    return () => { live = false; };
  }, [client, page, id, locale, fail]);
  if (!open) return <div className="pe2-imgwait" role="status" aria-busy="true" />;
  return (
    <KitWordsProvider value={{ s: open.s, lang: locale }}>
      <open.Editor name={name} start={open.doc} onClose={close} onOpen={() => {}} putBack={async (d) => { await done(await encode(flat(d, open.paint), open.jpeg)); close(); }} />
    </KitWordsProvider>
  );
}
