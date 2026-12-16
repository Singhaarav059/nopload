// N-up PDF: presets, the mobile custom-margin path, and upright exported text.
import { readFileSync } from "node:fs";
import { must } from "./lib.mjs";

async function uprightText(path) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const words = (await page.getTextContent()).items.filter((item) => item.str.trim());
    must(words.length > 0 && words.every(({ transform: [a, b, c, d] }) =>
      a > 0 && d > 0 && Math.abs(b) < 0.01 && Math.abs(c) < 0.01), "source text was not upright after imposition");
  } finally {
    await task.destroy();
  }
}

const spec = {
  slug: "n-up-pdf",
  files: ["report.pdf"],
  variants: {
    defaults: {
      check: (r) => must(r.type === "pdf" && r.pages === 2 && r.size[0][0] > r.size[0][1] && /Quarterly/.test(r.text), `${r.type} ${r.pages}p ${r.size?.[0]}`),
    },
    "4 per sheet, A4": {
      set: async (h) => {
        await h.select("nupPages", "4"); await h.select("sheetSize", "a4");
        await h.select("nupOrder", "columns"); await h.select("nupMargin", "none"); await h.toggle("nupFrame");
      },
      check: (r) => must(r.type === "pdf" && r.pages === 1 && r.size[0].join("x") === "595x842", `${r.type} ${r.pages}p ${r.size?.[0]}`),
    },
    "phone: 64 per sheet with a 60 mm margin": {
      viewport: { width: 390, height: 844 },
      set: async (h) => {
        await h.select("nupPages", "__custom__");
        await h.page.locator('main select[id$="-nupPages"] + div input[type="number"]').fill("64");
        await h.select("sheetSize", "a4");
        await h.select("nupOrder", "rtl");
        await h.select("nupMargin", "__custom__");
        await h.page.locator('main select[id$="-nupMargin"] + div input[type="number"]').fill("60");
        await h.toggle("nupFrame");
        must(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "mobile N-up settings overflow the viewport");
      },
      check: async (r) => {
        must(r.type === "pdf" && r.pages === 1 && r.size[0].join("x") === "595x842" && /Quarterly/.test(r.text), `${r.type} ${r.pages}p ${r.size?.[0]}`);
        must(r.path.endsWith("-64-up.pdf"), "the custom page count did not make it into the export");
        await uprightText(r.path);
        return "upright A4 output with no horizontal overflow";
      },
    },
  },
};
export default spec;
