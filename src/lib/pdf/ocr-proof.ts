// OCR's proofread pass: the words as the reading found them, and the text layer written again
// with the corrections (src/components/workspace/OcrProof.tsx).
import { degrees } from "pdf-lib";
import { openForEdit, shownRotation } from "./open";
import { pdfBlob, type Proof } from "./common";
import { addInvisibleText } from "./textlayer";

// Words read with less confidence than this are underlined for proofreading.
export { PROOF_BELOW } from "./proof-below";

// The corrected words onto the file as it was read: the text layer and page turns exactly as the
// reading wrote them, with the words as proofread (those turned off are left out).
export async function applyProof(original: Blob, pages: Proof["pages"], name = "scan.pdf"): Promise<Blob> {
  const opened = await openForEdit(new Uint8Array(await original.arrayBuffer()), name);
  const list = opened.doc.getPages();
  for (const p of pages) {
    const page = list[p.page - 1];
    if (!page) continue;
    addInvisibleText(opened.doc, page, p.words.filter((w) => w.on));
    if (p.turns) page.setRotation(degrees((shownRotation(page) + p.turns * 90) % 360));
  }
  return pdfBlob(await opened.doc.save({ useObjectStreams: true, addDefaultPage: false }));
}
