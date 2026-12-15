// Batch 1, the page engine's pure logic: smart split boundaries
// (split-plan.ts), printed order (pageorder.ts) and repeated pages (pagehash.ts).
//
//   node tests/page-engine.mjs
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { PDFDocument, PDFName, PDFArray, PDFDict, StandardFonts, rgb } from "pdf-lib";
import { load, openPdf, vendorDir } from "./lib/load.mjs";

// Bundled fonts the browser fetches from /vendor are read from disk.
globalThis.fetch = async (url) => new Response(readFileSync(join(vendorDir, String(url).includes("pdfa-fonts") ? "pdfa-fonts" : "fonts", basename(String(url)))));
globalThis.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");

const { smartSplit, editableSmartRanges, proposedReview, reviewedSmartPlan, reviewPartNames, smartPartNames, readSignatures, pageOf, docNumber } = await load("split-plan");
const { printedNumbers, orderPlan, numberRuns } = await load("pageorder");
const { findRepeats, linesWithout, GRID_W, GRID_H, isFlat } = await load("pagehash");
const { merge, split } = await load("organize");

let failed = 0;
const test = async (label, fn) => {
  try {
    await fn();
    console.log(`PASS  ${label}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${label}  ${e.message}`);
  }
};
const eq = (got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
};
const sig = (...lines) => ({ lines });
const blank = { lines: [], blank: true };

