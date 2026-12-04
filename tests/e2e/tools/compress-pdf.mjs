// Compress PDF: a scan comes back as a smaller one-page PDF at both levels,
// and its quality can be compared with the original before downloading.
// In a batch where one file shrinks and another can't, the result line gives
// the total and each file's row says what happened to it.
import { statSync } from "node:fs";
import { must } from "./lib.mjs";

const check = (r, h) => {
  must(r.type === "pdf" && r.pages === 1, `${r.type} ${r.pages}p`);
  must(r.bytes <= statSync(h.fx("scanned.pdf")).size, `${r.bytes} bytes, larger than the input`);
};
const spec = {
  slug: "compress-pdf",
  files: ["scanned.pdf"],
  variants: {
    defaults: { check },
    // Before downloading, the original and the result side by side, drawn, and scrolled together.
    extreme: {
      set: (h) => h.radio("level", 0),
      check: async (r, h) => {
        check(r, h);
        await h.page.locator("[data-compare-quality]").click();
        const boxes = h.page.locator("[data-compare-open] figure > div");
        await h.page.waitForFunction(() => [...document.querySelectorAll("[data-compare-open] canvas")].filter((c) => c.width > 400).length === 2, null, { timeout: 20000 });
        // Right to left, a box scrolls from its right edge: scrollLeft goes negative.
        await boxes.first().evaluate((d) => { d.scrollTop = 60; d.scrollLeft = getComputedStyle(d).direction === "rtl" ? -40 : 40; });
        await h.page.waitForTimeout(300);
        const other = await boxes.nth(1).evaluate((d) => [d.scrollTop, d.scrollLeft]);
        must(other[0] > 0 && Math.abs(other[1]) > 0, `the result side didn't follow: ${other}`);
        return "compared, both pages drawn, scrolled together";
      },
    },
    // Grey images and no document details: the switches do what they say.
    "greyscale, details removed": {
      set: async (h) => { await h.toggle("compressGray"); await h.toggle("stripMeta"); },
      check: async (r, h) => {
        check(r, h);
        const m = await r.meta();
        must(!m.info && !m.xmp, `details still there: ${JSON.stringify(m)}`);
      },
    },
    batch: {
      files: ["scanned.pdf", "report.pdf"],
      check: async (r, h) => {
        must(r.type === "zip" && r.entries.length === 2, `${r.type} ${r.entries?.length}`);
        const rows = await h.page.locator("main li:has([data-file-note])").allInnerTexts();
        const of = (name) => rows.find((x) => x.includes(name)) ?? "";
        must(/\d+%/.test(of("scanned")), `scanned row: ${of("scanned")}`);
        must(!/\d+%/.test(of("report")) && of("report").length > 0, `report row: ${of("report")}`);
        must(await h.page.locator("main p[data-saved]").count() === 1, "no total saving line");
      },
    },
  },
};
export default spec;
