// The PDF editor's test corpus (tests/pdfedit/*, tests/e2e/pdf-editor.mjs): real kinds of PDF,
// made on the fly so nothing binary is committed.
//   report     Chrome "Word-style" report: subset TrueType (Identity-H CID) fonts, justified text,
//              a list, a table, a photo, a vector chart, a link and bookmarks
//   paper      two-column paper in STIX (CFF, Identity-H) with ligatures and kerning
//   type1      LaTeX-style: an embedded Type 1 font, a Differences encoding with an fi ligature,
//              no ToUnicode, words spaced by TJ gaps (no space glyphs), kerning in TJ
//   form       text fields, a checkbox and a dropdown beside text, a link and an outline
//   scanned    a scanned page (tests/fixtures/scanned.pdf)
//   rotated    a page with /Rotate 90 and a page with text turned 30 degrees
//   columns    three-column newsletter (Chrome)
//   rtlcjk     Hebrew, Arabic and Chinese lines (Chrome)
//   shapes     Helvetica (not embedded), a photo, rectangles, an ellipse, an SVG path, lines
//   type3      a Type 3 font drawn by procedures
//   locked     shapes.pdf encrypted with an owner password only (opens without one)
//   big        200 pages of text and shapes
//
//   node tests/pdfedit/corpus.mjs <dir>     writes them all
import { PDFDocument, PDFName, PDFString, PDFNumber, PDFArray, PDFDict, StandardFonts, rgb, degrees, PDFHexString } from "pdf-lib";
import { Font, FontNames } from "@pdf-lib/standard-fonts";
import pw from "playwright-core";
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const fixture = (f) => join(root, "tests/fixtures", f);
const chromePath = () => [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", pw.chromium.executablePath()].find((p) => p && existsSync(p));

export const PARA = {
  report: "Quarterly revenue rose in every region, led by strong demand for the new subscription plans and a steady rise in renewals from existing customers. Costs stayed flat while the team grew, and the margin reached its highest level since the company was founded.",
  type1: "The first finding is that efficient filing of official forms reduces waiting time for everyone involved in the office.",
};

const PHOTO = () => pathToFileURL(fixture("images/motion.jpg")).href;
const STIX = "/System/Library/Fonts/Supplemental/STIXGeneral.otf";

function reportHtml() {
  const bars = [40, 65, 52, 80].map((h, i) => `<rect x="${20 + i * 50}" y="${100 - h}" width="34" height="${h}" fill="${["#1F2B4D", "#F7941D", "#4E5466", "#A85A00"][i]}"/>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Annual report</title><style>
  @page { size: A4; margin: 22mm 20mm; }
  body { font-family: Georgia, serif; font-size: 11pt; line-height: 1.45; color: #1a1a1a; }
  h1 { font-family: Arial, sans-serif; font-size: 22pt; margin: 0 0 6pt; color: #1F2B4D; }
  h2 { font-family: Arial, sans-serif; font-size: 14pt; margin: 14pt 0 4pt; }
  p { text-align: justify; margin: 0 0 8pt; }
  table { border-collapse: collapse; font-family: Arial, sans-serif; font-size: 10pt; margin: 6pt 0; }
  td, th { border: 1px solid #999; padding: 3pt 8pt; }
  .pb { break-before: page; }
  </style></head><body>
  <h1>Annual report 2026</h1>
  <h2>Summary</h2>
  <p id="p1">${PARA.report}</p>
  <p>Our <a href="https://example.com/results">detailed results</a> are online. The board approved a dividend of four cents per share, payable in March to holders on record at the end of February.</p>
  <h2>Highlights</h2>
  <ul><li>Revenue up 18 percent</li><li>Two new offices opened</li><li>Customer satisfaction at 94 percent</li></ul>
  <table><tr><th>Region</th><th>Revenue</th><th>Growth</th></tr><tr><td>North</td><td>4.2 m</td><td>12%</td></tr><tr><td>South</td><td>3.1 m</td><td>21%</td></tr></table>
  <svg width="240" height="110" viewBox="0 0 240 110">${bars}<line x1="10" y1="100" x2="230" y2="100" stroke="#333" stroke-width="1.5"/></svg>
  <img src="${PHOTO()}" style="width:180px;height:110px;object-fit:cover;display:block;margin-top:6pt">
  <h2 class="pb">Outlook</h2>
  <p>Next year we expect steady growth, with the new plans reaching more small businesses and the support team answering most questions within the hour.</p>
  </body></html>`;
}

function paperHtml() {
  const para = (n) => `The coefficient of efficiency was affected by the official flow of traffic; we find that fine filters offer a fluent fit at first. Section ${n} discusses how this differs from the effect described before, and why the office staff found it difficult.`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  @font-face { font-family: STIXLocal; src: url("${pathToFileURL(STIX).href}"); }
  @page { size: Letter; margin: 18mm 16mm; }
  body { font-family: STIXLocal, serif; font-size: 10pt; line-height: 1.3; font-kerning: normal; font-variant-ligatures: common-ligatures; }
  h1 { text-align: center; font-size: 17pt; font-weight: normal; margin: 0 0 4pt; }
  .au { text-align: center; font-style: italic; margin-bottom: 12pt; }
  .cols { column-count: 2; column-gap: 8mm; text-align: justify; hyphens: none; }
  h2 { font-size: 11pt; margin: 6pt 0 3pt; }
  p { margin: 0 0 6pt; text-indent: 1.2em; }
  </style></head><body><h1>On the Efficiency of Official Filing</h1><div class="au">A. Author and B. Writer</div>
  <div class="cols"><h2>1 Introduction</h2>${[1, 2, 3, 4, 5, 6].map((n) => `<p>${para(n)}</p>`).join("")}<h2>2 Method</h2>${[7, 8, 9].map((n) => `<p>${para(n)}</p>`).join("")}</div></body></html>`;
}

function columnsHtml() {
  const story = (i) => `<h3>Story ${i}</h3><p>The town council met on Tuesday to discuss the new library, the bus routes and the summer market. Residents asked for longer opening hours and more benches in the park near the river.</p>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page { size: A4; margin: 15mm; } body { font-family: Helvetica, Arial, sans-serif; font-size: 9.5pt; } .c { column-count: 3; column-gap: 6mm; } h1 { font-size: 26pt; margin: 0 0 8pt; border-bottom: 2px solid #1F2B4D; } h3 { margin: 4pt 0 2pt; }</style></head>
  <body><h1>The Riverside Times</h1><div class="c">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(story).join("")}</div></body></html>`;
}

function rtlCjkHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page { size: A5; margin: 15mm; } body { font-size: 14pt; } .r { direction: rtl; text-align: right; }</style></head><body>
  <p>English line for reference.</p>
  <p class="r" lang="he">שלום עולם, זהו מסמך לדוגמה.</p>
  <p class="r" lang="ar">مرحبا بالعالم، هذا مستند تجريبي.</p>
  <p lang="zh">你好世界，这是一个示例文件。</p>
  <p lang="ja">こんにちは、これはサンプルです。</p>
  </body></html>`;
}

async function chromePdfs(dir) {
  const browser = await pw.chromium.launch({ executablePath: chromePath() });
  try {
    const page = await browser.newPage();
    const make = async (name, html, opts = {}) => {
      const f = join(dir, `${name}.html`);
      writeFileSync(f, html);
      await page.goto(pathToFileURL(f).href, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      writeFileSync(join(dir, `${name}.pdf`), await page.pdf({ preferCSSPageSize: true, printBackground: true, outline: true, tagged: true, ...opts }));
    };
    await make("report", reportHtml());
    await make("paper", paperHtml());
    await make("columns", columnsHtml());
    await make("rtlcjk", rtlCjkHtml());
  } finally {
    await browser.close();
  }
}

// Type 1 font (Foxit Serif, a Times clone, from pdf.js) as LaTeX writes them: a Differences
// encoding with the fi ligature at code 2, no ToUnicode, words spaced by TJ gaps.
async function type1Pdf() {
  const doc = await PDFDocument.create();
  // pdf.js's "FoxitSerif.pfb" is a bare CFF font (Type 1C), as many TeX tools embed via FontFile3.
  const program = readFileSync(join(root, "node_modules/pdfjs-dist/standard_fonts/FoxitSerif.pfb"));
  const ctx = doc.context;
  const file = ctx.flateStream(program, { Subtype: "Type1C" });
  const afm = Font.load(FontNames.TimesRoman);
  const widthOfName = (n) => afm.CharMetrics.find((m) => m.N === n)?.WX ?? 0;
  const diffs = { 2: "fi", 3: "fl" };
  const nameOf = (code) => diffs[code] ?? (code >= 32 && code < 127 ? glyphNameAscii(code) : null);
  const widths = [];
  for (let c = 0; c <= 126; c++) widths.push(nameOf(c) ? widthOfName(nameOf(c)) : 0);
  const fd = ctx.obj({ Type: "FontDescriptor", FontName: "ABCDEF+CMR10", Flags: 34, FontBBox: [-168, -218, 1000, 898], ItalicAngle: 0, Ascent: 683, Descent: -217, CapHeight: 662, XHeight: 450, StemV: 84, FontFile3: ctx.register(file) });
  const font = ctx.obj({
    Type: "Font", Subtype: "Type1", BaseFont: "ABCDEF+CMR10", FirstChar: 0, LastChar: 126, Widths: widths,
    Encoding: ctx.obj({ Type: "Encoding", BaseEncoding: "StandardEncoding", Differences: [2, PDFName.of("fi"), PDFName.of("fl")] }),
    FontDescriptor: ctx.register(fd),
  });
  const fontRef = ctx.register(font);
  const page = doc.addPage([612, 792]);
  page.node.setFontDictionary(PDFName.of("F1"), fontRef);
  // Lines of a justified paragraph, LaTeX style.
  const lines = ["The first finding is that efficient filing of", "official forms reduces waiting time for everyone", "involved in the office."];
  const enc = (s) => s.replace(/fi/g, "\x02").replace(/fl/g, "\x03");
  const esc = (s) => s.replace(/[()\\]/g, (c) => "\\" + c).replace(/\x02/g, "\\002").replace(/\x03/g, "\\003");
  const kernPairs = { "Th": -10, "Wa": -80, "ff": 0, "ev": -15, "ry": -15 };
  const tj = (line, justifyTo) => {
    const words = line.split(" ").map(enc);
    const w = (s) => [...s].reduce((a, ch) => a + widths[ch.charCodeAt(0)], 0);
    const natural = words.reduce((a, s) => a + w(s), 0);
    const gap = justifyTo ? (justifyTo - natural) / (words.length - 1) : 333;
    const parts = [];
    words.forEach((word, i) => {
      // kerning inside words
      let cur = "";
      for (let k = 0; k < word.length; k++) {
        cur += word[k];
        const pair = word[k] + (word[k + 1] ?? "");
        if (kernPairs[pair]) { parts.push(`(${esc(cur)})`, String(-kernPairs[pair])); cur = ""; }
      }
      if (cur) parts.push(`(${esc(cur)})`);
      if (i < words.length - 1) parts.push(String(-Math.round(gap)));
    });
    return `[${parts.join("")}] TJ`;
  };
  // justified to the longer line's natural width (in 1/1000 em), with a little stretch
  const naturalOf = (l) => l.split(" ").map(enc).reduce((a, s) => a + [...s].reduce((b, ch) => b + widths[ch.charCodeAt(0)], 0), 0) + 333 * (l.split(" ").length - 1);
  const target = Math.max(naturalOf(lines[0]), naturalOf(lines[1])) + 150;
  const ops = ["BT /F1 12 Tf 1 0 0 1 72 700 Tm 14.5 TL", tj(lines[0], target), `T* ${tj(lines[1], target)}`, `T* ${tj(lines[2])}`, "ET",
    "BT /F1 18 Tf 1 0 0 1 72 740 Tm (Results) Tj ET"];
  page.node.set(PDFName.of("Contents"), ctx.register(ctx.flateStream(ops.join("\n"))));
  return doc.save({ useObjectStreams: false });
}
const ASCII_NAMES = "space exclam quotedbl numbersign dollar percent ampersand quoteright parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore quoteleft a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde".split(" ");
const glyphNameAscii = (c) => ASCII_NAMES[c - 32];

// STIX (CFF outlines) embedded by pdf-lib + fontkit: a CIDFontType0 subset (FontFile3) with
// ligatures from the font's own liga feature, as academic tools write them.
async function cffPdf() {
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const stix = await doc.embedFont(readFileSync(STIX), { subset: true });
  const page = doc.addPage([612, 792]);
  page.drawText("Efficient official filing", { x: 72, y: 720, size: 20, font: stix });
  ["The office staff find that fine filters offer a fluent fit,", "and the efficiency of official traffic flows is affected", "by the difficult first step of each filing."].forEach((l, i) => page.drawText(l, { x: 72, y: 680 - i * 15, size: 12, font: stix }));
  return doc.save();
}

async function formPdf() {
  const doc = await PDFDocument.create();
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  page.drawText("Application form", { x: 72, y: 720, size: 22, font: helv });
  page.drawText("Please fill in your name and choose a plan below.", { x: 72, y: 690, size: 12, font: helv });
  page.drawText("Name", { x: 72, y: 650, size: 11, font: helv });
  page.drawText("Plan", { x: 72, y: 600, size: 11, font: helv });
  const form = doc.getForm();
  const name = form.createTextField("name");
  name.setText("Ada Lovelace");
  name.addToPage(page, { x: 130, y: 640, width: 220, height: 22 });
  const plan = form.createDropdown("plan");
  plan.addOptions(["Basic", "Pro", "Team"]);
  plan.select("Pro");
  plan.addToPage(page, { x: 130, y: 590, width: 120, height: 22 });
  const agree = form.createCheckBox("agree");
  agree.check();
  agree.addToPage(page, { x: 72, y: 550, width: 14, height: 14 });
  page.drawText("I agree to the terms", { x: 92, y: 552, size: 11, font: helv });
  addLink(doc, page, [72, 500, 250, 516], "https://example.com/terms");
  page.drawText("Read the terms online", { x: 72, y: 504, size: 11, font: helv, color: rgb(0.1, 0.2, 0.7) });
  addOutline(doc, [["Application", page]]);
  return doc.save();
}

function addLink(doc, page, rect, uri) {
  const ctx = doc.context;
  const annot = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: rect, Border: [0, 0, 0], A: ctx.obj({ S: "URI", URI: PDFString.of(uri) }) }));
  const annots = page.node.lookup(PDFName.of("Annots"));
  if (annots instanceof PDFArray) annots.push(annot);
  else page.node.set(PDFName.of("Annots"), ctx.obj([annot]));
}
function addOutline(doc, items) {
  const ctx = doc.context;
  const outlines = ctx.obj({ Type: "Outlines" });
  const outRef = ctx.register(outlines);
  const refs = items.map(([title, page]) => ctx.register(ctx.obj({ Title: PDFHexString.fromText(title), Parent: outRef, Dest: [page.ref, PDFName.of("Fit")] })));
  refs.forEach((r, i) => {
    const d = ctx.lookup(r);
    if (i > 0) d.set(PDFName.of("Prev"), refs[i - 1]);
    if (i < refs.length - 1) d.set(PDFName.of("Next"), refs[i + 1]);
  });
  outlines.set(PDFName.of("First"), refs[0]);
  outlines.set(PDFName.of("Last"), refs.at(-1));
  outlines.set(PDFName.of("Count"), PDFNumber.of(refs.length));
  doc.catalog.set(PDFName.of("Outlines"), outRef);
}

