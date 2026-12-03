// Markdown to PDF: inline bold, italic, code, strikethrough and links.
import { PDFDocument, PDFName, PDFDict } from "pdf-lib";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadLib, openPdf, check, eq, vendorDir } from "./lib/load.mjs";

const results = { failed: 0 };
const test = check(results);
const ok = (c, what) => { if (!c) throw new Error(what); };
// The bundled fonts come from /vendor, read from disk here.
globalThis.fetch = async (url) => {
  const m = String(url).match(/^\/vendor\/[^/]+\/((?:pdfa-)?fonts\/.+)$/);
  if (m) return new Response(readFileSync(join(vendorDir, m[1])));
  throw new Error(`network: ${url}`);
};
const { parseMarkdown, inlineSpans, typeset, PAPER } = await loadLib("kit/lib/typeset");
const style = (x) => `${x.b ? "b" : ""}${x.i ? "i" : ""}${x.code ? "c" : ""}${x.s ? "s" : ""}${x.href ? `@${x.href}` : ""}`;
const show = (spans) => spans.map((x) => `${x.text}${style(x) ? `[${style(x)}]` : ""}`).join("|");

await test("inline Markdown becomes styled pieces", () => {
  eq(show(inlineSpans("a **bold** and *it* or _it_ with `x = 1`")), "a |bold[b]| and |it[i]| or |it[i]| with |x = 1[c]", "basic");
  eq(show(inlineSpans("see [the site](https://example.com \"t\") now")), "see |the site[@https://example.com]| now", "link");
  eq(show(inlineSpans("[**bold link**](https://a.b)")), "bold link[b@https://a.b]", "styled link");
  eq(show(inlineSpans("go to https://x.io/a_b_c. Then")), "go to |https://x.io/a_b_c[@https://x.io/a_b_c]|. Then", "bare URL");
  eq(show(inlineSpans("[local](notes.md) and ~~old~~")), "local and |old[s]", "relative link stays text; strike");
  eq(show(inlineSpans("***both*** snake_case_name 2*3*4 \\*not\\*")), "both[bi]| snake_case_name 2|3[i]|4 *not*", "edge cases");
  eq(show(inlineSpans("![logo](a.png) &amp; <b>x</b>")), "[logo] & x", "image, entity, tag");
});

await test("a paragraph with styles: bold font, link annotation, text without markers", async () => {
  const doc = await PDFDocument.create();
  const blocks = parseMarkdown("# Title with `code`\n\nSome **bold words** and *italic* text with [a link](https://example.com/page) and ~~gone~~.\n\n- item with **bold**\n");
  eq(blocks[1].text, "Some bold words and italic text with a link and gone.", "plain text");
  const n = await typeset(doc, blocks, { size: PAPER.a4, margin: 60, font: "arimo", fontSize: 11, lineHeight: 1.5, pageNumbers: false });
  eq(n, 1, "pages");
  const bytes = await doc.save();
  const back = await PDFDocument.load(bytes);
  const annots = back.getPage(0).node.Annots();
  eq(annots?.size() ?? 0, 1, "link annotations");
  const a = annots.lookup(0, PDFDict).lookup(PDFName.of("A"), PDFDict);
  eq(a.lookup(PDFName.of("URI")).decodeText(), "https://example.com/page", "URI");
  const fonts = back.getPage(0).node.Resources().lookup(PDFName.of("Font"), PDFDict);
  const names = fonts.keys().map((k) => fonts.lookup(k, PDFDict).lookup(PDFName.of("BaseFont")).toString());
  ok(names.some((x) => /Arimo.*Bold/i.test(x)), `bold face: ${names}`);
  ok(names.some((x) => /Cousine/i.test(x)), `code face: ${names}`);
  const pdf = await openPdf(bytes);
  const text = (await (await pdf.getPage(1)).getTextContent()).items.map((i) => i.str).join("");
  ok(text.includes("bold words") && text.includes("a link") && !/[*`~\[\]]/.test(text), `text: ${text}`);
});

await test("a long styled paragraph wraps within the margins", async () => {
  const doc = await PDFDocument.create();
  const md = Array.from({ length: 40 }, (_, i) => (i % 3 ? `word${i}` : `**strong${i}**`)).join(" ") + " " + "x".repeat(200);
  await typeset(doc, parseMarkdown(md), { size: PAPER.a5, margin: 40, font: "tinos", fontSize: 11, lineHeight: 1.5, pageNumbers: false });
  const pdf = await openPdf(await doc.save());
  const items = (await (await pdf.getPage(1)).getTextContent()).items.filter((i) => i.str.trim());
  const right = Math.max(...items.map((i) => i.transform[4] + i.width));
  ok(right <= PAPER.a5[0] - 40 + 1, `runs to ${right}`);
  ok(new Set(items.map((i) => Math.round(i.transform[5]))).size >= 4, "several lines");
});

console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);
