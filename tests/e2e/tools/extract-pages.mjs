// Extract pages: pages 1 and 3 picked from the thumbnails, as one file or one file each.
import { must } from "./lib.mjs";

const spec = {
  slug: "extract-pages",
  files: ["report.pdf"],
  prepare: async (h) => {
    const thumbnails = h.page.locator("main .page-swipe[aria-pressed]");
    await thumbnails.nth(2).waitFor();
    // Treat page picks like a real visitor: click an actionable thumbnail and
    // wait for its pressed state. Forcing clicks during the board's entry
    // animation can land on a different card.
    for (const index of [0, 2]) {
      await thumbnails.nth(index).click();
      await h.page.waitForFunction((i) => document.querySelectorAll("main .page-swipe[aria-pressed]")[i]?.getAttribute("aria-pressed") === "true", index);
    }
    must(await h.page.locator('main .page-swipe[aria-pressed="true"]').count() === 2, "wrong number of selected pages");
  },
  variants: {
    defaults: {
      check: (r) => {
        must(r.type === "pdf" && r.pages === 2, `${r.type} ${r.pages}p, expected 2 pages`);
        must(/part 1/.test(r.text) && /part 3/.test(r.text) && !/part 2/.test(r.text), "wrong pages");
      },
    },
    // After the spec's picks (1 and 3): Even replaces them with 2, then Odd with 1 and 3.
    "odd pages button": {
      set: async (h) => {
        await h.page.locator('main [data-select="even"]').click();
        await h.page.locator('main [data-select="odd"]').click();
      },
      check: (r) => {
        must(r.type === "pdf" && r.pages === 2, `${r.type} ${r.pages}p, expected 2 pages`);
        must(/part 1/.test(r.text) && /part 3/.test(r.text) && !/part 2/.test(r.text), "wrong pages");
      },
    },
    "even pages button": {
      set: (h) => h.page.locator('main [data-select="even"]').click(),
      check: (r) => must(r.type === "pdf" && r.pages === 1 && /part 2/.test(r.text) && !/part 1/.test(r.text), `${r.type} ${r.pages}p`),
    },
    separate: {
      set: (h) => h.toggle("separate"),
      check: (r) => must(r.type === "zip" && r.entries.length === 2 && r.entries.every((e) => e.pages === 1), `${r.type} ${JSON.stringify(r.entries)}`),
    },
  },
};
export default spec;