async function rotatedPdf() {
  const doc = await PDFDocument.create();
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([612, 792]);
  p1.setRotation(degrees(90));
  p1.drawText("This page is turned a quarter.", { x: 72, y: 700, size: 16, font: helv });
  p1.drawText("Its text reads across the screen once shown upright.", { x: 72, y: 676, size: 12, font: helv });
  const p2 = doc.addPage([612, 792]);
  p2.drawText("Turned thirty degrees", { x: 150, y: 400, size: 20, font: helv, rotate: degrees(30) });
  p2.drawText("Level text below", { x: 72, y: 200, size: 14, font: helv });
  return doc.save();
}

async function shapesPdf() {
  const doc = await PDFDocument.create();
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const photo = await doc.embedJpg(new Uint8Array(readFileSync(fixture("images/motion.jpg"))));
  const p = doc.addPage([612, 792]);
  p.drawText("Shapes and pictures", { x: 72, y: 720, size: 24, font: bold });
  ["Quarterly revenue rose across every region, led by", "strong demand for the new subscription plans and", "a steady rise in renewals from existing customers."].forEach((l, i) => p.drawText(l, { x: 72, y: 680 - i * 16, size: 12, font: helv }));
  p.drawImage(photo, { x: 72, y: 420, width: 200, height: 120 });
  p.drawRectangle({ x: 320, y: 420, width: 160, height: 80, color: rgb(0.12, 0.17, 0.3) });
  p.drawRectangle({ x: 320, y: 300, width: 160, height: 60, color: rgb(0.97, 0.58, 0.11) });
  p.drawEllipse({ x: 150, y: 300, xScale: 60, yScale: 35, color: rgb(0.3, 0.33, 0.4), borderColor: rgb(0, 0, 0), borderWidth: 2 });
  p.drawSvgPath("M 0 0 L 60 -40 L 120 0 Z", { x: 330, y: 250, color: rgb(0.66, 0.35, 0), borderWidth: 0 });
  p.drawLine({ start: { x: 72, y: 200 }, end: { x: 540, y: 200 }, thickness: 2, color: rgb(0.2, 0.2, 0.2) });
  p.drawText("Footnote in small print at the bottom of the page.", { x: 72, y: 100, size: 8, font: helv });
  return doc.save();
}

