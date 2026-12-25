// PDF booklet: 3 pages padded to 4, two to a side: [blank, 1] and [2, 3].
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { must } from "./lib.mjs";

const sample = await (async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 17; n++) {
    doc.addPage([280 + (n % 2) * 20, 420]).drawText(`MARK${n}`, { x: 22, y: 370, size: 16, font });
  }
  const file = join(mkdtempSync(join(tmpdir(), "e2e-booklet-")), "booklet-17.pdf");
  writeFileSync(file, await doc.save());
  return file;
})();

const spec = {
  slug: "pdf-booklet",
  files: ["report.pdf"],
  variants: {
    defaults: {
      check: (r) => must(r.type === "pdf" && r.pages === 2 && r.size[0][0] > r.size[0][1] && /Quarterly/.test(r.pageText[0]), `${r.type} ${r.pages}p ${r.size?.[0]}`),
    },
    // Hosted desktop WebKit proof used the explicit result Download button;
    // this checks file content, not whether the automatic download fires.
    "custom physical paper with a four-sheet signature boundary": {
      files: [sample],
      set: async (h) => {
        await h.select("sheetSize", "custom");
        for (const [key, value] of [["pageWidth", "310"], ["pageHeight", "215"]]) {
          const field = h.page.locator(`main input[id$="-${key}"]`);
          await field.fill(value);
          await field.press("Tab");
        }
        await h.select("signatureSheets", "4");
      },
      check: async (r) => {
        const [w, h] = [310, 215].map((mm) => mm * 72 / 25.4);
        must(r.type === "pdf" && r.pages === 10, "expected ten landscape sides");
        const bytes = readFileSync(r.path);
        const pdf = await PDFDocument.load(bytes);
        // The shared result summary rounds sizes to whole points. Check the original MediaBoxes.
        const sizes = pdf.getPages().map((page) => { const { width, height } = page.getMediaBox(); return [width, height]; });
        must(sizes.every(([a, b]) => Math.abs(a - w) < 0.2 && Math.abs(b - h) < 0.2), `expected each MediaBox to be ${w}×${h} pt; got ${JSON.stringify(sizes)}`);
        const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
        try {
          const doc = await task.promise;
          const sides = [];
          for (let n = 1; n <= doc.numPages; n++) {
            const page = await doc.getPage(n);
            const pair = [null, null];
            for (const mark of (await page.getTextContent()).items.filter((i) => /^MARK\d+$/.test(i.str))) {
              const slot = mark.transform[4] < w / 2 ? 0 : 1;
              must(pair[slot] === null, `multiple rendered pages in side ${n}, slot ${slot}`);
              pair[slot] = Number(mark.str.slice(4));
            }
            sides.push(pair);
          }
          const expected = [[16, 1], [2, 15], [14, 3], [4, 13], [12, 5], [6, 11], [10, 7], [8, 9], [null, 17], [null, null]];
          must(JSON.stringify(sides) === JSON.stringify(expected), `wrong signature layout: ${JSON.stringify(sides)}`);
          return "all ten custom-paper sides match expected slots and padding";
        } finally { await task.destroy(); }
      },
    },
    "right binding with custom one-fold signatures on Letter": {
      files: ["organize-Book.pdf"],
      set: async (h) => {
        await h.select("sheetSize", "letter");
        await h.select("binding", "right");
        await h.select("signatureSheets", "__custom__");
        await h.page.locator('main select[id$="-signatureSheets"] + div input[type="number"]').fill("1");
      },
      check: async (r) => {
        must(r.type === "pdf" && r.pages === 4 && r.size.every(([w, h]) => w === 792 && h === 612), "four Letter landscape sides required");
        const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const task = getDocument({ data: new Uint8Array(readFileSync(r.path)), verbosity: 0 });
        try {
          const doc = await task.promise;
          const sides = [];
          for (let n = 1; n <= doc.numPages; n++) {
            const page = await doc.getPage(n);
            const pieces = (await page.getTextContent()).items.filter((t) => /^Book[1-6]$/.test(t.str));
            sides.push(pieces.map(({ str, transform }) => [str, transform[4] < 396 ? "L" : "R"]));
          }
          const expected = [[["Book1", "L"], ["Book4", "R"]], [["Book3", "L"], ["Book2", "R"]], [["Book5", "L"]], [["Book6", "R"]]];
          must(JSON.stringify(sides) === JSON.stringify(expected), `wrong signature layout ${JSON.stringify(sides)}`);
          return "four correct Letter sides with named left/right slots and padding";
        } finally { await task.destroy(); }
      },
    },
  },
};
if (process.env.QA_BOOKLET_CREEP === "1") {
const creepSample = await (async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 17; n++) doc.addPage([340, 220]).drawText(`CREEP${n}`, { x: 30, y: 110, size: 10, font });
  const file = join(mkdtempSync(join(tmpdir(), "e2e-booklet-creep-")), "creep-17.pdf");
  writeFileSync(file, await doc.save());
  return file;
})();
const standard = [[12,1],[2,11],[10,3],[4,9],[8,5],[6,7],[null,13],[14,null],[null,15],[16,17]];
const coord = (actual, target, detail) => must(Math.abs(actual - target) < 0.25, `${detail}: ${actual} vs ${target}`);
for (const width of [390, 1280]) for (const direction of ["off", "inner", "outer"]) for (const binding of ["left", "right"]) {
  spec.variants[`creep ${direction} and ${binding} binding at ${width}px`] = {
    viewport: { width, height: width === 390 ? 844 : 900 },
    files: [creepSample],
    set: async h => {
      await h.select("sheetSize", "letter");
      await h.select("binding", binding);
      await h.select("signatureSheets", "__custom__");
      const sig = h.page.locator('main select[id$="-signatureSheets"] + div input[type="number"]');
      await sig.fill("3"); await sig.press("Tab");
      if (direction !== "off") {
        await h.select("creepDirection", direction);
        const field = h.page.locator('main input[id$="-creepAmount"]');
        await field.fill("10"); await field.press("Tab");
        must(await field.inputValue() === "10", "the setting did not commit");
      } else must(await h.page.locator('main input[id$="-creepAmount"]').count() === 0, "default exposes amount");
    },
    check: async r => {
      must(r.type === "pdf" && r.pages === 10, "expected ten imposition sides");
      const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const task = getDocument({ data: new Uint8Array(readFileSync(r.path)), verbosity: 0 });
      try {
        const doc = await task.promise;
        // Hand-derived for Letter landscape and the wide fixture: 18.36-pt fixed margin.
        // Deliberately not shared with the engine; the content width limits scale.
        const baseCell = 368.46, reserve = direction === "off" ? 0 : 5 * 72 / 25.4;
        const scale = (baseCell - reserve) / 340;
        const travel = direction === "off" ? [0,0,0,0,0]
          : direction === "inner" ? [0,0.5,1,0,1] : [1,0.5,0,1,0];
        for (let i = 0; i < 10; i++) {
          const page = await doc.getPage(i + 1);
          must(page.view.join(",") === "0,0,792,612", "wrong media box");
          const items = (await page.getTextContent()).items.filter(t => /^CREEP\d+$/.test(t.str));
          const seen = [null, null];
          const distance = travel[Math.floor(i/2)] * reserve;
          const left = 18.36 + (direction === "inner" ? distance : reserve - distance);
          const right = 405.18 + (direction === "inner" ? reserve - distance : distance);
          for (const { str, transform } of items) {
            const slot = transform[4] < 396 ? 0 : 1;
            must(seen[slot] === null, "duplicate mark in one physical slot");
            seen[slot] = Number(str.slice(5));
            coord(transform[4], (slot === 0 ? left : right) + 30 * scale, `side ${i + 1} slot ${slot} x`);
            coord(transform[0], 10 * scale, `side ${i + 1} slot ${slot} scale`);
            coord(transform[5], 306, `side ${i + 1} slot ${slot} y`);
            must((slot === 0 ? left + 340 * scale <= 396 : right >= 396), "source page overlaps fold");
          }
          const expected = binding === "left" ? standard[i] : [...standard[i]].reverse();
          must(JSON.stringify(seen) === JSON.stringify(expected), `side ${i + 1} wrong source order: ${seen}`);
        }
        return "ten exact page slots and blank pads with per-sheet translations independent of binding";
      } finally { await task.destroy(); }
    },
  };
}

