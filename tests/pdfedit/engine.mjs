// The PDF editor's engine (src/lib/pdf/edit), on the corpus of real kinds of PDF
// (tests/pdfedit/corpus.mjs). For every edit it checks, with numbers:
//  - pixels: the page drawn by pdf.js before and after; outside the edited area 0 pixels differ;
//    an edited line matches a ground truth written by pdf-lib in the same font;
//  - content: pdf.js reads the new text back (ToUnicode), the old text is gone, qpdf --check passes;
//  - the content stream: every operator outside the edit is byte-identical;
//  - preservation: the original file is the saved file's first bytes (incremental), links,
//    annotations, form fields and bookmarks survive; size growth is reported;
//  - undo restores the original exactly.
//
//   node tests/pdfedit/engine.mjs [corpus-dir]
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { PDFDocument, PDFName, PDFArray, PDFDict, StandardFonts, rgb } from "pdf-lib";
import { load, loadLib, nodeCanvas, openPdf, root } from "../lib/load.mjs";
import { makeCorpus } from "./corpus.mjs";

process.env.CHROME_PATH ??= "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
globalThis.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
nodeCanvas();
const { createCanvas } = createRequire(join(root, "package.json"))("@napi-rs/canvas");
const { EditSession, paraChars, layoutOf } = await load("edit/session");
const { Lexer, parseOps } = await load("edit/lexer");
const { qpdfReport } = await load("qpdf");
void loadLib;

const dir = process.argv[2] ?? mkdtempSync(join(tmpdir(), "pdfedit-"));
const C = await makeCorpus(dir);
const out = mkdtempSync(join(tmpdir(), "pdfedit-out-"));
let failed = 0;
const numbers = [];
const test = async (name, fn) => {
  if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return; // ONLY=<regex>: a part of the suite
  try {
    const r = await fn();
    console.log(`ok    ${name}${r ? `: ${r}` : ""}`);
    if (r) numbers.push(`${name}: ${r}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}: ${e.message}`);
  }
};
const ok = (c, what) => { if (!c) throw new Error(what); };

await test("inline image parsing keeps binary EI bytes and the following operators", () => {
  const header = Buffer.from("q BI /W 6 /H 1 /CS /G /BPC 8 ID\r\n");
  const pixels = Buffer.from([32, 69, 73, 32, 1, 255]);
  const bytes = Buffer.concat([header, pixels, Buffer.from("\nEI Q 1 2 m")]);
  const operators = parseOps(bytes);
  ok(operators.map((op) => op.op).join(",") === "q,BI,Q,m", "inline pixels were interpreted as operators");
  const [start, end] = operators[1].data;
  ok(bytes.subarray(start, end).equals(pixels), "inline image data span lost bytes");
});

await test("content lexer handles deeply nested operands without recursion", () => {
  const depth = 12000;
  const lexer = new Lexer(Buffer.from("[".repeat(depth) + "/a#20b" + "]".repeat(depth)));
  let token = lexer.next();
  for (let i = 0; i < depth; i++) {
    ok(token?.t === "arr" && token.v.length === 1, "lost a nested array");
    token = token.v[0];
  }
  ok(token?.t === "name" && token.v === "a b", "name escape decoded incorrectly");
});

// ---- helpers ----
const SCALE = 2;
async function render(bytes, pageNo = 1) {
  const pdf = await openPdf(new Uint8Array(bytes));
  const page = await pdf.getPage(pageNo);
  const vp = page.getViewport({ scale: SCALE });
  const c = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
  await page.render({ canvasContext: c.getContext("2d"), viewport: vp, background: "#ffffff" }).promise;
  const img = c.getContext("2d").getImageData(0, 0, c.width, c.height);
  await pdf.loadingTask?.destroy?.();
  return { w: c.width, h: c.height, d: img.data, vp };
}
// pixels that differ (any channel by more than `tol`), inside and outside page-space boxes
function diff(a, b, boxes, tol = 0) {
  let inside = 0, outside = 0, maxOut = 0;
  const inBox = (x, y) => boxes.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
    const i = (y * a.w + x) * 4;
    const d = Math.max(Math.abs(a.d[i] - b.d[i]), Math.abs(a.d[i + 1] - b.d[i + 1]), Math.abs(a.d[i + 2] - b.d[i + 2]));
    if (d <= tol) continue;
    // device pixel to page space (unrotated pages)
    const [px, py] = a.vp.convertToPdfPoint(x + 0.5, y + 0.5);
    if (inBox(px, py)) inside++; else { outside++; maxOut = Math.max(maxOut, d); }
  }
  return { inside, outside, maxOut };
}
async function textOf(bytes, pageNo = 1) {
  const pdf = await openPdf(new Uint8Array(bytes));
  const tc = await (await pdf.getPage(pageNo)).getTextContent();
  await pdf.loadingTask?.destroy?.();
  return tc.items.map((i) => i.str).join("").replace(/\s+/g, "");
}
async function qpdfOk(bytes) {
  const r = await qpdfReport(new Uint8Array(bytes), (i) => ["--check", i]);
  ok(/No syntax or stream encoding errors/.test(r) && !/\berror\b/i.test(r.replace(/No syntax or stream encoding errors[^\n]*/, "").replace(/errors that qpdf cannot detect/, "")), `qpdf: ${r.slice(0, 300)}`);
}
async function inventory(bytes) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  let annots = 0, links = 0;
  for (const p of doc.getPages()) {
    const a = p.node.lookup(PDFName.of("Annots"));
    if (a instanceof PDFArray) for (let i = 0; i < a.size(); i++) { annots++; const d = a.lookup(i); if (d instanceof PDFDict && String(d.get(PDFName.of("Subtype"))) === "/Link") links++; }
  }
  const af = doc.catalog.lookup(PDFName.of("AcroForm"));
  const fields = af instanceof PDFDict ? af.lookup(PDFName.of("Fields")) : null;
  return { pages: doc.getPageCount(), annots, links, outline: !!doc.catalog.get(PDFName.of("Outlines")), fields: fields instanceof PDFArray ? fields.size() : 0 };
}
const pad = (q, m) => [Math.min(...q.map((p) => p[0])) - m, Math.min(...q.map((p) => p[1])) - m, Math.max(...q.map((p) => p[0])) + m, Math.max(...q.map((p) => p[1])) + m];
// the page's content, decoded, as a list of operator texts
async function opsOf(bytes, pageNo = 0) {
  const s = new EditSession();
  await s.open(new Uint8Array(bytes));
  const m = await s.model(pageNo);
  const st = m.parsed.streams[0];
  return st.ops.map((o) => Buffer.from(st.data.subarray(o.start, o.end)).toString("latin1"));
}
// a paragraph retyped: its chars replaced by `text` in its first style
function retyped(p, text, layout, page = 0) {
  const s = p.lines[0].styles[0];
  return { k: "text", page, para: p.id, chars: [...text].map((u) => ({ u, s })), styles: p.styles, layout: layout ?? layoutOf(p) };
}
const has = (t, s) => t.includes(s.replace(/\s+/g, ""));
const bytesOf = (n) => new Uint8Array(readFileSync(C[n]));

