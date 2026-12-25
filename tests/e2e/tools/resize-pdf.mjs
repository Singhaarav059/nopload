// Resize PDF pages: every page comes out A4 (the default) or US Letter, text kept.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from "pdf-lib";
import { readFileSync } from "node:fs";
import { must } from "./lib.mjs";

const dimensions = (width, height) => (r) =>
  must(r.type === "pdf" && r.pages === 3 && r.size.every(([w, h]) => w === width && h === height) && /Quarterly/.test(r.text),
    `${r.type} ${r.pages} pages with size ${r.size}, expected 3 pages at ${width}x${height} with text retained`);

const n = (value) => PDFName.of(value);
const close = (a, b) => Math.abs(a - b) < 0.012;
const near = (actual, expected, label) => must(actual.length === expected.length && actual.every((v, i) => close(v, expected[i])), `${label}: ${actual}, expected ${expected}`);
const nums = (array, start, end) => Array.from({ length: end - start }, (_, i) => array.lookup(i + start, PDFNumber).asNumber());

// Direct links, GoTo area, named link, bookmark and document open action
// are all inspected from the downloaded PDF. The workspace must move target
// coordinates by the target (not source) page's change in size.
const navigation = (orientation, w, h, noUp) => ({
  files: ["organize-resize-navigation.pdf"],
  set: async (ui) => {
    await ui.select("orientation", orientation);
    await ui.page.locator('main aside input[type="number"][aria-label]').first().fill("20");
    if (noUp) await ui.toggle("resizeNoUp");
  },
  check: async (r) => {
    must(r.type === "pdf" && r.pages === 2, `${r.type}, ${r.pages}p`);
    const doc = await PDFDocument.load(readFileSync(r.path));
    const [source, target] = doc.getPages();
    const sw = source.getWidth(), sh = source.getHeight();
    near([sw, sh], [595.28, 841.89], "portrait source paper");
    near([target.getHeight(), target.getWidth()], [w, h], "turned target visual paper");
    must(target.getRotation().angle === 90, "target rotation was lost");
    const margin = 20 * 72 / 25.4;
    const placement = (width, height) => {
      const fit = Math.min((width - 2 * margin) / 200, (height - 2 * margin) / 400);
      const scale = noUp ? Math.min(1, fit) : fit;
      return [scale, (width - 200 * scale) / 2, (height - 400 * scale) / 2];
    };
    const [scale, dx, dy] = placement(target.getWidth(), target.getHeight());
    const [srcScale, sx, sy] = placement(sw, sh);
    const anns = source.node.Annots();
    const direct = anns.lookup(0, PDFDict), goto = anns.lookup(1, PDFDict).lookup(n("A"), PDFDict);
    near(nums(direct.lookup(n("Rect"), PDFArray), 0, 4), [20 * srcScale + sx, 40 * srcScale + sy, 60 * srcScale + sx, 52 * srcScale + sy], "source link rectangle");
    const xyz = direct.lookup(n("Dest"), PDFArray);
    must(xyz.get(0).toString() === target.ref.toString() && xyz.get(4).toString() === "null", "target page and unchanged zoom");
    near(nums(xyz, 2, 4), [40 * scale + dx, 60 * scale + dy], "point link destination");
    near(nums(doc.catalog.lookup(n("OpenAction"), PDFArray), 2, 4), [40 * scale + dx, 60 * scale + dy], "shared OpenAction; mapped once");
    near(nums(goto.lookup(n("D"), PDFArray), 2, 6), [40 * scale + dx, 60 * scale + dy, 100 * scale + dx, 140 * scale + dy], "area destination");
    const named = doc.catalog.lookup(n("Names"), PDFDict).lookup(n("Dests"), PDFDict).lookup(n("Names"), PDFArray).lookup(1, PDFDict).lookup(n("D"), PDFArray);
    near(nums(named, 2, 3), [40 * scale + dx], "named vertical fit");
    const bookmark = doc.catalog.lookup(n("Outlines"), PDFDict).lookup(n("First"), PDFDict).lookup(n("Dest"), PDFArray);
    near(nums(bookmark, 2, 3), [60 * scale + dy], "bookmark horizontal fit");
    return `verified ${orientation} paper, link size and placement, and all local destinations`;
  },
});

const spec = {
  slug: "resize-pdf",
  files: ["report.pdf"],
  variants: {
    defaults: {
      check: (r) => must(r.type === "pdf" && r.pages === 3 && r.size.every(([w, h]) => w === 595 && h === 842) && /Quarterly/.test(r.text), `${r.type} ${r.size}`),
    },
    letter: { set: (h) => h.select("pageSize", "letter"), check: dimensions(612, 792) },
    a3: { set: (h) => h.select("pageSize", "a3"), check: dimensions(842, 1191) },
    a5: { set: (h) => h.select("pageSize", "a5"), check: dimensions(420, 595) },
    "legal landscape": {
      set: async (h) => { await h.select("pageSize", "legal"); await h.select("orientation", "landscape"); },
      check: dimensions(1008, 612),
    },
    "auto orientation, margin and no enlargement keep navigation": navigation("auto", 841.89, 595.28, true),
    "forced portrait keeps navigation on a turned page": navigation("portrait", 595.28, 841.89, false),
    "custom millimetres": {
      set: async (h) => {
        await h.select("pageSize", "custom");
        await h.fill("pageWidth", "120");
        await h.fill("pageHeight", "180");
      },
      check: dimensions(340, 510),
    },
  },
};
export default spec;
