import { pm } from "@/lib/panels/words";
import { PDFDocument, PDFRef, PDFArray, PDFDict, PDFStream, type PDFObject } from "pdf-lib";
// Walk rendering resources, skipping parent and page back-links.
export async function missingObjects(blob: Blob) {
  const doc = await PDFDocument.load(await blob.arrayBuffer(), { updateMetadata: false });
  const warnings: string[] = [];
  for (const [i, page] of doc.getPages().entries()) {
    const seen = new Set<PDFObject>();
    const pending: PDFObject[] = [page.node];
    while (pending.length) {
      const obj = pending.pop()!;
      if (seen.has(obj)) continue;
      seen.add(obj);
      if (seen.size > 50000 || warnings.length >= 100) {
        warnings.push(pm("Object inspection limit reached."));
        return warnings;
      }
      if (obj instanceof PDFRef) {
        const target = doc.context.lookup(obj);
        if (!target) warnings.push(pm("Page {n}", { n: i + 1 }) + " · " + pm("Missing object {id}", { id: obj.toString() }));
        else pending.push(target);
      } else if (obj instanceof PDFArray) {
        for (const value of obj.asArray()) pending.push(value);
      } else if (obj instanceof PDFDict) {
        for (const [key, value] of obj.entries())
          if (!["/Parent", "/P", "/Dest"].includes(key.toString())) pending.push(value);
      } else if (obj instanceof PDFStream) pending.push(obj.dict);
    }
  }
  return warnings;
}
