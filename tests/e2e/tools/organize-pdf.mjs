// Organize PDF: unchanged it gives back the 3 pages; with a second file added
// and its first page deleted it gives 5.
import { must } from "./lib.mjs";

const spec = {
  slug: "organize-pdf",
  files: ["report.pdf"],
  prepare: (h) => h.waitPages(3),
  variants: {
    defaults: {
      check: (r) => must(r.type === "pdf" && r.pages === 3 && /part 1.*part 2.*part 3/.test(r.text), `${r.type} ${r.pages}p`),
    },
    "add a file, delete a page": {
      set: async (h) => {
        await h.pick(["report-v2.pdf"]);
        // Mobile thumbnails are loaded when their cards enter the board viewport.
        const cards=h.page.locator("[data-page-board] li");
        await cards.nth(5).scrollIntoViewIfNeeded();
        await h.waitPages(6);
        const first = h.page.locator("[data-page-board] li:has(img)").first();
        await first.hover();
        await first.locator("button:has(svg.lucide-trash-2)").click();
        await h.page.waitForFunction(() => document.querySelectorAll("[data-page-board] li img").length === 5, null, { timeout: 10000 });
      },
      check: (r) => must(r.type === "pdf" && r.pages === 5 && /2,500/.test(r.text), `${r.type} ${r.pages}p, expected 5 pages with the second file`),
    },
  },
};
export default spec;
