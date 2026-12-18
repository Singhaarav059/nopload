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
    "only the original first page of each file": {
      set: async (h) => {
        const pages = h.page.locator('main textarea[id$="-mergePages"]');
        await pages.fill("3\n2");
        await h.toggle("mergeFirstPages");
        must(!(await pages.isVisible()), "manual ranges still shown in first-page mode");
        await h.toggle("mergeFirstPages");
        must((await pages.inputValue()) === "3\n2", "manual ranges were lost");
        await h.toggle("mergeFirstPages");
      },
      check: (r) => {
        must(r.type === "pdf" && r.pages === 2, "expected two first pages");
        must((r.text.match(/Quarterly report part 1/g) || []).length === 2, "output did not contain both original first pages");
        must(!/Quarterly report part [23]/.test(r.text) && /2,210.*2,500/.test(r.text), "wrong source pages or file order");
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