// A Type 3 font: three glyphs drawn as filled shapes (A a triangle, B a box, C a ring).
async function type3Pdf() {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const procs = {
    A: "600 0 0 0 600 700 d1 0 0 m 300 700 l 600 0 l f",
    B: "600 0 0 0 600 700 d1 50 0 500 700 re f",
    C: "600 0 0 0 600 700 d1 50 0 500 700 re 150 100 300 500 re f*",
    space: "300 0 d0",
  };
  const charProcs = ctx.obj({});
  for (const [n, s] of Object.entries(procs)) charProcs.set(PDFName.of(n), ctx.register(ctx.flateStream(s)));
  const font = ctx.obj({
    Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 600, 700], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], CharProcs: charProcs,
    Encoding: ctx.obj({ Type: "Encoding", Differences: [32, PDFName.of("space"), 65, PDFName.of("A"), PDFName.of("B"), PDFName.of("C")] }),
    FirstChar: 32, LastChar: 67, Widths: [300, ...new Array(32).fill(0), 600, 600, 600], Resources: ctx.obj({}),
  });
  const page = doc.addPage([400, 300]);
  page.node.setFontDictionary(PDFName.of("T3"), ctx.register(font));
  page.node.set(PDFName.of("Contents"), ctx.register(ctx.flateStream("BT /T3 24 Tf 40 200 Td (ABC CAB) Tj ET")));
  return doc.save();
}