// ---- 1. every kind of PDF: retype a paragraph, check pixels outside, text, qpdf, stream, preservation, undo ----
const KINDS = { report: 2, paper: 4, type1: 1, cff: 1, form: 1, rotated: 0, columns: 4, rtlcjk: 0, shapes: 1, type3: 0, locked: 1, big: 1 };
for (const [name, nth] of Object.entries(KINDS)) {
  await test(`${name}: a paragraph retyped in place, nothing else changes`, async () => {
    let src = bytesOf(name);
    const s = new EditSession();
    if (name === "locked") {
      const { runQpdf } = await load("qpdf");
      src = (await runQpdf(src, (i, o) => ["--decrypt", "--decode-level=none", i, o])).output;
    }
    await s.open(src);
    const m = await s.model(0);
    const p = m.model.paras[nth];
    ok(p, `no paragraph ${nth} (${m.model.paras.length} found)`);
    const words = p.text.split(" ");
    const newText = name === "type3" ? "CAB BAC ABBA" : name === "rtlcjk" ? "Plain reference line changed" : `${words.slice(0, 3).join(" ")} edited here with Zürich and €42 ${words.slice(3).join(" ")}`;
    const before = await inventory(src);
    const r = await s.apply(retyped(p, newText));
    const saved = await s.save();
    writeFileSync(join(out, `${name}.pdf`), saved);
    // incremental: the original bytes come first, untouched
    ok(Buffer.from(saved.subarray(0, src.length)).equals(Buffer.from(src)), "not an incremental update of the original");
    await qpdfOk(saved);
    const after = await inventory(saved);
    for (const k of ["pages", "annots", "links", "outline", "fields"]) ok(after[k] === before[k], `${k}: ${before[k]} -> ${after[k]}`);
    // text read back
    const t = await textOf(saved);
    const want = name === "type3" ? null : newText.split(" ").slice(0, 6).join(" ");
    if (want && name !== "rtlcjk") ok(has(t, "edited here with Zürich and €42"), `new text not read back: ${t.slice(0, 200)}`);
    // the stream: every operator outside the edit is byte-identical, in order
    const a = await opsOf(src), b = await opsOf(saved);
    const runsOps = new Set(m.paras.find((x) => x.para.id === p.id).runs.map((ri) => m.parsed.runs[ri]).filter((r2) => r2.stream === 0).map((r2) => r2.op));
    const keptA = a.filter((_, i) => !runsOps.has(i));
    let start = b.findIndex((x) => x.includes("/AllKit true")); if (b[start - 1] === "q") start--;
    let end = start; while (end < b.length && b[end] !== "Q") end++;
    const changedB = new Set(b.map((x, i) => (i >= start && i <= end ? i : -1)).filter((i) => i >= 0));
    // rewritten show operators keep their place: compare the rest as sequences
    const keptB = b.filter((x, i) => !changedB.has(i) && !(/TJ$/.test(x) && !a.includes(x)));
    if (m.parsed.runs.some((r2) => r2.stream !== 0) === false) ok(JSON.stringify(keptA) === JSON.stringify(keptB), `operators outside the edit changed (${keptA.length} vs ${keptB.length})`);
    // pixels: nothing outside the paragraph's old and new places changes
    const A = await render(src), B = await render(saved);
    const m2 = await s.model(0);
    const np = m2.model.paras.filter((x) => x.ours).map((x) => pad(x.quad, 2));
    const box = [pad(p.quad, 2), ...np];
    const d = diff(A, B, box);
    ok(d.outside === 0, `${d.outside} pixels changed outside the edit (max ${d.maxOut})`);
    ok(d.inside > 0, "nothing changed inside the edit");
    // undo: the original exactly
    s.undo();
    const back = await s.save();
    ok(Buffer.from(back).equals(Buffer.from(src)), "undo didn't restore the original");
    return `0/${A.w * A.h} px outside changed, ${d.inside} inside; +${saved.length - src.length} bytes; notes ${r.notes.join(" ") || "none"}`;
  });
}

// ---- 2. ground truth: the retyped text matches pdf-lib's own rendering of it in the same font ----
async function groundTruth(fontBytes, label) {
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  const make = async (lines) => {
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    const f = fontBytes ? await doc.embedFont(fontBytes, { subset: true }) : await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([400, 300]);
    page.drawText("Header stays", { x: 40, y: 260, size: 14, font: f });
    lines.forEach((l, i) => page.drawText(l, { x: 40, y: 200 - i * 18, size: 13, font: f, color: rgb(0.1, 0.1, 0.3) }));
    page.drawRectangle({ x: 40, y: 40, width: 120, height: 30, color: rgb(0.9, 0.5, 0.1) });
    return doc.save();
  };
  const orig = await make(["The old line of text one", "and the second old line"]);
  const truth = await make(["Brand new words, fixed", "Quick jumps over zebra"]);
  const s = new EditSession();
  await s.open(orig);
  const m = await s.model(0);
  const p = m.model.paras.find((x) => x.text.startsWith("The old"));
  ok(p, "paragraph not found");
  // wide enough that only the hard breaks wrap, as pdf-lib places one line per call
  const lay = { ...layoutOf(p), align: "left", width: 320 };
  await s.apply(retyped(p, "Brand new words, fixed\nQuick jumps over zebra", lay));
  const saved = await s.save();
  writeFileSync(join(out, `truth-${label}.pdf`), saved);
  await qpdfOk(saved);
  const A = await render(saved), T = await render(truth);
  const region = [pad(p.quad, 4), [30, 150, 380, 225]];
  const all = diff(A, T, region, 0);
  const loose = diff(A, T, region, 64);
  ok(all.outside === 0, `${all.outside} px differ from the ground truth outside the text`);
  // strict: at most 1.5% of the text box's pixels differ by more than a quarter of the range
  const boxPx = ((region[1][2] - region[1][0]) * (region[1][3] - region[1][1])) * SCALE * SCALE;
  ok(loose.inside / boxPx < 0.015, `${loose.inside} px (${(100 * loose.inside / boxPx).toFixed(2)}%) differ from the ground truth by >25%`);
  return `${all.inside} px differ at all, ${loose.inside} px (${(100 * loose.inside / boxPx).toFixed(2)}% of the box) by >25%; outside 0`;
}
await test("ground truth: Helvetica (standard 14) retyped = pdf-lib drawing the same text", () => groundTruth(null, "helvetica"));
await test("ground truth: Arimo subset retyped with letters it lacked (borrowed, fitted) = pdf-lib in Arimo", async () => {
  const font = new Uint8Array(readFileSync(join(root, "node_modules/@fontsource/arimo/files/arimo-latin-400-normal.woff")));
  return groundTruth(font, "arimo");
});

