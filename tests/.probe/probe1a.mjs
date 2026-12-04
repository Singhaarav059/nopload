import { PDFDocument, PDFName } from "pdf-lib";
import { readFileSync } from "node:fs";
const d = await PDFDocument.load(readFileSync(process.argv[2]));
for (const [i, p] of d.getPages().entries()) {
  const c = p.node.get(PDFName.of("Contents"));
  console.log(i, p.node.has(PDFName.of("StructParents")), String(c).slice(0, 60));
}
