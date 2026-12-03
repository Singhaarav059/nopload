"use client";

import { PDFDocument, PDFName, PDFObjectCopier, PDFRawStream, type PDFContext } from "pdf-lib";
import { closePdf, openPdf, pdfjs } from "./common";
import type { Pixels } from "./pixels";

// A picture Nopload's own decoders can't read (JPEG 2000, JBIG2, CCITT, Lab,
// Separation, DeviceN) goes alone onto a one-page PDF of its
// own size, and pdf.js (which reads every image type, JPEG 2000 with its
// vendored OpenJPEG) decodes it; the pixels are read back from its page objects.
// `withoutMask` decodes the colours alone, leaving out its soft mask.
export async function decodeByPdfjs(ctx: PDFContext, obj: PDFRawStream, w: number, h: number, withoutMask = false): Promise<{ px: Pixels; alpha?: Uint8Array } | null> {
  const mini = await PDFDocument.create();
  let src = obj;
  if (withoutMask) {
    const d = obj.dict.clone(ctx);
    for (const k of ["SMask", "Mask", "SMaskInData"]) d.delete(PDFName.of(k));
    src = PDFRawStream.of(d, obj.contents);
  }
  const ref = mini.context.register(PDFObjectCopier.for(ctx, mini.context).copy(src));
  const page = mini.addPage([w, h]);
  page.node.setXObject(PDFName.of("Im0"), ref);
  page.node.set(PDFName.of("Contents"), mini.context.register(mini.context.stream(`q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`)));
  const pdf = await openPdf(await mini.save());
  try {
    const p = await pdf.getPage(1);
    const { OPS } = await pdfjs();
    const ops = await p.getOperatorList();
    type Img = { width: number; height: number; kind?: number; data?: Uint8ClampedArray | Uint8Array; bitmap?: ImageBitmap } | null;
    let img: Img;
    const at = ops.fnArray.findIndex((f) => f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject);
    if (at < 0) return null;
    // Small pictures come inline, as the decoded image itself.
    if (ops.fnArray[at] === OPS.paintInlineImageXObject) img = ops.argsArray[at][0] as Img;
    else {
      const id = ops.argsArray[at][0] as string;
      const objs = id.startsWith("g_") ? p.commonObjs : p.objs;
      img = (objs.has(id) ? objs.get(id) : await new Promise((res) => objs.get(id, res))) as Img;
    }
    if (!img) return null;
    const iw = img.width, ih = img.height;
    let rgba: Uint8ClampedArray | Uint8Array;
    if (img.bitmap) {
      const c = new OffscreenCanvas(iw, ih), x = c.getContext("2d")!;
      x.drawImage(img.bitmap, 0, 0);
      rgba = x.getImageData(0, 0, iw, ih).data;
    } else if (img.data && img.kind === 3) rgba = img.data;
    else if (img.data && img.kind === 2) {
      return { px: { w: iw, h: ih, ch: 3, data: new Uint8Array(img.data) } };
    } else if (img.data && img.kind === 1) {
      // One bit a pixel, rows padded to whole bytes, 1 = white.
      const row = (iw + 7) >> 3, g = new Uint8Array(iw * ih);
      for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) g[y * iw + x] = (img.data[y * row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
      return { px: { w: iw, h: ih, ch: 1, data: g } };
    } else return null;
    const n = iw * ih, rgb = new Uint8Array(n * 3), alpha = new Uint8Array(n);
    let opaque = true;
    for (let i = 0; i < n; i++) {
      rgb[i * 3] = rgba[i * 4]; rgb[i * 3 + 1] = rgba[i * 4 + 1]; rgb[i * 3 + 2] = rgba[i * 4 + 2];
      alpha[i] = rgba[i * 4 + 3];
      if (alpha[i] !== 255) opaque = false;
    }
    return { px: { w: iw, h: ih, ch: 3, data: rgb }, alpha: opaque ? undefined : alpha };
  } finally {
    await closePdf(pdf);
  }
}
