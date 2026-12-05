// Batch 12a: style hints (Text Analyzer), screenshot contrast audit (Contrast
// Checker) and print preflight (PDF Inspector), on their pure engines.
//
//   node tests/kit-12a.mjs
import { PDFDocument, StandardFonts, PDFName } from "pdf-lib";
import { loadLib, check, eq } from "./lib/load.mjs";

const { findHints, countHints, hintHtml } = await loadLib("kit/lib/stylehints");
const { measureBox, audit } = await loadLib("kit/lib/contrastaudit");
const { inspectPrint, judge, overall } = await loadLib("kit/lib/preflight");
globalThis.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
const { openPdf, pdfjs } = await loadLib("pdf/common");
const results = { failed: 0 };
const test = check(results);

await test("style hints find passive voice, adverbs, weak words and long sentences", () => {
  const text = "The ball was thrown by the boy. He ran quickly. It is very good. " + "word ".repeat(21).trim() + ".";
  const c = countHints(findHints(text));
  eq(c.passive, 1, "passive"); eq(c.adverb, 1, "adverb"); eq(c.weak, 1, "weak"); eq(c.vhard, 1, "very hard sentence");
  eq(countHints(findHints("My family is early and only lovely.")).adverb, 0, "-ly words that are not adverbs");
});

await test("hint html escapes the text and marks the spans", () => {
  const text = "Tom <b>ran</b> quickly.";
  const html = hintHtml(text, findHints(text));
  eq(html.includes("&lt;b&gt;ran&lt;/b&gt;"), true, "escaped");
  eq(/<mark class="adverb">quickly<\/mark>/.test(html), true, "adverb marked");
});

const solid = (w, h, bg, fg, strokes) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([...bg, 255], i * 4);
  for (const [x0, y0, x1, y1] of strokes) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set([...fg, 255], (y * w + x) * 4);
  return { width: w, height: h, data };
};
const bars = [[4, 8, 8, 24], [14, 8, 18, 24], [24, 8, 28, 24], [34, 8, 38, 24]];

await test("contrast audit measures text and background from pixels", () => {
  const grey = solid(60, 32, [255, 255, 255], [190, 190, 190], bars);
  const m = measureBox(grey, { x: 0, y: 0, w: 60, h: 32 });
  eq(m.bg.r, 255, "background"); eq(Math.round(m.fg.r), 190, "text colour"); eq(m.ratio > 1.5 && m.ratio < 1.9, true, "ratio about 1.7");
  const [f] = audit(grey, [{ text: "light grey", box: { x: 0, y: 0, w: 60, h: 32 } }]);
  eq(f.pass, false, "fails 4.5:1"); eq(f.need, 4.5, "normal text target");
  eq(audit(grey, [{ text: "big", box: { x: 0, y: 0, w: 60, h: 32 } }], 30)[0].need, 3, "large text target");
  const black = solid(60, 32, [255, 255, 255], [0, 0, 0], bars);
  eq(audit(black, [{ text: "ok", box: { x: 0, y: 0, w: 60, h: 32 } }])[0].pass, true, "black on white passes");
  eq(measureBox(solid(60, 32, [200, 200, 200], [200, 200, 200], []), { x: 0, y: 0, w: 60, h: 32 }), null, "flat box has no text");
});

await test("preflight reads boxes, picture dpi, colour, fonts and transparency", async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([226.77, 226.77]); // 80 mm with 3 mm bleed around a 74 mm trim
  page.node.set(PDFName.of("TrimBox"), doc.context.obj([8.5, 8.5, 218.27, 218.27]));
  const img = await doc.embedPng(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
  page.drawImage(img, { x: 0, y: 0, width: 200, height: 200 }); // 1 px over 200 pt: far below 300 dpi
  page.drawText("hi", { x: 20, y: 20, font: await doc.embedFont(StandardFonts.Helvetica) });
  page.drawRectangle({ x: 10, y: 10, width: 20, height: 20, opacity: 0.5 });
  const bytes = await doc.save();
  const pj = await openPdf(bytes), { OPS } = await pdfjs();
  const facts = await inspectPrint(bytes, await PDFDocument.load(bytes), pj, OPS);
  eq(facts.pages[0].trim, true, "trim box seen");
  eq(Math.round((facts.pages[0].bleedPt / 72) * 25.4 * 10) / 10, 3, "bleed 3 mm");
  eq(facts.placed.length, 1, "one placed picture");
  eq(Math.round(facts.placed[0].dpi[0]), Math.round(72 / 200), "dpi of a 1 px picture over 200 pt");
  eq(facts.colours.RGB, 1, "RGB picture");
  eq(facts.fontsLoose.join(), "Helvetica", "standard font is not embedded");
  eq(facts.transparency.alpha, 1, "opacity found");
  const say = (s, v = {}) => s.replace(/\{(\w+)(?:\|[^}]*)?\}/g, (_, k) => v[k] ?? "");
  const checks = judge(facts, { minDpi: 300, bleedMm: 3, needCmyk: false }, say);
  const by = Object.fromEntries(checks.map((c) => [c.name, c.verdict]));
  eq(by["Bleed"], "pass", "bleed passes"); eq(by["Image resolution"], "fail", "dpi fails"); eq(by["Fonts"], "fail", "fonts fail"); eq(by["Picture colour"], "warn", "RGB warns");
  eq(overall(checks), "fail", "overall fails");
  eq(judge(facts, { minDpi: 300, bleedMm: 5, needCmyk: false }, say).find((c) => c.name === "Bleed").verdict, "fail", "5 mm bleed fails");
});

console.log(results.failed ? `${results.failed} failed` : "all passed");
process.exit(results.failed ? 1 : 0);
