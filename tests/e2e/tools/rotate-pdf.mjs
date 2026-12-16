// Rotate PDF: every page turned 90° by default, or 180°, or odd/even pages from the board.
import { must } from "./lib.mjs";

const turned = (a) => (r) => must(r.type === "pdf" && r.rot.join() === [a, a, a].join(), `${r.type} rotations ${r.rot}, expected ${a}°`);
const spec = {
  slug: "rotate-pdf",
  files: ["report.pdf"],
  prepare: (h) => h.waitPages(3),
  variants: {
    // The result says what the browser counted while the job ran: for an on-device tool, nothing left.
    defaults: {
      check: async (r, h) => {
        turned(90)(r);
        const line = h.page.locator("[data-run-egress]");
        must((await line.count()) === 1, "no measured line under the result");
        must((await line.getAttribute("data-sent")) === "0" && (await line.getAttribute("data-offsite")) === "0", `measured: ${await line.innerText()}`);
        return await line.innerText();
      },
    },
    "180°": { set: (h) => h.select("angle", "180"), check: turned(180) },
    "270°": { set: (h) => h.select("angle", "270"), check: turned(270) },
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