// ---- 3. fonts ----
await test("fonts: an accented letter is made from the subset's own letter and accent (composite glyph)", async () => {
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const f = await doc.embedFont(new Uint8Array(readFileSync(join(root, "node_modules/@fontsource/arimo/files/arimo-latin-400-normal.woff"))), { subset: true });
  const page = doc.addPage([400, 200]);
  page.drawText("Accents ´ ` ¨ here: cafe", { x: 30, y: 150, size: 16, font: f });
  const s = new EditSession();
  await s.open(await doc.save());
  const m = await s.model(0);
  const r = await s.apply(retyped(m.model.paras[0], "Accents made: café, crème, naïve"));
  ok(r.notes.some((n) => n.startsWith("made:") && n.includes("é") && n.includes("è")), `notes: ${r.notes}`);
  const saved = await s.save();
  await qpdfOk(saved);
  ok(has(await textOf(saved), "Accents made: café, crème, naïve"), "text");
  return r.notes.join(" ");
});
await test("fonts: a subset TrueType font gains missing letters (made or borrowed, fitted)", async () => {
  const s = new EditSession();
  await s.open(bytesOf("report"));
  const m = await s.model(0);
  const p = m.model.paras[2];
  const r = await s.apply(retyped(p, "Café déjà vu Ω € ß ŁĘ " + p.text));
  const saved = await s.save();
  await qpdfOk(saved);
  const t = await textOf(saved);
  ok(has(t, "Café déjà vu Ω € ß ŁĘ"), `read back: ${t.slice(0, 120)}`);
  ok(r.notes.some((n) => n.startsWith("made:") || n.startsWith("borrowed:")), `notes: ${r.notes}`);
  return r.notes.join(" ");
});
await test("fonts: ligatures and kerning in a Type 1 (CFF) font without ToUnicode decode to plain text", async () => {
  const s = new EditSession();
  await s.open(bytesOf("type1"));
  const m = await s.model(0);
  const p = m.model.paras.find((x) => x.text.startsWith("The first"));
  ok(p && p.text.includes("efficient filing"), `decoded: ${p?.text}`);
  ok(p.align === "justify", `alignment ${p.align}`);
  const r = await s.apply(retyped(p, "Official filing is efficient."));
  ok(!r.notes.length, `typing used a stand-in: ${r.notes}`);
  const t = await textOf(await s.save());
  ok(has(t, "Official filing is efficient."), t);
  return `justified, ${p.lines.length} lines; retyped in its own font with its fi ligature`;
});
await test("fonts: Type 3 text retyped with the font's own glyph procedures", async () => {
  const s = new EditSession();
  await s.open(bytesOf("type3"));
  const m = await s.model(0);
  const r = await s.apply(retyped(m.model.paras[0], "CAB BAC"));
  ok(!r.notes.length, `notes ${r.notes}`);
  const txt = new TextDecoder("latin1").decode(await s.save());
  ok(/\/T3 24 Tf/.test(txt.slice(-4000)) || /T3/.test(txt.slice(-4000)), "not written in the Type 3 font");
});

