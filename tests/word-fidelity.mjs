// PDF → Word: the PDF's own TrueType fonts travel in the DOCX, and the result
// carries a fidelity report read back from the DOCX. Also the pure scoring
// pieces (word overlap, weights, font licence bits, ink maps).
//
//   node tests/word-fidelity.mjs
import { PDFDocument, StandardFonts } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import JSZip from "jszip";
import { load, check, nodeCanvas, vendorDir } from "./lib/load.mjs";

globalThis.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
nodeCanvas();
const { pdfToWord } = await load("convert");
const { overlap, wordsOf, fidelity, sfntInfo, inkGrid, inkLikeness, docxFacts } = await load("wordfidelity");
const results = { failed: 0 };
const test = check(results);
const ok = (cond, what) => { if (!cond) throw new Error(what); };

await test("words: punctuation and case do not matter; overlap is 1 for the same words", () => {
  ok(wordsOf("Hello, World! 2024").join() === "hello,world,2024", "split");
  ok(overlap(wordsOf("The quick fox"), wordsOf("the QUICK fox.")) === 1, "same words");
  ok(overlap(wordsOf("a b c d"), wordsOf("a b")) > 0.6 && overlap(wordsOf("a b c d"), wordsOf("a b")) < 0.7, "half lost");
});

await test("fidelity: a part neither side has leaves the weights", () => {
  ok(fidelity({ text: 1, pictures: [0, 0], tables: [0, 0], fontsKept: 0, fontsTotal: 0 }) === 100, "text only");
  ok(fidelity({ text: 1, pictures: [1, 2], tables: [0, 0], fontsKept: 1, fontsTotal: 1 }) === Math.round(((0.5 + 0.2 + 0.075) / 0.85) * 100), "picture half lost");
  ok(fidelity({ text: 0.5, pictures: [0, 0], tables: [0, 0], fontsKept: 1, fontsTotal: 2 }) === Math.round(((0.25 + 0.1) / 0.7) * 100), "text and fonts");
});

await test("sfntInfo: TrueType yes, CFF no, a restricted licence not allowed", () => {
  const sfnt = (tag, fsType) => {
    const b = new Uint8Array(12 + 32 + 12);
    const v = new DataView(b.buffer);
    v.setUint32(0, tag);
    v.setUint16(4, 2);
    [["glyf", 0], ["OS/2", 44]].forEach(([n, off], i) => {
      [...n].forEach((c, k) => (b[12 + i * 16 + k] = c.charCodeAt(0)));
      v.setUint32(12 + i * 16 + 8, off);
    });
    v.setUint16(44 + 8, fsType);
    return b;
  };
  ok(JSON.stringify(sfntInfo(sfnt(0x00010000, 0))) === '{"truetype":true,"allowed":true}', "installable");
  ok(sfntInfo(sfnt(0x00010000, 2)).allowed === false, "restricted");
  ok(sfntInfo(sfnt(0x4f54544f, 0)).truetype === false, "OpenType CFF");
});

await test("ink maps: the same page is alike, a moved block is not", () => {
  const page = (x0) => {
    const w = 100, h = 140, d = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let y = 20; y < 40; y++) for (let x = x0; x < x0 + 40; x++) d.set([0, 0, 0, 255], (y * w + x) * 4);
    return inkGrid(d, w, h);
  };
  ok(inkLikeness(page(10), page(10)) === 1, "same");
  ok(inkLikeness(page(10), page(55)) < 0.2, "moved");
  ok(inkLikeness(inkGrid(new Uint8ClampedArray(100 * 140 * 4).fill(255), 100, 140), inkGrid(new Uint8ClampedArray(100 * 140 * 4).fill(255), 100, 140)) === 1, "two blank pages");
});

await test("docxFacts reads text, pictures and tables out of the XML", () => {
  const f = docxFacts(['<w:p><w:r><w:t xml:space="preserve">A &amp; B</w:t></w:r></w:p><w:tbl></w:tbl><pic:pic xmlns:pic="x"></pic:pic>']);
  ok(f.text.trim() === "A & B" && f.tables === 1 && f.pictures === 1, JSON.stringify(f));
});

// A real PDF: Tinos embedded as a subset (not a family Word has everywhere) plus Helvetica (which it has).
const doc = await PDFDocument.create();
doc.registerFontkit(fontkit);
const tinos = await doc.embedFont(readFileSync(join(vendorDir, "pdfa-fonts", "tinos-latin-400-normal.woff")), { subset: true });
const helv = await doc.embedFont(StandardFonts.Helvetica);
const page = doc.addPage([612, 792]);
page.drawText("Quarterly revenue rose in the north", { x: 72, y: 700, size: 16, font: tinos });
page.drawText("and fell slightly in the south region", { x: 72, y: 676, size: 16, font: tinos });
page.drawText("Prepared by finance for the board", { x: 72, y: 640, size: 12, font: helv });
const pdf = new File([await doc.save()], "report.pdf", { type: "application/pdf" });

await test("the DOCX embeds the PDF's own font and reports a high fidelity", async () => {
  const [out] = await pdfToWord(pdf, { wordMode: "editable" });
  const zip = await JSZip.loadAsync(await out.blob.arrayBuffer());
  const names = Object.keys(zip.files);
  const odttf = names.filter((n) => /^word\/fonts\/.*\.odttf$/.test(n));
  ok(odttf.length >= 1, `an embedded font file: ${names.join(", ")}`);
  const table = await zip.files["word/fontTable.xml"].async("string");
  ok(/w:name="Tinos"/.test(table) && /embedRegular/.test(table), `fontTable names Tinos and embeds it: ${table.slice(0, 300)}`);
  const r = out.report;
  ok(r?.kind === "word", "a word report");
  ok(r.fonts.embedded.includes("Tinos") && r.fonts.system.includes("Arial"), `fonts: ${JSON.stringify(r.fonts)}`);
  ok(r.text >= 95, `words kept ${r.text}`);
  ok(r.score >= 90, `score ${r.score}`);
  console.log(`      score ${r.score}, words ${r.text}%, fonts ${JSON.stringify(r.fonts)}, font bytes ${(await zip.files[odttf[0]].async("uint8array")).length}`);
});

await test("exact mode (pages as pictures) has no fidelity report and no fonts", async () => {
  const [out] = await pdfToWord(pdf, { wordMode: "exact" });
  ok(!out.report, "no report");
  const zip = await JSZip.loadAsync(await out.blob.arrayBuffer());
  ok(!Object.keys(zip.files).some((n) => n.includes("fonts/")), "no fonts");
});

process.exit(results.failed ? 1 : 0);
