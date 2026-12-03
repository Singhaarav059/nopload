// Merge PDF: two 3-page reports become one 6-page file, with bookmarks unless turned off,
// or only the pages typed for each file.
import { must } from "./lib.mjs";

const spec = {
  slug: "merge-pdf",
  files: ["report.pdf", "report-v2.pdf"],
  variants: {
    defaults: {
      check: (r) => {
        must(r.type === "pdf" && r.pages === 6, `${r.type} ${r.pages}p, expected a 6-page PDF`);
        must(r.outline, "no bookmarks");
        must(/2,210.*2,500/.test(r.text), "pages not in file order");
      },
    },
    "no bookmarks": {
      set: (h) => h.toggle("bookmarks"),
      check: (r) => {
        must(r.type === "pdf" && r.pages === 6, `${r.type} ${r.pages}p, expected a 6-page PDF`);
        must(!r.outline, "has bookmarks");
      },
    },
    // Page 3 then 1 of the first file, a blank page, then page 2 of the second.
    "pages typed for each file, blank between": {
      set: async (h) => {
        await h.toggle("mergeSeparator");
        await h.page.locator('main textarea[id$="-mergePages"]').fill("3, 1\n2");
      },
      check: (r) => must(r.type === "pdf" && r.pages === 4, `${r.type} ${r.pages}p, expected 4 pages`),
    },
  },
};
export default spec;