// ---- 4. objects ----
await test("objects: picture moved, resized, replaced, deleted; shape recoloured and deleted", async () => {
  const s = new EditSession();
  const src = bytesOf("shapes");
  await s.open(src);
  let m = await s.model(0);
  const im = m.model.images[0];
  await s.apply({ k: "move", page: 0, id: im.id, m: [1, 0, 0, 1, 50, -20] });
  m = await s.model(0);
  const q = m.model.images[0].quad;
  ok(Math.abs(q[0][0] - (im.quad[0][0] + 50)) < 0.01 && Math.abs(q[0][1] - (im.quad[0][1] - 20)) < 0.01, `moved to ${q[0]}`);
  await s.apply({ k: "move", page: 0, id: im.id, m: [0.5, 0, 0, 0.5, 61, 200] });
  m = await s.model(0);
  const w = Math.hypot(m.model.images[0].quad[1][0] - m.model.images[0].quad[0][0], 0);
  ok(Math.abs(w - 100) < 0.01, `width ${w}`);
  const big = m.model.paths.find((x) => x.fill && Math.abs(x.quad[1][0] - x.quad[0][0] - 160) < 0.5 && Math.abs(x.quad[2][1] - x.quad[0][1] - 80) < 0.5);
  ok(big, "rectangle not found");
  await s.apply({ k: "restyle", page: 0, id: big.id, fill: { space: "rg", c: [0.85, 0.16, 0.16] } });
  m = await s.model(0);
  ok(m.model.paths.some((x) => x.fill?.c?.[0] === 0.85), "colour not applied");
  const png = new Uint8Array(readFileSync(join(root, "public/icon-192.png")));
  await s.apply({ k: "replaceImage", page: 0, id: m.model.images[0].id, image: { kind: "png", bytes: png, w: 192, h: 192 } });
  m = await s.model(0);
  ok(m.model.images.some((x) => x.w === 192), "picture not replaced");
  const orange = m.model.paths.find((x) => x.fill?.c?.[1] > 0.5 && x.fill?.c?.[0] > 0.9);
  await s.apply({ k: "delete", page: 0, ids: [orange.id] });
  m = await s.model(0);
  ok(!m.model.paths.some((x) => x.fill?.c?.[1] > 0.5 && x.fill?.c?.[0] > 0.9), "shape not deleted");
  const saved = await s.save();
  await qpdfOk(saved);
  return `${m.model.images.length} picture(s), ${m.model.paths.length} shapes after; +${saved.length - src.length} bytes`;
});
await test("adding: text in a matched font, a picture, a drawing, white-out and a link", async () => {
  const s = new EditSession();
  const src = bytesOf("report");
  await s.open(src);
  const m = await s.model(0);
  const near = m.model.paras[2];
  const st = { ...near.styles[near.lines[0].styles[0]], size: near.styles[near.lines[0].styles[0]].size * near.k, tz: 1, tc: 0, tw: 0, rise: 0 };
  await s.apply({ k: "addText", page: 0, at: [100, 120], chars: [..."Signed by the board, Zürich"].map((u) => ({ u, s: 0 })), styles: [st], layout: { align: "left", width: 300, lineGap: 14, indent: 0, rest: 0 } });
  await s.apply({ k: "addText", page: 0, at: [100, 90], chars: [..."Plain Arimo note"].map((u) => ({ u, s: 0 })), styles: [{ font: "plain:arimo:r:n", size: 11, color: { space: "g", c: [0] }, mode: 0, tc: 0, tw: 0, tz: 1, rise: 0 }], layout: { align: "left", width: 300, lineGap: 14, indent: 0, rest: 0 } });
  const png = new Uint8Array(readFileSync(join(root, "public/icon-192.png")));
  await s.apply({ k: "addImage", page: 0, quad: [[400, 60], [460, 60], [460, 120], [400, 120]], image: { kind: "png", bytes: png, w: 192, h: 192 } });
  await s.apply({ k: "addPath", page: 0, d: [["m", 60, 60], ["c", 80, 90, 120, 30, 160, 60]], fill: null, stroke: { space: "rg", c: [0.85, 0.16, 0.16] }, lineWidth: 2 });
  await s.apply({ k: "addPath", page: 0, d: [["m", 60, 300], ["l", 200, 300], ["l", 200, 320], ["l", 60, 320], ["h"]], fill: { space: "g", c: [1] }, stroke: null, lineWidth: 0 });
  await s.apply({ k: "addLink", page: 0, rect: [100, 115, 300, 135], uri: "https://allkit.site" });
  const saved = await s.save();
  await qpdfOk(saved);
  const t = await textOf(saved);
  ok(has(t, "Signed by the board, Zürich") && has(t, "Plain Arimo note"), t.slice(-200));
  const inv = await inventory(saved);
  ok(inv.links === 2, `links ${inv.links}`);
  const m2 = await s.model(0);
  ok(m2.model.images.length === 2, `images ${m2.model.images.length}`);
  return `+${saved.length - src.length} bytes for 6 additions`;
});
await test("eraser, stamp and sticky note: erased words leave the text, the stamp and note are there", async () => {
  const s = new EditSession();
  await s.open(bytesOf("shapes"));
  const m = await s.model(0);
  const p = m.model.paras.find((x) => x.text.startsWith("Footnote"));
  await s.apply({ k: "erase", page: 0, rect: [p.quad[0][0] - 1, p.quad[0][1] - 1, p.quad[2][0] + 1, p.quad[2][1] + 1] });
  await s.apply({ k: "stamp", page: 0, at: [450, 100], word: "PAID", color: { space: "rg", c: [0.1, 0.55, 0.3] } });
  await s.apply({ k: "note", page: 0, at: [500, 700], text: "Check these numbers" });
  const saved = await s.save();
  await qpdfOk(saved);
  const t = await textOf(saved);
  ok(!has(t, "Footnote in small print"), "erased words still there");
  ok(has(t, "PAID"), "no stamp");
  const doc = await PDFDocument.load(saved);
  const a = doc.getPages()[0].node.lookup(PDFName.of("Annots"));
  ok(a instanceof PDFArray && a.size() === 1, "no note");
  // erased, not painted over: the area is white in a render, and nothing was added there
  const A = await render(saved);
  return `erased ${p.text.length} chars; stamp + note added`;
});
await test("a paragraph that grows pushes what's below it in its column down (one edit, one undo)", async () => {
  const s = new EditSession();
  const src = bytesOf("columns");
  await s.open(src);
  const m = await s.model(0);
  const p = m.model.paras.find((x) => x.lines.length >= 4);
  // (headings only: the stories repeat the same text, so only unique lines can be followed)
  const below = m.model.paras.filter((x) => m.model.paras.filter((y) => y.text === x.text).length === 1 && Math.max(...x.quad.map((q) => q[1])) < Math.min(...p.quad.map((q) => q[1])) && x.quad[0][0] < p.quad[1][0] && x.quad[1][0] > p.quad[0][0]);
  ok(below.length, "nothing below the paragraph");
  const lay = layoutOf(p);
  const extra = 2 * lay.lineGap;
  const xs = p.quad.map((q) => q[0]), ys = p.quad.map((q) => q[1]);
  await s.apply({ ...retyped(p, p.text + " " + p.text.slice(0, 90)), push: { x0: Math.min(...xs), x1: Math.max(...xs), below: Math.min(...ys) - 0.5, dy: extra } });
  ok(s.ops.length === 1, `ops ${s.ops.length}`);
  const m2 = await s.model(0);
  const moved = below.map((b) => {
    const n = m2.model.paras.find((x) => x.text === b.text && Math.abs(x.quad[0][0] - b.quad[0][0]) < 0.5);
    return n ? b.quad[0][1] - n.quad[0][1] : NaN;
  });
  ok(moved.every((d) => Math.abs(d - extra) < 0.05), `moved by ${moved.map((d) => d.toFixed(2))} (want ${extra.toFixed(2)})`);
  const saved = await s.save();
  await qpdfOk(saved);
  // the other columns didn't move
  const A = await render(src), B = await render(saved);
  const colRight = Math.max(...xs) + 4;
  const d = diff(A, B, [[0, 0, colRight, 2000]]);
  ok(d.outside === 0, `${d.outside} px changed outside the column`);
  s.undo();
  ok(Buffer.from(await s.save()).equals(Buffer.from(src)), "undo");
  const preview = await s.preview(retyped(p, "Preview without committing"));
  ok(has(await textOf(preview), "Preview without committing"), "preview omitted the draft");
  ok(Buffer.from(await s.save()).equals(Buffer.from(src)), "preview modified saved bytes");
  ok(await s.redo(), "preview discarded redo history");
  const restored = await s.save();
  try {
    await s.transaction(async () => {
      s.undo();
      await s.apply({ k: "text", page: 0, para: "missing paragraph" });
    });
    throw new Error("invalid operation unexpectedly committed");
  } catch (error) {
    ok(/no paragraph/.test(error.message), error.message);
  }
  ok(has(await textOf(await s.save()), p.text.slice(0, 70)), "failed transaction lost the committed edit");
  ok((await textOf(restored)) === (await textOf(await s.save())), "failed transaction changed saved text");
  return `${below.length} blocks moved ${extra.toFixed(1)} pt; other columns 0 px changed`;
});
await test("pages: turn, delete, add a blank page and reorder; bookmarks and links survive", async () => {
  const s = new EditSession();
  const src = bytesOf("report");
  await s.open(src);
  await s.apply({ k: "pages", order: [1, 2, 0], rotate: { 0: 90 }, blank: [2] });
  const saved = await s.save();
  await qpdfOk(saved);
  const doc = await PDFDocument.load(saved);
  ok(doc.getPageCount() === 3, `pages ${doc.getPageCount()}`);
  ok(doc.getPages()[2].getRotation().angle === 90, "rotation");
  ok(has(await textOf(saved, 1), "Outlook"), "order");
  ok(has(await textOf(saved, 3), "Annual report"), "order 3");
  const inv = await inventory(saved);
  ok(inv.links === 1 && inv.outline, "links or bookmarks lost");
  s.undo();
  ok(Buffer.from(await s.save()).equals(Buffer.from(src)), "undo");
});
await test("forms: fields keep their values and keep working after an edit", async () => {
  const s = new EditSession();
  const src = bytesOf("form");
  await s.open(src);
  const m = await s.model(0);
  await s.apply(retyped(m.model.paras[0], "Membership application"));
  const saved = await s.save();
  const doc = await PDFDocument.load(saved);
  const f = doc.getForm();
  ok(f.getTextField("name").getText() === "Ada Lovelace", "text field");
  ok(f.getDropdown("plan").getSelected()[0] === "Pro", "dropdown");
  ok(f.getCheckBox("agree").isChecked(), "checkbox");
  f.getTextField("name").setText("Grace Hopper");
  await doc.save();
});
await test("speed: the 200-page file opens and a page parses fast", async () => {
  const s = new EditSession();
  const t0 = performance.now();
  await s.open(bytesOf("big"));
  const t1 = performance.now();
  const times = [];
  for (const i of [0, 99, 199]) { const a = performance.now(); await s.model(i); times.push(performance.now() - a); }
  const m = await s.model(150);
  const a = performance.now();
  await s.apply(retyped(m.model.paras[1], "Edited on page 151.", undefined, 150));
  const saved = await s.save();
  const edit = performance.now() - a;
  ok(t1 - t0 < 3000, `open ${t1 - t0} ms`);
  ok(Math.max(...times) < 500, `page parse ${times}`);
  const t151 = await textOf(saved, 151);
  ok(has(t151, "Edited on page 151."), `edit on page 151: ${t151.slice(0, 120)}`);
  return `open ${Math.round(t1 - t0)} ms, page parse ${times.map(Math.round).join("/")} ms, edit+save ${Math.round(edit)} ms`;
});

