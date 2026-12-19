// Grayscale PDF: no RGB colour operator or RGB image left, text kept.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFArray, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { indexedColorFixture } from "../../lib/pdf-option-fixtures.mjs";
import { must } from "./lib.mjs";

async function colour(path) {
  const doc = await PDFDocument.load(readFileSync(path));
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFRawStream)) continue;
    if (String(o.dict.get(PDFName.of("Subtype"))) === "/Image") {
      if (/RGB|CMYK/.test(String(o.dict.get(PDFName.of("ColorSpace"))))) return "RGB image";
      continue;
    }
    let s;
    try { s = Buffer.from(decodePDFRawStream(o).decode()).toString("latin1"); } catch { continue; }
    if (/(^|\s)[\d.]+\s+[\d.]+\s+[\d.]+\s+(rg|RG)(\s|$)/.test(s)) return "rg operator";
  }
  return null;
}

const indexed = join(mkdtempSync(join(tmpdir(), "e2e-gray-")), "indexed.pdf");
writeFileSync(indexed, await indexedColorFixture());

const spec = {
  slug: "grayscale-pdf",
  files: ["photo-page.pdf"],
  variants: {
    defaults: {
      check: async (r) => {
        must(r.type === "pdf" && r.pages === 1 && /Receipt/.test(r.text), `${r.type} ${r.pages}p`);
        const left = await colour(r.path);
        must(!left, `colour left: ${left}`);
      },
    },
    "keep indexed images in colour": {
      files: [indexed],
      set: (h) => h.toggle("grayImages"),
      check: async (r) => {
        must(r.type === "pdf" && r.pages === 1, `${r.type} ${r.pages}p`);
        const doc = await PDFDocument.load(readFileSync(r.path));
        const page = doc.getPage(0);
        const pictures = page.node.Resources().lookup(PDFName.of("XObject"));
        const palette = pictures.lookup(PDFName.of("Picture")).dict.lookup(PDFName.of("ColorSpace"));
        must(String(palette.get(1)) === "/DeviceRGB", "the unticked image option turned the original indexed palette grey");
        const body = page.node.Contents();
        const streams = body instanceof PDFArray ? body.asArray().map((v) => doc.context.lookup(v)) : [body];
        const operators = streams.map((v) => Buffer.from(decodePDFRawStream(v).decode()).toString("latin1")).join("\n");
        must(/0\.587 g 90 15 50 50 re f/.test(operators), "adjacent green vector did not convert to gray");
        return "indexed image kept its palette; adjoining painted vector converted";
      },
    },
  },
};
export default spec;
