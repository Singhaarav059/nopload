// Rotate PDF: every page turned 90° by default, or 180°, or odd/even pages from the board.
import { must } from "./lib.mjs";

const turned = (a) => (r) => must(r.type === "pdf" && r.rot.join() === [a, a, a].join(), `${r.type} rotations ${r.rot}, expected ${a}°`);
const spec = {
  slug: "rotate-pdf",
  files: ["report.pdf"],
  prepare: (h) => h.waitPages(3),
  variants: {
    defaults: { check: turned(90) },
    "180°": { set: (h) => h.select("angle", "180"), check: turned(180) },
    // No overall turn; the odd pages turned twice (upside-down duplex scans), the even ones once.
    "odd and even buttons": {
      set: async (h) => {
        await h.select("angle", "0");
        const odd = h.page.locator('main button[data-turn="odd"]'), even = h.page.locator('main button[data-turn="even"]');
        await odd.click(); await odd.click(); await even.click();
      },
      check: (r) => must(r.type === "pdf" && r.rot.join() === "180,90,180", `${r.type} rotations ${r.rot}, expected 180,90,180`),
    },
  },
};
export default spec;
