// Compare's figures table: every changed number, amount, percentage and date,
// paired before → after with the page and what it is, and text that only
// re-wrapped, or a figure written another way, left out.
//
//   node tests/compare-figures.mjs
import { PDFDocument, StandardFonts } from "pdf-lib";
import { load, check, eq } from "./lib/load.mjs";

globalThis.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");

const { figuresIn, figureChanges, changedFigures, textDiff } = await load("compare");
const results = { failed: 0 };
const test = check(results);
const show = (list) => list.map((f) => `${f.before ?? "∅"}→${f.after ?? "∅"}`).join(", ");

await test("figures are found with their kind", async () => {
  const got = figuresIn("Paid ₹12,000 on 3 March 2026 (12.5%), ref 4471, due 2026-04-01, Rs. 500/- and 1,250.75 EUR").map((f) => `${f.kind}:${f.text}`);
  eq(got.join(" | "), "money:₹12,000 | date:3 March 2026 | percent:12.5% | number:4471 | date:2026-04-01 | money:Rs. 500/- | money:1,250.75 EUR", "figures");
});

await test("words with digits in them aren't figures", async () => {
  eq(figuresIn("Form A4 v2 COVID19 B2B").length, 0, "figures");
});

await test("a changed amount is paired, with the words before it", async () => {
  const got = figureChanges("The rent is ₹12,000 per month from April.", "The rent is ₹15,000 per month from April.");
  eq(show(got), "₹12,000→₹15,000", "pair");
  eq(got[0].kind, "money", "kind");
  eq(got[0].context, "The rent is", "context");
});

await test("a date with one part changed reads as a whole date", async () => {
  const got = figureChanges("Payment due by 12 March 2026 at the latest", "Payment due by 15 March 2026 at the latest");
  eq(show(got), "12 March 2026→15 March 2026", "dates");
  eq(got[0].kind, "date", "kind");
});

await test("re-wrapped text and reformatted figures are no change", async () => {
  const a = "Total due\n₹12,000 including tax of 18% payable by\n01/04/2026.";
  const b = "Total due ₹12,000 including\ntax of 18% payable\nby 01/04/2026.";
  eq(figureChanges(a, b).length, 0, "rewrapped");
  eq(figureChanges("Units sold 12000 in total", "Units sold 12,000 in total").length, 0, "same digits");
});

await test("added and removed figures stand alone; a changed word is not a figure", async () => {
  const got = figureChanges("Fee of $40 applies. Signed by Ann.", "Fee of $40 applies, plus 5% interest. Signed by Bob.");
  eq(show(got), "∅→5%", "added percent");
  const gone = figureChanges("Late fee $25 then 30 days notice", "Late fee then 30 days notice");
  eq(show(gone), "$25→∅", "removed amount");
});

await test("several changes in one sentence pair up in order", async () => {
  const got = figureChanges("Qty 4 at $10.00 = $40.00 on 1 Jan 2026", "Qty 5 at $10.00 = $50.00 on 2 Jan 2026");
  eq(show(got), "4→5, $40.00→$50.00, 1 Jan 2026→2 Jan 2026", "pairs");
});

await test("a figure that moved to another page isn't a change", async () => {
  const ta = ["Intro text. Budget is $9,999 for the year.", "Other page with notes"];
  const tb = ["Intro text.", "Other page with notes. Budget is $9,999 for the year."];
  const rows = changedFigures([{ a: 0, b: 0 }, { a: 1, b: 1 }], ta, tb);
  eq(rows.flat().length, 0, "moved figure");
});

async function pdf(pages) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = doc.addPage([420, 300]);
    lines.forEach((l, k) => page.drawText(l, { x: 20, y: 260 - k * 18, size: 12, font }));
  }
  return new File([await doc.save()], "x.pdf", { type: "application/pdf" });
}

await test("the whole comparison carries each page's figures", async () => {
  const a = await pdf([["Quarterly report for the finance team"], ["Revenue grew to $1.2 million", "Costs were $800,000 in total", "Report dated 30 June 2026"]]);
  const b = await pdf([["Quarterly report for the finance team"], ["Revenue grew to $1.4 million", "Costs were $800,000", "in total", "Report dated 30 June 2026"]]);
  const rows = await textDiff(a, b);
  const figs = rows.flatMap((r) => r.figures.map((f) => `${f.before}→${f.after} p${f.b + 1}`));
  eq(figs.join(", "), "$1.2 million→$1.4 million p2", "figures");
});

console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);