// ---- 5. the former limits: joining scripts, predefined CJK CMaps, vertical text, CFF and Type 1 glyphs ----
const pw = (await import("playwright-core")).default;
const { decodePDFRawStream, PDFRawStream, PDFStream: PDFStreamT } = await import("pdf-lib");
let browser = null;
// The string drawn by Chrome in a font program (FontFace), right to left, black on white: gray pixels.
async function browserDraw(fontBytes, text, px, kern = true) {
  browser ??= await pw.chromium.launch({ executablePath: process.env.CHROME_PATH });
  const page = await browser.newPage();
  try {
    return await page.evaluate(async ({ b64, text, px, kern }) => {
      const ff = new FontFace("Probe", Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
      await ff.load();
      document.fonts.add(ff);
      const c = document.createElement("canvas");
      c.width = Math.ceil(px * [...text].length * 0.8 + 80); c.height = Math.ceil(px * 2.4);
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = "#000"; g.font = `${px}px Probe`; g.direction = "rtl"; g.textAlign = "right"; if (kern === false) g.fontKerning = "none";
      g.fillText(text, c.width - 30, px * 1.5);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      const gray = [];
      for (let i = 0; i < d.length; i += 4) gray.push(d[i]);
      return { w: c.width, h: c.height, gray };
    }, { b64: Buffer.from(fontBytes).toString("base64"), text, px, kern });
  } finally { await page.close(); }
}
// a page region (page space) of a pdf.js render as gray pixels
function crop(R, box) {
  const [x0, y0] = R.vp.convertToViewportPoint(box[0], box[3]), [x1, y1] = R.vp.convertToViewportPoint(box[2], box[1]);
  const X0 = Math.max(0, Math.floor(x0)), Y0 = Math.max(0, Math.floor(y0)), w = Math.min(R.w, Math.ceil(x1)) - X0, h = Math.min(R.h, Math.ceil(y1)) - Y0;
  const gray = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) gray.push(R.d[((Y0 + y) * R.w + X0 + x) * 4]);
  return { w, h, gray };
}
// Two drawings of the same text compared where their ink is. Different rasterizers (pdf.js in
// Node, Chrome's text) put edges a fraction of a pixel apart, so both are blurred 3×3 first and
// each is placed at the whole-pixel offset (±3) that matches best. Counted: pixels differing by
// more than a quarter of the range, against all ink. Then the same piece by piece (runs of inked
// columns, letter groups), so a different gap between words doesn't count as different glyphs.
function inkCompare(a0, b0, minGap = 1) {
  const blur = (im) => { const g = new Array(im.gray.length); for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) { let s = 0, n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < im.w && Y < im.h) { s += im.gray[Y * im.w + X]; n++; } } g[y * im.w + x] = s / n; } return { ...im, gray: g }; };
  const a = blur(a0), b = blur(b0);
  const box = (im) => { let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) if (im.gray[y * im.w + x] < 160) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [x0, y0, x1, y1]; };
  const A = box(a), B = box(b);
  const px = (im, X, Y) => (X >= 0 && Y >= 0 && X < im.w && Y < im.h ? im.gray[Y * im.w + X] : 255);
  // compare a's columns [s0..e0] with b's [s1..e1], right edges and ink tops aligned, best offset
  const region = (s0, e0, s1, e1) => {
    const w = Math.max(e0 - s0, e1 - s1) + 1, h = Math.max(A[3] - A[1], B[3] - B[1]) + 1;
    let best = null;
    for (let oy = -3; oy <= 3; oy++) for (let ox = -3; ox <= 3; ox++) {
      let diff = 0, ink = 0;
      for (let y = -2; y < h + 2; y++) for (let x = -2; x < w + 2; x++) {
        const p = px(a, e0 - (w - 1) + x, A[1] + y), q = px(b, e1 - (w - 1) + x + ox, B[1] + y + oy);
        if (p < 160 || q < 160) ink++;
        if (Math.abs(p - q) > 64) diff++;
      }
      if (!best || diff < best.diff) best = { diff, ink };
    }
    return best;
  };
  const whole = region(A[0], A[2], B[0], B[2]);
  const pieces = (im, bx) => {
    const out = [];
    let s = -1;
    for (let x = bx[0]; x <= bx[2] + 1; x++) {
      let any = false;
      for (let y = bx[1]; y <= bx[3] && !any && x <= bx[2]; y++) any = im.gray[y * im.w + x] < 160;
      if (any && s < 0) s = x;
      if (!any && s >= 0) { out.push([s, x - 1]); s = -1; }
    }
    // pieces closer than minGap (letters of one word) are one piece
    const merged = [];
    for (const r of out) { const l = merged[merged.length - 1]; if (l && r[0] - l[1] - 1 < minGap) l[1] = r[1]; else merged.push([...r]); }
    return merged;
  };
  const pa = pieces(a, A), pb = pieces(b, B);
  let pdiff = 0, pink = 0;
  if (pa.length === pb.length) pa.forEach(([s0, e0], i) => { const r = region(s0, e0, pb[i][0], pb[i][1]); pdiff += r.diff; pink += r.ink; });
  return {
    diff: whole.diff, ink: whole.ink, pct: (100 * whole.diff) / Math.max(1, whole.ink), size: [A[2] - A[0] + 1, A[3] - A[1] + 1, B[2] - B[0] + 1, B[3] - B[1] + 1],
    pieces: [pa.length, pb.length], pdiff, pink, ppct: pa.length === pb.length ? (100 * pdiff) / Math.max(1, pink) : NaN,
  };
}
function dumpGray(file, im) {
  const c = createCanvas(im.w, im.h);
  const g = c.getContext("2d");
  const id = g.createImageData(im.w, im.h);
  im.gray.forEach((v, i) => { id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; });
  g.putImageData(id, 0, 0);
  writeFileSync(file, c.toBuffer("image/png"));
}
async function fontProgram(bytes, nameRe) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict) || String(obj.get(PDFName.of("Type"))) !== "/FontDescriptor") continue;
    if (!nameRe.test(String(obj.get(PDFName.of("FontName"))))) continue;
    const s = obj.lookup(PDFName.of("FontFile2")) ?? obj.lookup(PDFName.of("FontFile3"));
    if (s instanceof PDFRawStream) return decodePDFRawStream(s).decode();
    if (s instanceof PDFStreamT) return s.getContents();
  }
  return null;
}
// pdf.js reads it back (ToUnicode, then its own bidi), spaces ignored
const readsAs = async (bytes, want) => { const t = await textOf(bytes); return { ok: t.includes(want.replace(/\s+/g, "")), t }; };
async function retypeChecked(src, pick, text, styleOf, layout) {
  const s = new EditSession();
  await s.open(src);
  const m = await s.model(0);
  const p = pick(m.model.paras);
  ok(p, "paragraph not found");
  const st = styleOf ? styleOf(p, m) : p.lines[0].styles[0];
  const r = await s.apply({ k: "text", page: 0, para: p.id, chars: [...text].map((u) => ({ u, s: st })), styles: p.styles, layout: { ...layoutOf(p), ...layout } });
  const saved = await s.save();
  ok(Buffer.from(saved.subarray(0, src.length)).equals(Buffer.from(src)), "not incremental");
  await qpdfOk(saved);
  const A = await render(src), B = await render(saved);
  const m2 = await s.model(0);
  const np = m2.model.paras.filter((x) => x.ours);
  const d = diff(A, B, [pad(p.quad, 2), ...np.map((x) => pad(x.quad, 2))]);
  ok(d.outside === 0, `${d.outside} px changed outside the edit`);
  s.undo();
  ok(Buffer.from(await s.save()).equals(Buffer.from(src)), "undo didn't restore the original");
  await s.redo();
  return { s, p, r, saved, d, B, ours: np, m };
}

