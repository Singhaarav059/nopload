// Resize PDF pages: every page comes out A4 (the default) or US Letter, text kept.
import { must } from "./lib.mjs";

const dimensions = (width, height) => (r) =>
  must(r.type === "pdf" && r.pages === 3 && r.size.every(([w, h]) => w === width && h === height) && /Quarterly/.test(r.text),
    `${r.type} ${r.pages} pages with size ${r.size}, expected 3 pages at ${width}x${height} with text retained`);

const spec = {
  slug: "resize-pdf",
  files: ["report.pdf"],
  variants: {
    defaults: {
      check: (r) => must(r.type === "pdf" && r.pages === 3 && r.size.every(([w, h]) => w === 595 && h === 842) && /Quarterly/.test(r.text), `${r.type} ${r.size}`),
    },
    letter: { set: (h) => h.select("pageSize", "letter"), check: dimensions(612, 792) },
    a3: { set: (h) => h.select("pageSize", "a3"), check: dimensions(842, 1191) },
    a5: { set: (h) => h.select("pageSize", "a5"), check: dimensions(420, 595) },
    "legal landscape": {
      set: async (h) => { await h.select("pageSize", "legal"); await h.select("orientation", "landscape"); },
      check: dimensions(1008, 612),
    },
    "custom millimetres": {
      set: async (h) => {
        await h.select("pageSize", "custom");
        await h.fill("pageWidth", "120");
        await h.fill("pageHeight", "180");
      },
      check: dimensions(340, 510),
    },
  },
};
export default spec;