// ── Smart split
test("Page 1 of N starting again splits", () => {
  const p = smartSplit([sig("Report A", "Page 1 of 2"), sig("more", "Page 2 of 2"), sig("Report B", "Page 1 of 3"), sig("x", "Page 2 of 3"), sig("y", "Page 3 of 3")]);
  eq(p.signal, "pageof");
  eq(p.groups, [[0, 1], [2, 3, 4]]);
  eq(p.names, ["Report A", "Report B"]);
});
test("page-of reads 'Seite 1 von 4' and '1 / 4'", () => {
  eq(pageOf(["x", "Seite 1 von 4"]), { n: 1, of: 4 });
  eq(pageOf(["body", "1 / 4"]), { n: 1, of: 4 });
  eq(pageOf(["body", "page 5 of 3"]), null);
});
test("a changing invoice number splits; pages without one stay with their invoice", () => {
  const p = smartSplit([sig("Acme", "Invoice No: INV-1042", "Total 10"), sig("continued", "items"), sig("Acme", "Invoice no. INV-1043"), sig("Acme", "Invoice INV-1044 page 1"), sig("terms")]);
  eq(p.signal, "number");
  eq(p.groups, [[0, 1], [2], [3, 4]]);
  eq(p.names, ["Invoice INV-1042", "Invoice INV-1043", "Invoice INV-1044"]);
});
test("dates and years are not document numbers", () => {
  eq(docNumber(["Invoice date 12/05/2026"]), null);
  eq(docNumber(["Invoice 2026"]), null);
  eq(docNumber(["Tax Invoice # A-77/21"]), { label: "Tax invoice", num: "A-77/21" });
});
test("cover pages before the first number belong to the first part", () => {
  const p = smartSplit([sig("Cover"), sig("Invoice INV-1"), sig("Invoice INV-2")]);
  eq(p.groups, [[0, 1], [2]]);
});
test("blank and separator sheets split and are dropped", () => {
  const p = smartSplit([sig("Chapter one"), sig("text"), blank, sig("Chapter two"), sig("SEPARATOR"), sig("Chapter three")]);
  eq(p.signal, "separator");
  eq(p.groups, [[0, 1], [3], [5]]);
  eq(p.separators, [2, 4]);
});
test("kept separators close the part they follow", () => {
  const p = smartSplit([sig("a"), blank, sig("b")], { keepSeparators: true });
  eq(p.groups, [[0, 1], [2]]);
});
test("a leading blank is kept when requested, not lost as a part with no text", () => {
  const p = smartSplit([blank, sig("Part one"), blank, sig("Part two")], { keepSeparators: true });
  eq(p.groups, [[0, 1, 2], [3]]);
});
test("a textless page is not treated as a blank separator", () => {
  const p = smartSplit([sig("Part one"), sig(), blank, sig("Part two")]);
  eq(p.groups, [[0, 1], [3]]);
  eq(p.separators, [2]);
});
test("reviewed split edits keep a selected divider and preserve all other source pages in order", () => {
  const p = smartSplit([sig("Part One"), blank, sig(), sig("Part Two"), blank, sig("Part Three")]);
  eq(proposedReview(p), { cuts: [2, 5], omit: [1, 4] });
  const edited = reviewedSmartPlan(p, { cuts: [3, 3], omit: [4] }, 6);
  eq(edited.groups, [[0, 1, 2], [3, 5]]);
  eq(smartPartNames("packet.pdf", edited), ["Part One.pdf", "packet-4-6.pdf"]);
  eq(reviewedSmartPlan(p, { cuts: [6], omit: [] }, 6), null);
  eq(reviewedSmartPlan(p, { cuts: [2], omit: [2] }, 6), null);
});
test("a letterhead that changes splits (running headers)", () => {
  const p = smartSplit([sig("ACME LTD", "x"), sig("ACME LTD", "y"), sig("Globex Corp", "z"), sig("Globex Corp", "w")]);
  eq(p.signal, "letterhead");
  eq(p.groups, [[0, 1], [2, 3]]);
});
test("one document with no signal gives nothing", () => {
  eq(smartSplit([sig("Intro text here"), sig("More text here"), sig("Ending text")]), null);
});
test("a scan without text gives nothing, not 'all blank'", () => {
  eq(smartSplit([sig(), sig(), sig()]), null);
});
test("a confirmed blank divider still splits a packet with no text layer", () => {
  eq(smartSplit([sig(), blank, sig()])?.groups, [[0], [2]]);
  eq(smartSplit([sig(), blank, sig()], { keepSeparators: true })?.groups, [[0, 1], [2]]);
});
test("split filename lists preserve Unicode and number exact or case-equivalent duplicates", () => {
  const defaults = ["packet-1-2.pdf", "packet-3-4.pdf", "packet-5-6.pdf"];
  eq(reviewPartNames(defaults, "Client/One\nCLIENT ONE.PDF\n委托.pdf"), {
    names: ["Client One.pdf", "CLIENT ONE (2).pdf", "委托.pdf"], supplied: 3,
  });
  eq(reviewPartNames(defaults, "One\nTwo").error, "count");
  eq(reviewPartNames(defaults, "One\n...\nThree").error, "invalid");
  eq(smartPartNames("packet.pdf", { signal: "separator", groups: [[0], [2]], names: [undefined, "packet-1"], separators: [1] }),
    ["packet-1.pdf", "packet-1 (2).pdf"]);
});
test("number beats letterhead when both change", () => {
  const p = smartSplit([sig("ACME LTD", "Invoice INV-1"), sig("ACME LTD"), sig("ACME LTD", "Invoice INV-2")]);
  eq(p.signal, "number");
});

test("the smart preview converts to exact editable ranges, never fills a gap", () => {
  eq(editableSmartRanges([[0, 1, 2], [4]]), "1-3, 5");
  eq(editableSmartRanges([[0, 2], [4]]), null);
});

