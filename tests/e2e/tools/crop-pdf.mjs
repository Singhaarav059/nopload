// Crop PDF: auto-crop trims every page to its content; a box drawn with
// "current page" crops page 1 only; margins can be typed in mm; with two files, the same box crops both.
import { must } from "./lib.mjs";

const full = (c) => c.join() === "0,0,595,842";
const spec = {
  slug: "crop-pdf",
  files: ["report.pdf"],
  prepare: (h) => h.waitStage(),
  variants: {
    "defaults (auto-crop)": {
      set: async (h) => { await h.properties(); await h.icon("crop", "main aside").click(); },
      check: (r) => must(r.type === "pdf" && r.pages === 3 && r.crop.every((c) => !full(c)), `${r.type} crop boxes ${JSON.stringify(r.crop)}`),
    },
    "two files, one box": {
      files: ["report.pdf", "report-v2.pdf"],
      set: (h) => h.drag(0.1, 0.1, 0.8, 0.6),
      check: (r) => {
        must(r.type === "zip" && r.entries.length === 2, `${r.type} with ${r.entries?.length} files`);
        const boxes = new Set(r.entries.flatMap((e) => e.crop.map((c) => c.join())));
        must(boxes.size === 1 && !full(r.entries[0].crop[0]), `crop boxes ${[...boxes].join(" | ")}`);
      },
    },
    // 20 mm typed on each side = 56.7 pt off each edge of the A4 page (box is x, y, width, height).
    "margins typed in mm": {
      set: async (h) => {
        await h.properties();
        for (const k of ["top", "right", "bottom", "left"]) {
          const f = h.page.locator(`main [data-crop-margins] input[data-side="${k}"]`);
          await f.fill("20"); await f.press("Enter");
        }
      },
      check: (r) => {
        const c = r.crop[0], near = (a, b) => Math.abs(a - b) < 1;
        must(r.type === "pdf" && near(c[0], 56.7) && near(c[1], 56.7) && near(c[2], 481.6) && near(c[3], 728.6), `${r.type} crop box ${JSON.stringify(c)}`);
      },
    },
    "current page": {
      set: async (h) => { await h.radio("cropScope", 1); await h.drag(0.1, 0.1, 0.8, 0.6); },
      check: (r) => must(r.type === "pdf" && r.pages === 3 && !full(r.crop[0]) && full(r.crop[1]), `${r.type} crop boxes ${JSON.stringify(r.crop)}`),
    },
  },
};
export default spec;