const tinyDownload = new WeakMap();
for (const width of [390, 1280]) spec.variants[`creep rejects excessive travel on tiny custom paper at ${width}px`] = {
  viewport: { width, height: width === 390 ? 844 : 900 },
  files: [creepSample],
  set: async h => {
    await h.select("sheetSize", "custom");
    for (const [key, value] of [["pageWidth", "20"], ["pageHeight", "15"]]) {
      const field = h.page.locator(`main input[id$="-${key}"]`);
      await field.fill(value);
      await field.press("Tab");
      must(await field.inputValue() === value, `${key} not committed`);
    }
    await h.select("creepDirection", "inner");
    const creep = h.page.locator('main input[id$="-creepAmount"]');
    await creep.fill("20"); await creep.press("Tab");
    must(await creep.inputValue() === "20", "total creep not committed");
    const observed = [];
    tinyDownload.set(h.page, observed);
    h.page.on("download", d => observed.push(d));
  },
  check: async (r, h) => {
    must(r.kind === "error" && !r.path, "must reject instead of exporting a clipped booklet");
    must(r.text.includes("Reduce the shift or choose larger paper."), `wrong setting error: ${r.text}`);
    await h.page.waitForTimeout(500);
    must(tinyDownload.get(h.page).length === 0, "rejected booklet still downloaded");
    return "unsafe creep rejected without a download";
  },
};
}
export default spec;
