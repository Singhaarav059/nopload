// Add header and footer: the default footer "{page} / {pages}" and a typed header land on every page.
import { readFileSync } from "node:fs";
import { must } from "./lib.mjs";

const spec = {
  slug: "add-header-footer",
  files: ["report.pdf"],
  variants: {
    defaults: {
      check: (r) => must(r.type === "pdf" && /1 \/ 3/.test(r.pageText[0]) && /3 \/ 3/.test(r.pageText[2]), `${r.type}: ${r.pageText?.[0]?.slice(-40)}`),
    },
    header: {
      set: (h) => h.fill("hfHeader", "Board pack {filename}"),
      check: (r) => must(r.type === "pdf" && r.pageText.every((t) => /Board pack report/.test(t)), `${r.type}: ${r.pageText?.[0]?.slice(0, 60)}`),
    },
    "page range, skip-first, alphabetic start and right alignment": {
      set: async (h) => {
        await h.fill("hfHeader", "HDR-{filename}-{page}");
        await h.fill("hfFooter", "FTR-{page}/{pages}");
        await h.select("hfAlign", "right");
        await h.fill("pageRange", "2-3");
        await h.fill("hfSkipFirst", "2");
        await h.fill("startAt", "26");
        await h.select("numberStyle", "A");
      },
      check: async (r) => {
        must(r.type === "pdf" && r.pages === 3 && r.pageText.slice(0, 2).every((t) => !/HDR-|FTR-/.test(t)), "headers or footers leaked onto an excluded page");
        const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const task = getDocument({ data: new Uint8Array(readFileSync(r.path)), verbosity: 0 });
        try {
          const doc = await task.promise;
          const page = await doc.getPage(3);
          const words = (await page.getTextContent()).items;
          const header = words.find((t) => t.str === "HDR-report-AB");
          const footer = words.find((t) => t.str === "FTR-AB/AB");
          must(header?.transform[4] > 400 && header.transform[5] > 750, "exact header text is not near the top right");
          must(footer?.transform[4] > 400 && footer.transform[5] < 70, "exact footer text is not near the bottom right");
        } finally { await task.destroy(); }
      },
    },
  },
};
export default spec;
