// PDF booklet: 3 pages padded to 4, two to a side: [blank, 1] and [2, 3].
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { must } from "./lib.mjs";

const sample = await (async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 17; n++) {
    doc.addPage([280 + (n % 2) * 20, 420]).drawText(`MARK${n}`, { x: 22, y: 370, size: 16, font });
  }
  const file = join(mkdtempSync(join(tmpdir(), "e2e-booklet-")), "booklet-17.pdf");
  writeFileSync(file, await doc.save());
  return file;
})();

const spec = {
  slug: "pdf-booklet",
  files: ["report.pdf"],
  variants: {
    defaults: {
      check: (r) => must(r.type === "pdf" && r.pages === 2 && r.size[0][0] > r.size[0][1] && /Quarterly/.test(r.pageText[0]), `${r.type} ${r.pages}p ${r.size?.[0]}`),
    },
    // Hosted desktop WebKit proof used the explicit result Download button;
    // this checks file content, not whether the automatic download fires.
    "custom physical paper with a four-sheet signature boundary": {
      files: [sample],
      set: async (h) => {
        await h.select("sheetSize", "custom");
        for (const [key, value] of [["pageWidth", "310"], ["pageHeight", "215"]]) {
          const field = h.page.locator(`main input[id$="-${key}"]`);
          await field.fill(value);
          await field.press("Tab");
        }
        await h.select("signatureSheets", "4");
      },
      check: async (r) => {
        const [w, h] = [310, 215].map((mm) => mm * 72 / 25.4);
        must(r.type === "pdf" && r.pages === 10, "expected ten landscape sides");
        const bytes = readFileSync(r.path);
        const pdf = await PDFDocument.load(bytes);
        // The shared result summary rounds sizes to whole points. Check the original MediaBoxes.
        const sizes = pdf.getPages().map((page) => { const { width, height } = page.getMediaBox(); return [width, height]; });
        must(sizes.every(([a, b]) => Math.abs(a - w) < 0.2 && Math.abs(b - h) < 0.2), `expected each MediaBox to be ${w}×${h} pt; got ${JSON.stringify(sizes)}`);
        const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
        try {
          const doc = await task.promise;
          const sides = [];
          for (let n = 1; n <= doc.numPages; n++) {
            const page = await doc.getPage(n);
            const pair = [null, null];
            for (const mark of (await page.getTextContent()).items.filter((i) => /^MARK\d+$/.test(i.str))) {
              const slot = mark.transform[4] < w / 2 ? 0 : 1;
              must(pair[slot] === null, `multiple rendered pages in side ${n}, slot ${slot}`);
              pair[slot] = Number(mark.str.slice(4));
            }
            sides.push(pair);
          }
          const expected = [[16, 1], [2, 15], [14, 3], [4, 13], [12, 5], [6, 11], [10, 7], [8, 9], [null, 17], [null, null]];
          must(JSON.stringify(sides) === JSON.stringify(expected), `wrong signature layout: ${JSON.stringify(sides)}`);
          return "all ten custom-paper sides match expected slots and padding";
        } finally { await task.destroy(); }
      },
    },
    "right binding with custom one-fold signatures on Letter": {
      files: ["organize-Book.pdf"],
      set: async (h) => {
        await h.select("sheetSize", "letter");
        await h.select("binding", "right");
        await h.select("signatureSheets", "__custom__");
        await h.page.locator('main select[id$="-signatureSheets"] + div input[type="number"]').fill("1");
      },
      check: async (r) => {
        must(r.type === "pdf" && r.pages === 4 && r.size.every(([w, h]) => w === 792 && h === 612), "four Letter landscape sides required");
        const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const task = getDocument({ data: new Uint8Array(readFileSync(r.path)), verbosity: 0 });
        try {
          const doc = await task.promise;
          const sides = [];
          for (let n = 1; n <= doc.numPages; n++) {
            const page = await doc.getPage(n);
            const pieces = (await page.getTextContent()).items.filter((t) => /^Book[1-6]$/.test(t.str));
            sides.push(pieces.map(({ str, transform }) => [str, transform[4] < 396 ? "L" : "R"]));
          }
          const expected = [[["Book1", "L"], ["Book4", "R"]], [["Book3", "L"], ["Book2", "R"]], [["Book5", "L"]], [["Book6", "R"]]];
          must(JSON.stringify(sides) === JSON.stringify(expected), `wrong signature layout ${JSON.stringify(sides)}`);
          return "four correct Letter sides with named left/right slots and padding";
        } finally { await task.destroy(); }
      },
    },
  },
};
export default spec;