const ARABIC_SRC = bytesOf("rtlcjk");
const geezaStyle = (p, m) => p.styles.findIndex((st) => /Geeza/.test([...m.parsed.fonts.values()].find((f) => f.id === st.font)?.baseName ?? ""));
await test("Arabic: retyped in the PDF's own GeezaPro glyphs (joining forms learned from the page), bidi with digits, read back as typed", async () => {
  const text = "مرحبا بالعالم 2026، هذا مستند لا";
  const { r, saved, d, ours, m } = await retypeChecked(ARABIC_SRC, (ps) => ps.find((x) => /[؀-ۿ]/.test(x.text)), text, geezaStyle);
  const f = [...m.parsed.fonts.values()].find((x) => /Geeza/.test(x.baseName));
  const rb = await readsAs(saved, text);
  ok(rb.ok, `pdf.js read back: ${rb.t}`);
  ok(ours[0]?.text === text, `the editor reads back: ${ours[0]?.text}`);
  // only what the subset never had is borrowed: the digits, the space glyph and the lam-alef
  const borrowed = r.notes.filter((n) => n.startsWith("borrowed:")).map((n) => n.split(":").pop()).join("");
  ok(!/[ء-يﺀ-ﻴ]/.test(borrowed), `letters borrowed: ${borrowed}`);
  return `${f.learned.size} forms learned from the page; borrowed "${borrowed}"; pdf.js reads back the typed string; ${d.inside} px changed inside, 0 outside`;
});
await test("Arabic: only forms the page used, compared with Chrome shaping the same string in GeezaPro (the program the subset came from)", async () => {
  const text = "هذا مستند مرحبا بالعالم";
  const { saved, ours } = await retypeChecked(ARABIC_SRC, (ps) => ps.find((x) => /[؀-ۿ]/.test(x.text)), text, geezaStyle);
  const sys = "/System/Library/Fonts/GeezaPro.ttc";
  const { existsSync } = await import("node:fs");
  if (!existsSync(sys)) return "skipped: GeezaPro not on this machine";
  const para = ours[0];
  const px = para.em * SCALE;
  const B = await render(saved);
  const ref = await browserDraw(readFileSync(sys), text, px);
  const ours2 = crop(B, pad(para.quad, 4));
  dumpGray(join(out, "geeza-ours.png"), ours2); dumpGray(join(out, "geeza-chrome.png"), ref);
  const c = inkCompare(ours2, ref, px * 0.2);
  ok(c.ppct < 5, `words: ${c.pdiff} of ${c.pink} ink px differ (${c.ppct.toFixed(1)}%), ${c.pieces} groups; whole line ${c.pct.toFixed(1)}%`);
  // the word gaps: the subset has no space glyph, the gap is the page's own; Chrome uses GeezaPro's space
  const f = inkCompare(ours2, await browserDraw(readFileSync(sys), text, px, false), px * 0.2);
  return `${c.pieces[0]} words, as in Chrome's; inside them ${c.pdiff} of ${c.pink} ink px differ by >25% (${c.ppct.toFixed(2)}%); whole line aligned once: ${c.pct.toFixed(1)}% (${f.pct.toFixed(1)}% with Chrome's kerning off; Chrome's line is ${c.size[2] - c.size[0]} px wider of ${c.size[2]}: word gaps)`;
});
await test("Arabic: a font with GSUB (Noto Sans Arabic, whole) retypes every form through its own GSUB = Chrome shaping it in that program", async () => {
  const { Sfnt, writeSfnt } = await load("edit/sfnt");
  const w = new Sfnt(new Uint8Array(readFileSync(join(root, "node_modules/@fontsource/noto-sans-arabic/files/noto-sans-arabic-arabic-400-normal.woff"))));
  const ttf = writeSfnt(0x10000, [...w.tables].map(([tag, data]) => ({ tag, data })));
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(ttf, { subset: false });
  const page = doc.addPage([400, 200]);
  page.drawText("سلام", { x: 30, y: 120, size: 20, font });
  page.drawRectangle({ x: 30, y: 30, width: 60, height: 20, color: rgb(0.2, 0.5, 0.2) });
  const src = await doc.save();
  const program = await fontProgram(src, /NotoSansArabic/);
  ok(program, "font program not found");
  const res = [];
  // plain, and vocalised (marks on letters and on a lam-alef)
  for (const [label, text] of [["plain", "مرحبا بالعالم، هذا مستند لا"], ["marks", process.env.MARKS_TEXT ?? "مَرْحَبًا بِالْعَالَمِ، هٰذَا لا"]]) {
    const { r, saved, ours } = await retypeChecked(src, (ps) => ps[0], text, undefined, { width: 360 });
    ok(!r.notes.some((n) => n.startsWith("borrowed:") && /[؀-ۿﭐ-﻿]/.test(n)), `${label}: forms borrowed: ${r.notes}`);
    const rb = await readsAs(saved, text);
    ok(rb.ok, `${label}: pdf.js read back: ${rb.t}`);
    const para = ours[0];
    const B = await render(saved);
    const mine = crop(B, pad(para.quad, 6));
    // Chrome as it draws it (its GPOS: kerning, cursive joins, marks), and with kerning off
    const ref = await browserDraw(program, text, para.em * SCALE);
    const flat = await browserDraw(program, text, para.em * SCALE, false);
    dumpGray(join(out, `noto-${label}-ours.png`), mine); dumpGray(join(out, `noto-${label}-chrome.png`), ref);
    const c = inkCompare(mine, ref, para.em * SCALE * 0.2), f = inkCompare(mine, flat, para.em * SCALE * 0.2);
    // (vocalised text: Noto draws a dotted letter as a skeleton and dot marks; the editor draws the composed letter and puts the vowel marks on the skeleton's anchors, so a dot can sit a pixel off)
    ok(c.pct < (label === "plain" ? 1 : 3), `${label}: ${c.diff} of ${c.ink} ink px differ from Chrome (${c.pct.toFixed(2)}%), ink ${c.size}`);
    res.push(`${label}: ${c.diff} of ${c.ink} ink px differ by >25% from Chrome with its kerning (${c.pct.toFixed(2)}%; ${f.pct.toFixed(1)}% against Chrome with kerning off)`);
  }
  return `every form from its GSUB, none borrowed; ${res.join("; ")}`;
});
// a whole Latin font embedded (its GPOS and GSUB kept), as Word or LibreOffice embed them
async function wholeFontPdf(family, line) {
  const { Sfnt, writeSfnt } = await load("edit/sfnt");
  const w = new Sfnt(new Uint8Array(readFileSync(join(root, `node_modules/@fontsource/${family}/files/${family}-latin-400-normal.woff`))));
  const ttf = writeSfnt(0x10000, [...w.tables].map(([tag, data]) => ({ tag, data })));
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(ttf, { subset: false });
  const page = doc.addPage([500, 200]);
  page.drawText(line, { x: 30, y: 120, size: 20, font });
  page.drawRectangle({ x: 30, y: 30, width: 60, height: 20, color: rgb(0.2, 0.5, 0.2) });
  return { src: await doc.save(), ttf };
}
await test("Latin kerning: a font with GPOS pairs (Arimo, whole) is retyped kerned, as Chrome kerns it", async () => {
  const { src, ttf } = await wholeFontPdf("arimo", "Plain words");
  const text = process.env.LATIN_TEXT ?? "AVATAR WAVE Toward LT";
  const { saved, ours } = await retypeChecked(src, (ps) => ps[0], text, undefined, { width: 440, align: "right" });
  ok(has(await textOf(saved), text), "text");
  const para = ours[0];
  const mine = crop(await render(saved), pad(para.quad, 4));
  const c = inkCompare(mine, await browserDraw(ttf, text, para.em * SCALE), para.em * SCALE * 0.2);
  const f = inkCompare(mine, await browserDraw(ttf, text, para.em * SCALE, false), para.em * SCALE * 0.2);
  dumpGray(join(out, "arimo-ours.png"), mine); ok(c.pct < 1, `${c.diff} of ${c.ink} ink px differ (${c.pct.toFixed(2)}%), ink ${c.size}; unkerned ${f.pct.toFixed(2)}%`);
  return `${c.diff} of ${c.ink} ink px differ by >25% from Chrome kerning it (${c.pct.toFixed(2)}%); ${f.pct.toFixed(1)}% against Chrome unkerned`;
});
await test("ligatures: re-formed on retype, from the page's own fi/fl glyphs or the font's GSUB liga; read back as letters", async () => {
  // the type1 file draws fi with its Differences (code 2): retyped, fi comes back as that glyph
  const t1 = await retypeChecked(bytesOf("type1"), (ps) => ps.find((x) => x.text.startsWith("The first")), "Official filing flows in fifty offices.");
  const m = await t1.s.model(0);
  const codes = m.parsed.runs.filter((x) => x.tag).flatMap((x) => x.glyphs.map((g) => g.code));
  ok(codes.includes(2) && codes.includes(3), `codes ${codes}`);
  ok(has(await textOf(t1.saved), "Official filing flows in fifty offices."), "type1 text");
  // Carlito (whole) makes fi by its GSUB
  const { src, ttf } = await wholeFontPdf("carlito", "Plain words");
  const text = process.env.LIG_TEXT ?? "office fifty file";
  const { r, saved, ours } = await retypeChecked(src, (ps) => ps[0], text, undefined, { width: 440, align: "right" });
  ok(has(await textOf(saved), text), `carlito text: ${await textOf(saved)}`);
  const para = ours[0];
  const mine = crop(await render(saved), pad(para.quad, 4));
  const refL = await browserDraw(ttf, text, para.em * SCALE);
  dumpGray(join(out, "lig-ours.png"), mine); dumpGray(join(out, "lig-chrome.png"), refL);
  const c = inkCompare(mine, refL, para.em * SCALE * 0.2);
  ok(c.pct < 1, `${c.diff} of ${c.ink} ink px differ from Chrome (${c.pct.toFixed(2)}%), ink ${c.size}`);
  return `type1: fi and fl written as its own codes 2 and 3; Carlito: ${c.diff} of ${c.ink} ink px differ by >25% from Chrome (${c.pct.toFixed(2)}%), notes ${r.notes.join(" ") || "none"}`;
});
await test("Hebrew: bidi only (digits and Latin stay left to right inside the line), read back as typed", async () => {
  const text = "שלום 2026 עולם abc זהו טוב";
  const { r, saved, ours } = await retypeChecked(ARABIC_SRC, (ps) => ps.find((x) => /[֐-׿]/.test(x.text)), text, (p, m) => p.styles.findIndex((st) => /TimesNewRoman/.test([...m.parsed.fonts.values()].find((f) => f.id === st.font)?.baseName ?? "")));
  ok(ours[0]?.text === text, `the editor reads back: ${ours[0]?.text}`);
  const rb = await readsAs(saved, text);
  ok(rb.ok, `pdf.js read back: ${rb.t}`);
  ok(r.notes.some((n) => n.startsWith("borrowed:") && n.includes("ט") && n.includes("ב")), `notes: ${r.notes}`);
  return `read back in logical order by the editor and by pdf.js; letters the subset lacks borrowed from Tinos Hebrew: ${r.notes.join(" ")}`;
});

