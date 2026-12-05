// PDF → JPG's figures mode: where the charts, diagrams and photos are on a page
// (src/lib/pdf/layout.ts figureBoxes), and what each is named from.
//
//   node tests/figures.mjs
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { load, openPdf, check, eq } from "./lib/load.mjs";

const { documentLayout, figureBoxes, captionOf } = await load("layout");
const results = { failed: 0 };
const test = check(results);
const ok = (c, what) => {
  if (!c) throw new Error(what);
};

// Page 1: a paragraph, a bar chart (drawn paths and labels) with its caption below, a ruled table, a rule across the page.
// Page 2: a picture with its caption above.
async function fixture() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const a = doc.addPage([595, 842]);
  const text = (p, t, x, y, size = 11) => p.drawText(t, { x, y, size, font });
  text(a, "Annual report", 50, 790, 20);
  for (let i = 0; i < 4; i++) text(a, "This paragraph of body text runs across the page and describes the results of the year.", 50, 750 - i * 14);
  // Chart: axes, four bars, labels. Top of chart is y = 700 down to 520 (PDF space).
  a.drawLine({ start: { x: 100, y: 520 }, end: { x: 100, y: 690 }, thickness: 1, color: rgb(0, 0, 0) });
  a.drawLine({ start: { x: 100, y: 520 }, end: { x: 400, y: 520 }, thickness: 1, color: rgb(0, 0, 0) });
  [60, 110, 90, 150].forEach((h, k) => a.drawRectangle({ x: 120 + k * 70, y: 521, width: 40, height: h, color: rgb(0.2, 0.4 + k * 0.1, 0.8) }));
  ["Q1", "Q2", "Q3", "Q4"].forEach((q, k) => text(a, q, 132 + k * 70, 505, 9));
  text(a, "Figure 2: Revenue by quarter", 120, 480);
  // A ruled table lower on the page.
  for (let r = 0; r <= 4; r++) a.drawLine({ start: { x: 50, y: 400 - r * 22 }, end: { x: 350, y: 400 - r * 22 }, thickness: 0.8, color: rgb(0, 0, 0) });
  for (let c = 0; c <= 3; c++) a.drawLine({ start: { x: 50 + c * 100, y: 400 }, end: { x: 50 + c * 100, y: 312 }, thickness: 0.8, color: rgb(0, 0, 0) });
  ["Item", "Qty", "Price"].forEach((h, c) => text(a, h, 56 + c * 100, 385));
  ["Pens", "2", "10.00"].forEach((h, c) => text(a, h, 56 + c * 100, 363));
  a.drawLine({ start: { x: 50, y: 250 }, end: { x: 545, y: 250 }, thickness: 0.5, color: rgb(0, 0, 0) });
  const b = doc.addPage([595, 842]);
  const img = await doc.embedPng(Buffer.from(PNG, "base64"));
  text(b, "Figure 1. A sample photo", 100, 740);
  b.drawImage(img, { x: 100, y: 500, width: 240, height: 220 });
  text(b, "Some text after the picture.", 50, 440);
  return new File([await doc.save()], "report.pdf", { type: "application/pdf" });
}
// A 1x1 PNG.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const layouts = await (async () => {
  const f = await fixture();
  const doc = await openPdf(await f.arrayBuffer());
  return documentLayout(doc);
})();

await test("captions: figure, chart and table-less labels, in a few languages", async () => {
  eq(captionOf("Figure 2: Revenue"), "Figure 2: Revenue", "figure");
  eq(captionOf("Fig. 3 Plan"), "Fig. 3 Plan", "fig");
  eq(captionOf("Abbildung 4 Umsatz"), "Abbildung 4 Umsatz", "german");
  eq(captionOf("Figures of merit"), "", "a word that starts the same isn't one");
  eq(captionOf("The figure 2 above"), "", "not at the start");
});

await test("a drawn bar chart is one figure with its labels, named from its caption; the table and rule are not figures", async () => {
  if (process.env.DEBUG) console.log(JSON.stringify(layouts[0].drawn), JSON.stringify(layouts[0].tables.map((t) => [t.x, t.y, t.w, t.h])));
  const found = figureBoxes(layouts[0], { vector: true, min: 50 });
  eq(found.length, 1, `figures: ${JSON.stringify(found)}`);
  const f = found[0];
  eq(f.caption, "Figure 2: Revenue by quarter", "caption");
  // The chart is about x 100-400 and 170pt tall; its Q labels are inside the box, the table (y 440-530 from the top) is outside.
  ok(f.x0 <= 100 && f.x1 >= 400, `width ${f.x0}-${f.x1}`);
  ok(f.y1 - f.y0 >= 170 && f.y1 - f.y0 < 230, `height ${f.y1 - f.y0}`);
  ok(f.y1 < 842 - 400 + 2, `ends above the table: ${f.y1}`);
});

await test("without drawn charts only stored pictures count", async () => {
  eq(figureBoxes(layouts[0], { vector: false, min: 50 }).length, 0, "page 1");
  const pic = figureBoxes(layouts[1], { vector: false, min: 50 });
  eq(pic.length, 1, "page 2");
  eq(pic[0].caption, "Figure 1. A sample photo", "caption above the picture");
});

await test("small things are skipped by the size limit", async () => {
  eq(figureBoxes(layouts[0], { vector: true, min: 300 }).length, 0, "nothing as big as 300pt");
});

console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);