async function bigPdf() {
  const doc = await PDFDocument.create();
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let i = 0; i < 200; i++) {
    const p = doc.addPage([612, 792]);
    p.drawText(`Chapter ${i + 1}`, { x: 72, y: 720, size: 20, font: bold });
    for (let l = 0; l < 30; l++) p.drawText(`Line ${l + 1} of page ${i + 1}: the quick brown fox jumps over the lazy dog again and again.`, { x: 72, y: 690 - l * 18, size: 11, font: helv });
    p.drawRectangle({ x: 72, y: 80, width: 468, height: 40, color: rgb(0.95, 0.6, 0.15) });
  }
  return doc.save();
}

async function lockedPdf(shapes) {
  const { load } = await import("../lib/load.mjs");
  const { runQpdf } = await load("qpdf");
  const { output } = await runQpdf(shapes, (i, o) => ["--encrypt", "", "owner-secret", "256", "--modify=none", "--", i, o]);
  return output;
}

export async function makeCorpus(dir, only) {
  mkdirSync(dir, { recursive: true });
  const want = (n) => !only || only.includes(n);
  if (["report", "paper", "columns", "rtlcjk"].some(want)) await chromePdfs(dir);
  const shapes = await shapesPdf();
  const jobs = { type1: type1Pdf, cff: cffPdf, form: formPdf, rotated: rotatedPdf, type3: type3Pdf, big: bigPdf };
  for (const [n, f] of Object.entries(jobs)) if (want(n)) writeFileSync(join(dir, `${n}.pdf`), await f());
  writeFileSync(join(dir, "shapes.pdf"), shapes);
  if (want("locked")) writeFileSync(join(dir, "locked.pdf"), await lockedPdf(shapes));
  copyFileSync(fixture("scanned.pdf"), join(dir, "scanned.pdf"));
  // The report gets a link annotation of ours and bookmarks are Chrome's.
  return Object.fromEntries(["report", "paper", "type1", "cff", "form", "scanned", "rotated", "columns", "rtlcjk", "shapes", "type3", "locked", "big"].map((n) => [n, join(dir, `${n}.pdf`)]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? join(root, "tests/.probe/pdfedit-corpus");
  const files = await makeCorpus(dir);
  for (const [n, f] of Object.entries(files)) console.log(n.padEnd(8), existsSync(f) ? readFileSync(f).length : "missing");
}
// deflateSync kept for fixtures that need raw streams
void deflateSync;