// ── Printed order
const at = (text, where) => ({ text, top: where === "top" ? 0.02 : 0.93, bottom: where === "top" ? 0.05 : 0.96 });
const page = (...lines) => ({ lines });
test("numbers read from the bottom of each page", () => {
  const r = printedNumbers([page(at("Body", "top"), at("3", "bottom")), page(at("- 1 -", "bottom")), page(at("Page 2 of 3", "bottom"))]);
  eq(r.numbers, [3, 1, 2]);
  eq(r.edge, "bottom");
});
test("footer text with the number on the end", () => {
  const r = printedNumbers([page(at("Annual report | 2", "bottom")), page(at("Annual report | 1", "bottom")), page(at("Annual report | 3", "bottom"))]);
  eq(r.numbers, [2, 1, 3]);
});
test("a year in the footer is not a page number; no consistent place gives none", () => {
  const r = printedNumbers([page(at("Acme 2026", "bottom")), page(at("Acme 2026", "bottom")), page(at("Acme 2026", "bottom"))]);
  eq(r.numbers, [null, null, null]);
});
test("numbers at the top work as well", () => {
  const r = printedNumbers([page(at("2", "top")), page(at("1", "top")), page(at("3", "top"))]);
  eq(r.numbers, [2, 1, 3]);
  eq(r.edge, "top");
});
test("sorting puts shuffled pages in order and says what is missing or doubled", () => {
  const p = orderPlan([4, 1, 2, 2, 7]);
  eq(p.order, [1, 2, 3, 0, 4]);
  eq(p.missing, [3, 5, 6]);
  eq(p.duplicates, [{ n: 2, pages: [2, 3] }]);
  eq(p.changed, true);
});
test("a page without a number stays after the page before it", () => {
  const p = orderPlan([3, null, 1, 2]);
  eq(p.order, [2, 3, 0, 1]);
  eq(p.unread, [1]);
});
test("an unnumbered cover stays first", () => {
  eq(orderPlan([null, 2, 1]).order, [0, 2, 1]);
});
test("already in order is unchanged", () => eq(orderPlan([1, 2, 3]).changed, false));
test("number runs", () => eq(numberRuns([3, 5, 6, 7, 9]), "3, 5-7, 9"));

// ── Repeated pages
const grid = (seed) => {
  const g = new Uint8Array(GRID_W * GRID_H).fill(255);
  for (let i = 0; i < 400; i++) g[(seed * 977 + i * 131) % g.length] = 0;
  for (let y = 20; y < 40; y++) for (let x = 10 + seed * 7; x < 60 + seed * 7; x++) g[y * GRID_W + x] = 30;
  return g;
};
test("an identical page in another file is found, a different one is not", () => {
  const found = findRepeats([
    { ref: { file: 0, page: 0 }, grid: grid(1) }, { ref: { file: 0, page: 1 }, grid: grid(2) },
    { ref: { file: 1, page: 0 }, grid: grid(3) }, { ref: { file: 1, page: 1 }, grid: grid(2) },
  ]);
  eq(found, [{ page: { file: 1, page: 1 }, of: { file: 0, page: 1 } }]);
});
test("a page with one digit changed is not a repeat", () => {
  const a = grid(1), b = grid(1);
  for (let y = 100; y < 112; y++) for (let x = 50; x < 58; x++) b[y * GRID_W + x] = 0;
  eq(findRepeats([{ ref: { file: 0, page: 0 }, grid: a }, { ref: { file: 1, page: 0 }, grid: b }]), []);
});
test("blank pages never count as repeats", () => {
  const blank = new Uint8Array(GRID_W * GRID_H).fill(255);
  eq(isFlat(blank), true);
  eq(findRepeats([{ ref: { file: 0, page: 0 }, grid: blank }, { ref: { file: 1, page: 0 }, grid: blank }]), []);
});
test("dropping repeats writes one line per file and keeps an all-repeat file whole", () => {
  const r = linesWithout([3, 2, 1], [null, null, null], [{ file: 0, page: 1 }, { file: 1, page: 0 }, { file: 1, page: 1 }, { file: 2, page: 0 }]);
  eq(r.lines, ["1, 3", "", ""]);
  eq(r.whole, [1, 2]);
});
test("dropping from an existing page line keeps its order", () => {
  eq(linesWithout([6], [[4, 5, 0, 1]], [{ file: 0, page: 5 }]).lines, ["5, 1-2"]);
});

// ── Real files
const make = async (name, pages) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = doc.addPage([595, 842]);
    lines.forEach((t, i) => page.drawText(t, { x: 60, y: 780 - i * 24, size: 14, font }));
  }
  doc.setTitle(name);
  return new File([await doc.save()], name, { type: "application/pdf" });
};
const textOf = async (blob, n) => {
  const pdf = await openPdf(new Uint8Array(await blob.arrayBuffer()));
  const out = [];
  for (let i = 1; i <= (n ?? pdf.numPages); i++) out.push((await (await pdf.getPage(i)).getTextContent()).items.map((x) => x.str).join(" "));
  return out;
};

