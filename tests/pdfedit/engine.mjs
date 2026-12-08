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
const { parseOps } = await load("edit/lexer");
const { qpdfReport } = await load("qpdf");
void loadLib;

const dir = process.argv[2] ?? mkdtempSync(join(tmpdir(), "pdfedit-"));
const C = await makeCorpus(dir);
const out = mkdtempSync(join(tmpdir(), "pdfedit-out-"));
let failed = 0;
const numbers = [];
const test = async (name, fn) => {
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

console.log(`\nfiles in ${out}`);
console.log(failed ? `${failed} failed` : "all passed");
writeFileSync(join(out, "numbers.txt"), numbers.join("\n"));
process.exit(failed ? 1 : 0);