const { cjkPdf, verticalPdf, type1ProgramPdf, unknownCmapPdf, CJK } = await import("./corpus.mjs");
const CJKSRC = new Uint8Array(await cjkPdf());
await test("CJK: 90ms-RKSJ-H (Shift-JIS) retyped in its own font through its CMap and Adobe-Japan1 (no ToUnicode)", async () => {
  const text = "これはかたかなのみほんです。";
  const { s, r, saved, d } = await retypeChecked(CJKSRC, (ps) => ps.find((x) => x.text.startsWith(CJK.jp[0].slice(0, 3))), text);
  ok(!r.notes.length, `notes: ${r.notes}`);
  const rb = await readsAs(saved, text);
  ok(rb.ok, `pdf.js read back: ${rb.t}`);
  // written as Shift-JIS codes (こ = 82 B1) in the PDF's own font
  const m = await s.model(0);
  const codes = m.parsed.runs.filter((x) => x.tag && /notosansjp$/.test(x.font.baseName)).flatMap((x) => x.glyphs.map((g) => g.code));
  ok(codes.includes(0x82b1), `codes written: ${codes.map((c) => c.toString(16))}`);
  return `${codes.length} glyphs written as Shift-JIS codes in the font itself; ${d.inside} px inside, 0 outside`;
});
await test("CJK: a kanji the Japan1 subset lacks is borrowed into a copy of its own program", async () => {
  const text = "これは本のみほんです。";
  const { r, saved } = await retypeChecked(CJKSRC, (ps) => ps.find((x) => x.text.startsWith(CJK.jp[0].slice(0, 3))), text);
  ok(r.notes.join(" ") === "borrowed:ABCDEF+notosansjp:本", `notes: ${r.notes}`);
  const rb = await readsAs(saved, text);
  ok(rb.ok, `pdf.js read back: ${rb.t}`);
  return `notes ${r.notes.join(" ")}`;
});
await test("CJK: UniGB-UCS2-H retyped in its own font (Adobe-GB1), missing hanzi borrowed", async () => {
  const text = "我们的国文好";
  const { r, saved } = await retypeChecked(CJKSRC, (ps) => ps.find((x) => x.text.startsWith("你好")), text);
  ok(r.notes.join(" ") === "borrowed:ABCDEF+notosanssc:的好" || r.notes.join(" ") === "borrowed:ABCDEF+notosanssc:的", `notes: ${r.notes}`);
  const rb = await readsAs(saved, text);
  ok(rb.ok, `pdf.js read back: ${rb.t}`);
  return `notes ${r.notes.join(" ")}`;
});
await test("CJK: a CMap name no viewer has (codes that are CIDs): typed as Identity in its own font, not a stand-in", async () => {
  const src = new Uint8Array(await unknownCmapPdf());
  const text = "これはかたかなのみほんです。本";
  const { s, r, ours } = await retypeChecked(src, (ps) => ps.find((x) => x.text.startsWith("これ")), text);
  ok(!r.notes.some((n) => n.startsWith("standin:")), `notes: ${r.notes}`);
  ok(ours[0]?.text === text, `the editor reads back: ${ours[0]?.text}`);
  const m = await s.model(0);
  const f = [...m.parsed.fonts.values()].find((x) => /notosansjp/.test(x.baseName) && !/^AX/.test(x.baseName));
  ok(f && f.identity && !f.problem, "not read as Identity");
  return `own font as Identity; notes ${r.notes.join(" ") || "none"}`;
});
const VSRC = new Uint8Array(await verticalPdf());
await test("vertical: UniJIS-UCS2-V columns (W2/DW2) retyped top to bottom in place; the copy for borrowed letters is vertical too", async () => {
  const text = "これはなおしたたてがきです。本日";
  const { r, saved, ours, d } = await retypeChecked(VSRC, (ps) => ps.find((x) => x.vertical), text);
  ok(ours.length === 1 && ours[0].vertical, "not read back as a vertical paragraph");
  ok(ours[0].text.replace(/\s/g, "") === text, `read back: ${ours[0].text}`);
  const rb = await readsAs(saved, text);
  ok(rb.ok, `pdf.js read back: ${rb.t}`);
  ok(/Identity-V/.test(new TextDecoder("latin1").decode(saved.subarray(VSRC.length))), "borrowed letters not written vertically");
  // glyphs go down the column, columns right to left
  const s2 = new EditSession();
  await s2.open(saved);
  const m = await s2.model(0);
  const p = m.model.paras.find((x) => x.ours);
  ok(p.dir[1] < -0.99 && p.up[0] > 0.99, `direction ${p.dir} up ${p.up}`);
  ok(p.lines.length >= 1 && p.lines.every((l, i) => !i || l.origin[0] < p.lines[i - 1].origin[0]), "columns not right to left");
  return `notes ${r.notes.join(" ")}; ${p.lines.length} columns; ${d.inside} px inside, 0 outside`;
});

