// One picture of a PDF alone on a one-page PDF of its own size (pdf-lib only, so it can be made in
// the worker): for pdf.js to decode (pdfjsimage.ts), whatever its kind. `withoutMask`: its colours
// alone, its soft mask left out.
import { PDFDocument, PDFName, PDFObjectCopier, PDFRawStream, type PDFContext } from "pdf-lib";

export async function imagePdf(ctx: PDFContext, obj: PDFRawStream, w: number, h: number, withoutMask = false): Promise<Uint8Array> {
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
  return mini.save();
}
