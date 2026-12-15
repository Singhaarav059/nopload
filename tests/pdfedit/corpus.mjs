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
export function cffFixtureFont() {
  const candidates = [process.env.PDFEDIT_CFF_FONT, "/System/Library/Fonts/Supplemental/STIXGeneral.otf", "/usr/share/fonts/opentype/urw-base35/NimbusRoman-Regular.otf"];
  const font = candidates.find((path) => path && existsSync(path));
  if (!font) throw new Error("The PDF editor corpus needs a CFF OpenType font. Install fonts-urw-base35 or set PDFEDIT_CFF_FONT to a CFF .otf file.");
  return font;
}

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
  @font-face { font-family: STIXLocal; src: url("${pathToFileURL(cffFixtureFont()).href}"); }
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
// A real Type 1 program (FontFile, eexec, Length1/2/3) as old TeX and PostScript tools embed
// them: Foxit Serif's outlines written as Type 1 charstrings, without its precomposed accented
// letters and the euro (so typing them must make or borrow them), StandardEncoding, no ToUnicode.
export async function type1ProgramPdf() {
  const { load } = await import("../lib/load.mjs");
  const cffm = await load("edit/cff");
  const cff = cffm.readCffFont(new Uint8Array(readFileSync(join(root, "node_modules/pdfjs-dist/standard_fonts/FoxitSerif.pfb"))));
  const drop = /^(?:[A-Za-z](?:acute|grave|dieresis|circumflex|tilde|ring|cedilla|caron)|Euro|dotlessi)$/;
  const keep = cff.names.map((n, g) => [n, g]).filter(([n]) => !drop.test(n));
  const num = (v, out) => {
    v = Math.round(v);
    if (v >= -107 && v <= 107) out.push(v + 139);
    else if (v >= 108 && v <= 1131) { v -= 108; out.push((v >> 8) + 247, v & 255); }
    else if (v >= -1131 && v <= -108) { v = -v - 108; out.push((v >> 8) + 251, v & 255); }
    else out.push(255, (v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  };
  const enc = (bytes, r, n) => { const out = []; for (const p of [...Array(n).fill(0), ...bytes]) { const c = p ^ (r >> 8); out.push(c); r = ((c + r) * 52845 + 22719) & 0xffff; } return out; };
  const widths = new Map();
  const charstring = (g) => {
    const { path, width } = cffm.glyphPath(cff, g);
    widths.set(g, Math.round(width));
    const out = [];
    num(0, out); num(width, out); out.push(13);
    // stem hints from the glyph's box (a stem at the bottom and the left edge); halfway through
    // "o", a hint replacement (Subrs 4, through OtherSubrs 3) switches to a stem at the top
    const bb = cffm.pathBox(path);
    if (path.length) { num(Math.round(bb[1]), out); num(20, out); out.push(1); num(Math.round(bb[0]), out); num(30, out); out.push(3); }
    const replaceAt = cff.names[g] === "o" ? Math.floor(path.length / 2) : -1;
    let x = 0, y = 0, open = false;
    for (const [si, s] of path.entries()) {
      if (si === replaceAt) { num(4, out); num(1, out); num(3, out); out.push(12, 16, 12, 17, 10); }
      const r = s.slice(1).map(Math.round);
      if (s[0] === "M") { if (open) out.push(9); num(r[0] - x, out); num(r[1] - y, out); out.push(21); x = r[0]; y = r[1]; open = true; }
      else if (s[0] === "L") { num(r[0] - x, out); num(r[1] - y, out); out.push(5); x = r[0]; y = r[1]; }
      else { num(r[0] - x, out); num(r[1] - y, out); num(r[2] - r[0], out); num(r[3] - r[1], out); num(r[4] - r[2], out); num(r[5] - r[3], out); out.push(8); x = r[4]; y = r[5]; }
    }
    if (open) out.push(9);
    out.push(14);
    return enc(out, 4330, 4);
  };
  const lat = (s) => [...s].map((c) => c.charCodeAt(0));
  const priv = [...lat("dup /Private 8 dict dup begin /RD{string currentfile exch readstring pop}executeonly def /ND{noaccess def}executeonly def /NP{noaccess put}executeonly def /lenIV 4 def /BlueValues [-15 0 662 677 450 460] def /MinFeature{16 16} def /password 5839 def\n")];
  // the standard Subrs 0-3 (flex and hint replacement), and 4: the replacement hints
  const subr = (ops) => { const o = []; for (const v of ops) if (typeof v === "number") num(v, o); else o.push(...v); return enc(o, 4330, 4); };
  const subrs = [subr([3, 0, [12, 16], [12, 17], [12, 17], [12, 33], [11]]), subr([0, 1, [12, 16], [11]]), subr([0, 2, [12, 16], [11]]), subr([[11]]), subr([430, 20, [1], 60, 30, [3], [11]])];
  priv.push(...lat(`/Subrs ${subrs.length} array\n`));
  subrs.forEach((s, i) => priv.push(...lat(`dup ${i} ${s.length} RD `), ...s, ...lat(" NP\n")));
  priv.push(...lat(`2 index /CharStrings ${keep.length} dict dup begin\n`));
  for (const [n, g] of keep) { const cs = charstring(g); priv.push(...lat(`/${n} ${cs.length} RD `), ...cs, ...lat(" ND\n")); }
  priv.push(...lat("end\nend\nreadonly put\nnoaccess put\ndup /FontName get exch definefont pop\nmark currentfile closefile\n"));
  const clear = lat("%!PS-AdobeFont-1.0: FoxitSerifT1 001.000\n12 dict begin\n/FontName /ABCDEF+FoxitSerifT1 def\n/FontType 1 def\n/PaintType 0 def\n/FontMatrix [0.001 0 0 0.001 0 0] readonly def\n/FontBBox {-168 -218 1000 898} readonly def\n/Encoding StandardEncoding def\ncurrentdict end\ncurrentfile eexec\n");
  const body = enc(priv, 55665, 4);
  const trailer = lat(`${"0".repeat(64)}\n`.repeat(8) + "cleartomark\n");
  const program = Uint8Array.from([...clear, ...body, ...trailer]);
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const file = ctx.flateStream(program, { Length1: clear.length, Length2: body.length, Length3: trailer.length });
  const afmW = (name) => widths.get(cff.names.indexOf(name)) ?? 0;
  const ws = [];
  for (let c = 32; c <= 126; c++) ws.push(afmW(glyphNameAscii(c)));
  const fd = ctx.obj({ Type: "FontDescriptor", FontName: "ABCDEF+FoxitSerifT1", Flags: 34, FontBBox: [-168, -218, 1000, 898], ItalicAngle: 0, Ascent: 683, Descent: -217, CapHeight: 662, XHeight: 450, StemV: 84, FontFile: ctx.register(file) });
  const font = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "ABCDEF+FoxitSerifT1", FirstChar: 32, LastChar: 126, Widths: ws, Encoding: "WinAnsiEncoding", FontDescriptor: ctx.register(fd) }));
  const page = doc.addPage([612, 792]);
  page.node.setFontDictionary(PDFName.of("F1"), font);
  const esc = (s) => s.replace(/[()\\]/g, (c) => "\\" + c);
  const lines = ["Old printers wrote their fonts as Type 1 programs,", "with outlines in charstrings behind eexec."];
  const ops = ["BT /F1 13 Tf 1 0 0 1 72 700 Tm 16 TL", ...lines.map((l, i) => `${i ? "T* " : ""}(${esc(l)}) Tj`), "ET", "BT /F1 20 Tf 1 0 0 1 72 740 Tm (Type 1) Tj ET"];
  page.node.set(PDFName.of("Contents"), ctx.register(ctx.flateStream(ops.join("\n"))));
  return doc.save({ useObjectStreams: false });
}