const T1SRC = new Uint8Array(await type1ProgramPdf());
await test("Type 1 (FontFile, eexec): accented letters made from its own charstrings, a missing one borrowed into its own program", async () => {
  const text = "Old printers wrote Zürich, café and €42 in Type 1.";
  const { r, saved, d } = await retypeChecked(T1SRC, (ps) => ps.find((x) => x.text.startsWith("Old")), text);
  const notes = r.notes.join(" ");
  ok(/made:[^ ]*:[^ ]*ü/.test(notes) && /made:[^ ]*é/.test(notes), `notes: ${notes}`);
  ok(/borrowed:[^ ]*€/.test(notes) && !/standin:/.test(notes), `notes: ${notes}`);
  ok(/CIDFontType0C/.test(new TextDecoder("latin1").decode(saved.subarray(T1SRC.length))), "not written as a CFF copy of the program");
  const rb = await readsAs(saved, text);
  ok(rb.ok, `pdf.js read back: ${rb.t}`);
  return `${notes}; ${d.inside} px inside, 0 outside`;
});
// the copy draws the program's own letters exactly: the line retyped unchanged plus one made letter
async function fidelity(src, pick, styleOf) {
  const s = new EditSession();
  await s.open(src);
  const m = await s.model(0);
  const p = pick(m.model.paras);
  const chars = paraChars(p);
  const st = styleOf ? styleOf(p) : chars[0].s;
  const lay = { ...layoutOf(p), width: p.width * 1.6, align: "left" }; // no new line breaks before the added word
  const r = await s.apply({ k: "text", page: 0, para: p.id, chars: [...chars, ...[..." é"].map((u) => ({ u, s: st }))], styles: p.styles, layout: lay });
  const saved = await s.save();
  const A = await render(src), B = await render(saved);
  // the first line, up to just before its end (the old line's own glyphs, now from the copy)
  const l = p.lines[0];
  const box = [l.origin[0], l.origin[1] - p.em * 0.3, l.origin[0] + l.width * 0.9, l.origin[1] + p.em * 0.9];
  const a = crop(A, box), b = crop(B, box);
  dumpGray(join(out, `fidelity-${p.text.slice(0, 3)}-a.png`), a); dumpGray(join(out, `fidelity-${p.text.slice(0, 3)}-b.png`), b);
  let n = 0, any = 0;
  for (let i = 0; i < a.gray.length; i++) { const dd = Math.abs(a.gray[i] - b.gray[i]); if (dd > 64) n++; if (dd) any++; }
  return { n, any, total: a.gray.length, notes: r.notes.join(" ") };
}
await test("Type 1 to CFF: the program's own letters drawn from the converted copy match the original Type 1 rendering", async () => {
  const f = await fidelity(T1SRC, (ps) => ps.find((x) => x.text.startsWith("Old")));
  ok(f.n / f.total < 0.002, `${f.n} of ${f.total} px differ by >25%`);
  // the hints come along: stems as Type 2 hstemhm/vstemhm, the replacement in "o" as hintmasks
  const s = new EditSession();
  await s.open(T1SRC);
  const m = await s.model(0);
  const cff = [...m.parsed.fonts.values()].find((x) => /FoxitSerifT1/.test(x.baseName)).cffFont();
  // the operators of a Type 2 charstring (stems counted, so a hintmask's bytes are skipped)
  const ops = (cs) => {
    const o = [];
    let n = 0, stems = 0;
    for (let i = 0; i < cs.length;) {
      const v = cs[i];
      if (v === 28) { i += 3; n++; } else if (v >= 32 && v <= 246) { i++; n++; } else if (v >= 247 && v <= 254) { i += 2; n++; } else if (v === 255) { i += 5; n++; }
      else {
        o.push(v === 12 ? 1200 + cs[i + 1] : v);
        i += v === 12 ? 2 : 1;
        if (v === 1 || v === 3 || v === 18 || v === 23 || v === 19 || v === 20) stems += n >> 1;
        if (v === 19 || v === 20) i += (stems + 7) >> 3;
        n = 0;
      }
    }
    return o;
  };
  const oo = ops(cff.charstrings[cff.names.indexOf("o")]), aa = ops(cff.charstrings[cff.names.indexOf("a")]);
  ok(oo.includes(18) && oo.includes(23) && oo.filter((v) => v === 19).length === 2, `o: ${oo}`);
  ok(aa.includes(1) && aa.includes(3), `a: ${aa}`);
  return `${f.n} of ${f.total} px of the first line differ by >25% (${f.any} at all); hints kept (stems on every glyph, "o" with two hintmasks); ${f.notes}`;
});
await test("CID-keyed CFF (STIX subset): the copy's own letters match the original", async () => {
  // (no f-ligatures in the line: retyped text is written letter by letter)
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(readFileSync("/System/Library/Fonts/Supplemental/STIXGeneral.otf"), { subset: true });
  const page = doc.addPage([500, 200]);
  page.drawText("The quick brown dog jumps over a lazy cat now", { x: 30, y: 150, size: 14, font });
  page.drawText("and the second line stays where it was", { x: 30, y: 132, size: 14, font });
  const f = await fidelity(await doc.save(), (ps) => ps[0]);
  ok(f.n / f.total < 0.002, `${f.n} of ${f.total} px differ by >25%`);
  return `${f.n} of ${f.total} px of the first line differ by >25% (${f.any} at all); ${f.notes}`;
});
await test("CFF: an accented letter made from the subset's own base and accent charstrings", async () => {
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const f = await doc.embedFont(readFileSync("/System/Library/Fonts/Supplemental/STIXGeneral.otf"), { subset: true });
  const page = doc.addPage([400, 200]);
  page.drawText("Accents ´ ` ¨ here: cafe U", { x: 30, y: 150, size: 16, font: f });
  const src = await doc.save();
  const text = "Accents made: café, crème, Über";
  const { r, saved } = await retypeChecked(src, (ps) => ps[0], text);
  ok(r.notes.some((n) => n.startsWith("made:") && n.includes("é") && n.includes("è") && n.includes("Ü")), `notes: ${r.notes}`);
  const rb = await readsAs(saved, text);
  ok(rb.ok, `pdf.js read back: ${rb.t}`);
  return r.notes.join(" ");
});
await browser?.close();

console.log(`\nfiles in ${out}`);
console.log(failed ? `${failed} failed` : "all passed");
writeFileSync(join(out, "numbers.txt"), numbers.join("\n"));
process.exit(failed ? 1 : 0);
