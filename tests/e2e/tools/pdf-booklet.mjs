// PDF booklet: 3 pages padded to 4, two to a side: [blank, 1] and [2, 3].
import { readFileSync } from "node:fs";
import { must } from "./lib.mjs";

const spec = {
  slug: "pdf-booklet",
  files: ["report.pdf"],
  variants: {
    defaults: {
      check: (r) => must(r.type === "pdf" && r.pages === 2 && r.size[0][0] > r.size[0][1] && /Quarterly/.test(r.pageText[0]), `${r.type} ${r.pages}p ${r.size?.[0]}`),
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