// CJK text the way older Japanese and Chinese tools write it: predefined CMaps (Shift-JIS bytes
// through 90ms-RKSJ-H, UCS-2 through UniGB-UCS2-H), Adobe character collections, CIDToGIDMap
// streams, no ToUnicode; and a vertical page (UniJIS-UCS2-V, W2/DW2) with columns right to left.
// The fonts are Noto Sans JP / SC slices (kana only, a few hanzi): other characters are missing.
export const CJK = {
  jp: ["これはひらがなのみほんです。", "かながきのぶんしょうをかきます。"],
  gb: ["你好，这是我们文", "个国文"],
  vert: ["これはたてがきのみほんです。", "ひだりへすすみます。", "おわり"],
};
// (cmapName "Identity" with `asName`: codes are CIDs, and the font names a CMap no viewer has)
async function cjkFont(doc, family, slice, ordering, cmapName, vertical, asName) {
  const { load } = await import("../lib/load.mjs");
  const { Sfnt, writeSfnt } = await load("edit/sfnt");
  const { predefinedCMap, collectionUnicode, cidOf } = await load("edit/cmap");
  const s = new Sfnt(new Uint8Array(readFileSync(join(root, `node_modules/@fontsource/${family}/files/${family}-${slice}-400-normal.woff`))));
  const ttf = writeSfnt(0x10000, [...s.tables].map(([tag, data]) => ({ tag, data })));
  const cm = cmapName === "Identity" ? { toCid: new Map(), cidRanges: [[0, 0xffff, 0]] } : await predefinedCMap(cmapName);
  const uni = await collectionUnicode(ordering);
  const umap = s.unicodeMap();
  // CID -> glyph through the collection's Unicode values
  const c2g = new Map();
  for (const [cid, u] of uni) { const g = umap.get(u.codePointAt(0)); if (g && [...u].length === 1) c2g.set(cid, g); }
  const maxCid = Math.max(...c2g.keys());
  const map = new Uint8Array((maxCid + 1) * 2);
  const w = [];
  for (const [cid, g] of [...c2g].sort((a, b) => a[0] - b[0])) { map[cid * 2] = g >> 8; map[cid * 2 + 1] = g & 255; w.push(cid, [Math.round((s.advance(g) * 1000) / s.unitsPerEm)]); }
  const ctx = doc.context;
  const name = `ABCDEF+${family.replace(/-/g, "")}${vertical ? "V" : ""}`;
  const fd = ctx.obj({ Type: "FontDescriptor", FontName: name, Flags: 4, FontBBox: [-200, -200, 1200, 1000], ItalicAngle: 0, Ascent: 880, Descent: -120, CapHeight: 730, StemV: 80, FontFile2: ctx.register(ctx.flateStream(ttf, { Length1: ttf.length })) });
  const cid = ctx.obj({
    Type: "Font", Subtype: "CIDFontType2", BaseFont: name, CIDSystemInfo: ctx.obj({ Registry: PDFString.of("Adobe"), Ordering: PDFString.of(ordering), Supplement: 4 }),
    FontDescriptor: ctx.register(fd), DW: 1000, W: ctx.obj(w.map((x) => (Array.isArray(x) ? ctx.obj(x) : PDFNumber.of(x)))), CIDToGIDMap: ctx.register(ctx.flateStream(map)),
    ...(vertical ? { DW2: [880, -1000] } : {}),
  });
  const font = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type0", BaseFont: name, Encoding: asName ?? cmapName, DescendantFonts: [ctx.register(cid)] }));
  // text -> the CMap's codes, as hex
  const inv = new Map();
  for (const [code] of [...cm.toCid]) if (!inv.has(cidOf(cm, code))) inv.set(cidOf(cm, code), code);
  const ident = cmapName === "Identity";
  for (const [lo, hi, c] of cm.cidRanges) for (let code = lo; code <= hi; code++) if (!inv.has(c + code - lo)) inv.set(c + code - lo, code);
  const u2cid = new Map([...uni].filter(([c]) => inv.has(c)).map(([c, u]) => [u, c]).reverse());
  const hex = (text) => [...text].map((ch) => {
    const code = inv.get(u2cid.get(ch));
    if (code === undefined) throw new Error(`no code for ${ch} in ${cmapName}`);
    return code.toString(16).padStart(code > 0xff || ident ? 4 : 2, "0");
  }).join("");
  return { font, hex };
}
export async function cjkPdf() {
  const doc = await PDFDocument.create();
  const jp = await cjkFont(doc, "noto-sans-jp", "119", "Japan1", "90ms-RKSJ-H");
  const gb = await cjkFont(doc, "noto-sans-sc", "118", "GB1", "UniGB-UCS2-H");
  const page = doc.addPage([420, 300]);
  page.node.setFontDictionary(PDFName.of("FJ"), jp.font);
  page.node.setFontDictionary(PDFName.of("FG"), gb.font);
  const ops = [
    "BT /FJ 16 Tf 1 0 0 1 40 250 Tm 22 TL", ...CJK.jp.map((l, i) => `${i ? "T* " : ""}<${jp.hex(l)}> Tj`), "ET",
    "BT /FG 16 Tf 1 0 0 1 40 150 Tm 22 TL", ...CJK.gb.map((l, i) => `${i ? "T* " : ""}<${gb.hex(l)}> Tj`), "ET",
    "0.2 0.4 0.8 rg 40 40 120 30 re f",
  ];
  page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(ops.join("\n"))));
  return doc.save({ useObjectStreams: false });
}
// A font naming a CMap no viewer ships (codes that are really Japan1 CIDs): typed as Identity.
export async function unknownCmapPdf() {
  const doc = await PDFDocument.create();
  const f = await cjkFont(doc, "noto-sans-jp", "119", "Japan1", "Identity", false, "Custom-Japan1-H");
  const page = doc.addPage([420, 200]);
  page.node.setFontDictionary(PDFName.of("FU"), f.font);
  const ops = ["BT /FU 16 Tf 1 0 0 1 40 150 Tm 22 TL", ...CJK.jp.map((l, i) => `${i ? "T* " : ""}<${f.hex(l)}> Tj`), "ET", "0.2 0.4 0.8 rg 40 40 120 30 re f"];
  page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(ops.join("\n"))));
  return doc.save({ useObjectStreams: false });
}
export async function verticalPdf() {
  const doc = await PDFDocument.create();
  const v = await cjkFont(doc, "noto-sans-jp", "119", "Japan1", "UniJIS-UCS2-V", true);
  const page = doc.addPage([300, 420]);
  page.node.setFontDictionary(PDFName.of("FV"), v.font);
  // columns right to left, 24 pt apart, each from the top down
  const ops = ["BT /FV 16 Tf", ...CJK.vert.map((l, i) => `1 0 0 1 ${250 - i * 24} 380 Tm <${v.hex(l)}> Tj`), "ET", "0.85 0.3 0.1 rg 30 30 60 40 re f"];
  page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(ops.join("\n"))));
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
  const stix = await doc.embedFont(readFileSync(cffFixtureFont()), { subset: true });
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