await test("merge with a contents page: one page in front, each file listed with its page, linked", async () => {
  const a = await make("alpha.pdf", [["A1"], ["A2"]]);
  const b = await make("beta.pdf", [["B1"]]);
  const [out] = await merge([a, b], { bookmarks: true, contents: "names", contentsTitle: "Contents" });
  const doc = await PDFDocument.load(await out.blob.arrayBuffer());
  eq(doc.getPageCount(), 4);
  const text = (await textOf(out.blob, 1))[0];
  if (!/Contents/.test(text) || !/alpha/.test(text) || !/beta/.test(text)) throw new Error(`contents text: ${text}`);
  if (!/\b2\b/.test(text) || !/\b4\b/.test(text)) throw new Error(`page numbers missing in: ${text}`);
  const annots = doc.getPage(0).node.Annots();
  eq(annots?.size(), 2);
  // The second link points at the fourth page (beta), the first at the second.
  const dest = (i) => annots.lookup(i, PDFDict).lookup(PDFName.of("Dest"), PDFArray).get(0);
  eq(dest(0) === doc.getPage(1).ref, true);
  eq(dest(1) === doc.getPage(3).ref, true);
  // The bookmarks moved with the pages.
  const outlines = doc.catalog.lookup(PDFName.of("Outlines"), PDFDict);
  const first = outlines.lookup(PDFName.of("First"), PDFDict);
  eq(first.lookup(PDFName.of("Dest"), PDFArray).get(0) === doc.getPage(1).ref, true);
});

await test("a long list runs over to more contents pages (31 rows, then 34 a page)", async () => {
  const files = [];
  for (let i = 0; i < 70; i++) files.push(await make(`file-${i}.pdf`, [[`P${i}`]]));
  const [out] = await merge(files, { contents: "names" });
  const doc = await PDFDocument.load(await out.blob.arrayBuffer());
  eq(doc.getPageCount(), 70 + 3);
});

await test("split by where the document changes: invoices numbered 1042, 1043", async () => {
  const f = await make("scan.pdf", [["Acme", "Invoice No: INV-1042"], ["items continue"], ["Acme", "Invoice No: INV-1043"], ["Acme", "Invoice No: INV-1044"], ["terms"]]);
  const parts = await split(f, { splitMode: "smart", ranges: "", every: 1, mergeRanges: false });
  eq(parts.length, 3);
  eq(parts.map((p) => p.name).join("|"), "Invoice INV-1042.pdf|Invoice INV-1043.pdf|Invoice INV-1044.pdf");
  eq((await PDFDocument.load(await parts[0].blob.arrayBuffer())).getPageCount(), 2);
});

await test("smart split keeps image and vector-only pages while dropping a true blank", async () => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage().drawText("First document", { font, x: 40, y: 600 });
  const png = await pdf.embedPng(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", "base64"));
  pdf.addPage().drawImage(png, { x: 40, y: 550, width: 50, height: 50 });
  pdf.addPage().drawRectangle({ x: 40, y: 550, width: 50, height: 50, color: rgb(0, 0, 1) });
  pdf.addPage();
  pdf.addPage().drawText("Second document", { font, x: 40, y: 600 });
  const file = new File([await pdf.save()], "mixed.pdf", { type: "application/pdf" });
  const sigs = await readSignatures(file);
  eq(sigs.map((s) => s.blank === true), [false, false, false, true, false]);
  eq(smartSplit(sigs)?.groups, [[0, 1, 2], [4]]);
  const parts = await split(file, { splitMode: "smart" });
  const counts = await Promise.all(parts.map(async (part) => (await PDFDocument.load(await part.blob.arrayBuffer())).getPageCount()));
  eq(counts, [3, 1]);
});
await test("smart split with nothing to go on says so", async () => {
  const f = await make("one.pdf", [["Just some prose here"], ["More prose here"]]);
  let code = "";
  try { await split(f, { splitMode: "smart", ranges: "", every: 1, mergeRanges: false }); } catch (e) { code = e.code; }
  eq(code, "no_boundary");
});

console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
