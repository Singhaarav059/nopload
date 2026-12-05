// OCR's proofread pass: words read with low confidence come back flagged, with where they are,
// and the corrections (a fixed word, a word taken out, a doubtful word confirmed) are written
// into the invisible text layer of the original file.
//
//   node tests/ocr-proof.mjs
import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorker, createScheduler } from "tesseract.js";
import { createCanvas } from "@napi-rs/canvas";
import { root, vendorDir, load, openPdf, check, eq } from "./lib/load.mjs";

const { ocr, engine } = await load("ocr");
const { applyProof, PROOF_BELOW } = await load("ocr-proof");
const { grayPng } = await load("ocrprep");
const results = { failed: 0 };
const test = check(results);
const ok = (c, what) => {
  if (!c) throw new Error(what);
};

const src = await PDFDocument.load(readFileSync(join(root, "tests/fixtures/scanned.pdf")));
const [, stream] = src.context.enumerateIndirectObjects().find(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of("Subtype")) === PDFName.of("Image"));
const rgb = decodePDFRawStream(stream).decode();
const W = 800, H = 1100;
const upright = { w: W, h: H, data: new Uint8Array(W * H).map((_, i) => (rgb[i * 3] * 77 + rgb[i * 3 + 1] * 150 + rgb[i * 3 + 2] * 29) >> 8) };

const scheduler = createScheduler();
const cache = mkdtempSync(join(tmpdir(), "tess-"));
for (let i = 0; i < 2; i++) scheduler.addWorker(await createWorker("eng", undefined, { langPath: join(vendorDir, "tessdata"), cachePath: cache }));
const read = async (image) => (await scheduler.addJob("recognize", Buffer.from(grayPng(image)), {}, { blocks: true })).data;

globalThis.document ??= { createElement: () => createCanvas(1, 1) };
globalThis.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
// The reading as it is, except that "4471" is read with little confidence.
engine.create = async () => ({
  recognise: async (image) => {
    const page = await read(image);
    for (const b of page.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) for (const w of l.words) if (w.text === "4471") w.confidence = 40;
    return page;
  },
  stop: async () => {},
});

const doc = await PDFDocument.create();
const png = await doc.embedPng(grayPng(upright));
doc.addPage([W * 0.75, H * 0.75]).drawImage(png, { x: 0, y: 0, width: W * 0.75, height: H * 0.75 });
const file = new File([await doc.save()], "scan.pdf", { type: "application/pdf" });

const textOf = async (blob) => {
  const page = await (await openPdf(new Uint8Array(await blob.arrayBuffer()))).getPage(1);
  return (await page.getTextContent()).items.map((t) => t.str).join(" ");
};

const [plain] = await ocr(file, { ocrLang: "eng", dpi: "96" });
await test("without proofreading nothing extra comes back", async () => {
  eq(plain.proof, undefined, "no proof");
});

const [out] = await ocr(file, { ocrLang: "eng", dpi: "96", proof: true });
await test("the doubtful word is flagged, where it is, and still in the text", async () => {
  ok(out.proof && out.proof.flagged >= 1, `flagged: ${out.proof?.flagged}`);
  const words = out.proof.pages[0].words;
  const w = words.find((x) => x.text === "4471");
  ok(w && w.conf === 40 && w.on && w.width > 0 && w.height > 0, JSON.stringify(w));
  ok(words.some((x) => x.conf >= PROOF_BELOW), "confident words are listed too");
  ok(/4471/.test(await textOf(out.blob)), "in the text layer");
});

await test("a fixed word replaces the old one in the invisible text", async () => {
  const pages = structuredClone(out.proof.pages);
  pages[0].words.find((x) => x.text === "4471").text = "4472";
  const fixed = await applyProof(out.proof.original, pages);
  const text = await textOf(fixed);
  ok(/4472/.test(text) && !/4471/.test(text), text.slice(0, 120));
  // Everything else the reading found is still there.
  ok(/invoice/i.test(text), "other words kept");
});

await test("a word taken out is gone, and one turned on is added", async () => {
  const pages = structuredClone(out.proof.pages);
  const w = pages[0].words.find((x) => x.text === "4471");
  w.on = false;
  ok(!/4471/.test(await textOf(await applyProof(out.proof.original, pages))), "taken out");
  w.on = true;
  ok(/4471/.test(await textOf(await applyProof(out.proof.original, pages))), "put back");
});

await scheduler.terminate();
console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);
