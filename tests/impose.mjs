// Print and scan helpers (P2-10): N-up, booklet order, blank pages, alternate
// and mix, resize, greyscale and header/footer, checked with pdf.js and pdf-lib.
//
//   node tests/impose.mjs
import { PDFDocument, PDFName, PDFArray, PDFDict, PDFHexString, PDFRawStream, StandardFonts, rgb, cmyk, decodePDFRawStream } from "pdf-lib";
import { load, openPdf, check, eq, nodeCanvas } from "./lib/load.mjs";
import { indexedColorFixture, resizeNavigationFixture } from "./lib/pdf-option-fixtures.mjs";

globalThis.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
nodeCanvas();
const results = { failed: 0 };
const test = check(results);
const ok = (v, what) => {
  if (!v) throw new Error(what);
};
const im = await load("impose");
const { grayscale } = await load("gray");
const { tokens } = await load("content");
const { runTool } = await load("run");
const asFile = (bytes, name = "in.pdf") => new File([bytes], name, { type: "application/pdf" });
const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
const pagesText = async (bytes) => {
  const doc = await openPdf(bytes.slice());
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const items = (await (await doc.getPage(i)).getTextContent()).items.filter((t) => t.str.trim());
    // Left to right, then top to bottom.
    items.sort((a, b) => Math.round(b.transform[5] / 50) - Math.round(a.transform[5] / 50) || a.transform[4] - b.transform[4]);
    out.push(items.map((t) => t.str).join(" "));
  }
  return out;
};

// Pages labelled P1…Pn (or "label" for each), A4 portrait.
async function labelled(n, label = (i) => `P${i}`, size = [595, 842]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= n; i++) {
    const page = doc.addPage(size);
    const text = label(i);
    if (text) page.drawText(text, { x: 200, y: 420, size: 40, font });
  }
  return doc.save();
}

await test("booklet order: 8 pages are two sheets, [8,1] [2,7] and [6,3] [4,5]", async () => {
  eq(JSON.stringify(im.bookletOrder(8)), JSON.stringify([[8, 1], [2, 7], [6, 3], [4, 5]]), "order");
  const [out] = await im.booklet(asFile(await labelled(8)), { paper: "same", binding: "left" });
  const texts = await pagesText(await bytesOf(out.blob));
  eq(JSON.stringify(texts), JSON.stringify(["P8 P1", "P2 P7", "P6 P3", "P4 P5"]), "sides");
  const doc = await PDFDocument.load(await bytesOf(out.blob));
  const { width, height } = doc.getPage(0).getSize();
  ok(width > height && Math.abs(width - 842) < 1, `landscape sheet ${width}×${height}`);
});

await test("booklet and N-up preserve the slot of a real blank PDF page", async () => {
  const source = await labelled(4, (i) => i === 2 ? "" : `P${i}`);
  const src = await PDFDocument.load(source);
  eq(src.getPage(1).node.Contents(), undefined, "blank fixture has no content stream");
  const [book] = await im.booklet(asFile(source), { paper: "same", binding: "left" });
  eq(JSON.stringify(await pagesText(await bytesOf(book.blob))), JSON.stringify(["P4 P1", "P3"]), "blank remains on back left");
  const [many] = await im.nUp(asFile(source), { per: 2, paper: "same", frame: true });
  eq(JSON.stringify(await pagesText(await bytesOf(many.blob))), JSON.stringify(["P1", "P3 P4"]), "blank does not shift other pages");
});
await test("booklet keeps the left/right fold on landscape input and named paper", async () => {
  const input = asFile(await labelled(4, (i) => `P${i}`, [842, 595]));
  for (const [paper, expected] of [["same", [842, 595]], ["a4", [841.89, 595.28]]]) {
    const [out] = await im.booklet(input, { paper, binding: "left" });
    const doc = await openPdf(await bytesOf(out.blob));
    try {
      const page = await doc.getPage(1);
      const [left, bottom, right, top] = page.view;
      ok(Math.abs(right - left - expected[0]) < 0.1 && Math.abs(top - bottom - expected[1]) < 0.1, `landscape ${paper}: ${page.view}`);
      const words = (await page.getTextContent()).items.filter((item) => /^P[14]$/.test(item.str));
      eq(words.map((item) => item.str).join(), "P4,P1", "front order");
      ok(words[0].transform[4] < expected[0] / 2 && words[1].transform[4] > expected[0] / 2, "left and right panels");
    } finally { await (await load("common")).closePdf(doc); }
  }
});
await test("booklet: 6 pages are padded with blanks; right binding reads the other way", async () => {
  const [out] = await im.booklet(asFile(await labelled(6)), { paper: "a4", binding: "right" });
  const texts = await pagesText(await bytesOf(out.blob));
  eq(JSON.stringify(texts), JSON.stringify(["P1", "P2", "P3 P6", "P5 P4"]), "sides");
});

await test("booklet: signatures of one sheet each, only the last padded", async () => {
  const [out] = await runTool("booklet", [asFile(await labelled(10))], { sheetSize: "same", binding: "left", signatureSheets: "1" });
  const texts = await pagesText(await bytesOf(out.blob));
  // 10 pages: signatures 1–4, 5–8 and 9–12 (11 and 12 blank).
  eq(JSON.stringify(texts), JSON.stringify(["P4 P1", "P2 P3", "P8 P5", "P6 P7", "P9", "P10"]), "sides");
  const [one] = await runTool("booklet", [asFile(await labelled(8))], { sheetSize: "same", binding: "left", signatureSheets: "all" });
  eq(JSON.stringify(await pagesText(await bytesOf(one.blob))), JSON.stringify(["P8 P1", "P2 P7", "P6 P3", "P4 P5"]), "all in one, as before");
});

await test("N-up: 4 per sheet, left to right and top to bottom; 2 per sheet on a landscape sheet", async () => {
  const [four] = await im.nUp(asFile(await labelled(6)), { per: 4, paper: "same", frame: true });
  eq(JSON.stringify(await pagesText(await bytesOf(four.blob))), JSON.stringify(["P1 P2 P3 P4", "P5 P6"]), "4-up");
  const [two] = await im.nUp(asFile(await labelled(3)), { per: 2, paper: "a4" });
  const doc = await PDFDocument.load(await bytesOf(two.blob));
  eq(doc.getPageCount(), 2, "sheets");
  const { width, height } = doc.getPage(0).getSize();
  ok(width > height, "landscape");
  const [nine] = await im.nUp(asFile(await labelled(9)), { per: 9, paper: "letter" });
  eq((await pagesText(await bytesOf(nine.blob)))[0], "P1 P2 P3 P4 P5 P6 P7 P8 P9", "9-up");
});

await test("N-up: dense grids with a wide margin keep each placement upright and inside the printable area", async () => {
  const src = asFile(await labelled(5));
  for (const order of ["rows", "columns", "rtl"]) {
    const [out] = await runTool("nUp", [src], { nupPages: "64", sheetSize: "a4", nupMargin: "60", nupOrder: order, nupFrame: true });
    const pdf = await openPdf(await bytesOf(out.blob));
    try {
      eq(pdf.numPages, 1, `${order}: sheet count`);
      const page = await pdf.getPage(1);
      const { width, height } = page.getViewport({ scale: 1 });
      const m = Math.min(60 * 72 / 25.4, Math.min(width, height) / 4);
      const items = (await page.getTextContent()).items.filter((item) => /^P\d+$/.test(item.str));
      eq(items.map((item) => item.str).join(), "P1,P2,P3,P4,P5", `${order}: all original text`);
      for (const item of items) {
        const [a, b, c, d, x, y] = item.transform;
        ok(a > 0 && d > 0 && Math.abs(b) < 0.01 && Math.abs(c) < 0.01, `${order}: ${item.str} remains upright (${item.transform})`);
        ok(x >= m && x + item.width <= width - m && y >= m && y + item.height <= height - m, `${order}: ${item.str} is inside the margin`);
      }
      const [[, , , , x1, y1], [, , , , x2, y2]] = items.map((item) => item.transform);
      ok(order === "rtl" ? x1 > x2 : order === "columns" ? y1 > y2 : x2 > x1, `${order}: first two cells are placed in the selected direction`);
    } finally { await (await load("common")).closePdf(pdf); }
  }
});

await test("N-up: a landscape cover doesn't decide the grid for portrait pages", async () => {
  const src = await PDFDocument.load(await labelled(4));
  src.getPage(0).setSize(842, 595);
  const [two] = await im.nUp(asFile(await src.save()), { per: 2, paper: "a4" });
  const { width, height } = (await PDFDocument.load(await bytesOf(two.blob))).getPage(0).getSize();
  // Portrait pages two to a sheet go side by side on a landscape sheet.
  ok(width > height, `sheet ${width}×${height}`);
});

await test("N-up: page order down the columns and right to left; a margin of none or in mm", async () => {
  const text = async (o) => (await pagesText(await bytesOf((await im.nUp(asFile(await labelled(4)), { per: 4, paper: "same", ...o }))[0].blob)))[0];
  eq(await text({ order: "columns" }), "P1 P3 P2 P4", "columns");
  eq(await text({ order: "rtl" }), "P2 P1 P4 P3", "right to left");
  // The first cell's page starts nearer the sheet's corner with no margin than with 30 mm.
  const firstX = async (margin) => {
    const [out] = await im.nUp(asFile(await labelled(4)), { per: 4, paper: "same", margin });
    const doc = await openPdf(await bytesOf(out.blob));
    const items = (await (await doc.getPage(1)).getTextContent()).items.filter((t) => t.str === "P1");
    return items[0].transform[4];
  };
  const [none, auto, wide] = [await firstX("none"), await firstX("auto"), await firstX("30")];
  ok(none < auto && auto < wide, `x: none ${none}, auto ${auto}, 30 mm ${wide}`);
});

await test("watermark: a corner mark sits the chosen distance from the edge", async () => {
  const ed = await load("edit");
  const at = async (inset) => {
    const [out] = await ed.watermark(asFile(await labelled(1, () => "")), {
      markType: "text", markText: "MARK", fontSize: 20, color: "#000000", imageScale: 40, position: "bottom-left",
      mosaic: false, opacity: 100, rotation: 0, layer: "over", pageRange: "", inset,
    });
    const doc = await openPdf(await bytesOf(out.blob));
    const item = (await (await doc.getPage(1)).getTextContent()).items.find((t) => t.str.includes("MARK"));
    return item.transform[4];
  };
  const [def, zero, far] = [await at(undefined), await at(0), await at(50)];
  ok(zero < def && def < far, `x: default ${def}, 0 mm ${zero}, 50 mm ${far}`);
  // 50 mm is 141.7 pt further in than 0 mm.
  ok(Math.abs(far - zero - (50 / 25.4) * 72) < 1, `moved ${far - zero}`);
});

await test("N-up keeps a rotated page upright", async () => {
  const src = await PDFDocument.load(await labelled(2));
  src.getPage(1).setRotation({ type: "degrees", angle: 90 });
  const [out] = await im.nUp(asFile(await src.save()), { per: 2, paper: "same" });
  const pdf = await openPdf(await bytesOf(out.blob));
  const items = (await (await pdf.getPage(1)).getTextContent()).items.filter((t) => t.str === "P2");
  const [a, b] = items[0].transform;
  // Shown turned a quarter: the text runs downwards on the sheet, as it did on the page.
  ok(Math.abs(a) < 0.01 && b < 0, `transform ${items[0].transform}`);
});

await test("remove blank pages: exactly the two blank ones go, a page with one short word stays", async () => {
  const label = (i) => (i === 2 || i === 5 ? "" : i === 4 ? "ok" : `Page ${i} has text`);
  const doc = await PDFDocument.load(await labelled(6, label));
  // A page number in the bottom margin doesn't make a page "not blank".
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.getPage(4).drawText("5", { x: 290, y: 20, size: 10, font });
  const [out] = await im.removeBlank(asFile(await doc.save()), { level: "normal" });
  eq(out.note, "blankRemoved:2", "note");
  eq(JSON.stringify(await pagesText(await bytesOf(out.blob))), JSON.stringify(["Page 1 has text", "Page 3 has text", "ok", "Page 6 has text"]), "pages kept");
});

await test("remove blank pages: none blank gives the file back; all blank is an error", async () => {
  const [same] = await im.removeBlank(asFile(await labelled(2)), { level: "strict" });
  eq(same.note, "blankNone", "note");
  let code;
  await im.removeBlank(asFile(await labelled(2, () => "")), { level: "normal" }).catch((e) => (code = e.code));
  eq(code, "all_blank", "error");
});

await test("alternate and mix: fronts and reversed backs interleave", async () => {
  const fronts = asFile(await labelled(3, (i) => `F${i}`), "fronts.pdf");
  const backs = asFile(await labelled(3, (i) => `B${4 - i}`), "backs.pdf");
  const [out] = await im.mix([fronts, backs], { reverse: true });
  eq(JSON.stringify(await pagesText(await bytesOf(out.blob))), JSON.stringify(["F1", "B1", "F2", "B2", "F3", "B3"]), "order");
  const [plain] = await im.mix([asFile(await labelled(3, (i) => `A${i}`)), asFile(await labelled(1, () => "Z"))], { reverse: false });
  eq(JSON.stringify(await pagesText(await bytesOf(plain.blob))), JSON.stringify(["A1", "Z", "A2", "A3"]), "uneven");
});

await test("mix: first/second block sizes and reversals do not apply to later PDFs", async () => {
  const a = asFile(await labelled(4, (i) => `A${i}`));
  const b = asFile(await labelled(3, (i) => `B${i}`));
  const c = asFile(await labelled(4, (i) => `C${i}`));
  const [out] = await runTool("mix", [a, b, c], { mixReverse: true, mixReverseFirst: true, mixStep: 2, mixStep2: 3 });
  eq((await pagesText(await bytesOf(out.blob))).join(" "), "A4 A3 B3 B2 B1 C1 A2 A1 C2 C3 C4", "complete output order");
});

await test("resize: custom dimensions stay exact for every rotation and orientation setting", async () => {
  const src = await PDFDocument.create();
  for (const [w, h, angle] of [[595, 842, 0], [842, 595, 0], [842, 595, 90], [595, 842, 270]]) {
    const p = src.addPage([w, h]);
    p.setRotation({ type: "degrees", angle });
    p.drawText("keep me", { x: 25, y: 40 });
  }
  const input = asFile(await src.save());
  for (const orientation of ["auto", "portrait", "landscape"]) {
    const [out] = await runTool("resize", [input], { pageSize: "custom", pageWidth: 200, pageHeight: 100, orientation });
    const doc = await openPdf(await bytesOf(out.blob));
    for (let n = 1; n <= 4; n++) {
      const page = await doc.getPage(n);
      const { width, height } = page.getViewport({ scale: 1 });
      ok(Math.abs(width - 200 * 72 / 25.4) < 0.02 && Math.abs(height - 100 * 72 / 25.4) < 0.02, `${orientation}, page ${n}: ${width}x${height}`);
      ok((await page.getTextContent()).items.some((item) => item.str === "keep me"), `page ${n} retains its content`);
    }
  }
});
await test("resize: the old crop still clips artwork when larger paper adds margins", async () => {
  const pdf = await PDFDocument.create(), page = pdf.addPage([400, 300]);
  page.setCropBox(100, 50, 200, 200);
  page.drawRectangle({ x: 20, y: 100, width: 60, height: 50, color: rgb(1, 0, 0) });
  page.drawRectangle({ x: 125, y: 100, width: 50, height: 50, color: rgb(0, 1, 0) });
  const [out] = await im.resize(asFile(await pdf.save()), { paper: "200x200mm", noUp: true });
  const doc = await openPdf(await bytesOf(out.blob));
  const first = await doc.getPage(1);
  const viewport = first.getViewport({ scale: 1 });
  const { createCanvas } = await import("@napi-rs/canvas");
  const ctx = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height)).getContext("2d");
  await first.render({ canvasContext: ctx, viewport }).promise;
  const offsetX = (viewport.width - 200) / 2 - 100;
  const offsetY = (viewport.height - 200) / 2 - 50;
  const sample = (x, y) => Array.from(ctx.getImageData(Math.round(x + offsetX), Math.round(viewport.height - y - offsetY), 1, 1).data).join(",");
  eq(sample(50, 125), "255,255,255,255", "art outside source crop stays hidden");
  eq(sample(150, 125), "0,255,0,255", "visible artwork stays on the sheet");
});
await test("resize: a Letter page becomes A4 with its text and its link moved along", async () => {
  const doc = await PDFDocument.load(await labelled(1, () => "Hello", [612, 792]));
  const page = doc.getPage(0);
  const link = doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 612, 792], A: { S: "URI", URI: "https://example.com" } }));
  page.node.set(PDFName.of("Annots"), doc.context.obj([link]));
  const landscape = doc.addPage([792, 612]);
  void landscape;
  const [out] = await im.resize(asFile(await doc.save()), { paper: "a4" });
  const res = await PDFDocument.load(await bytesOf(out.blob));
  const [p1, p2] = res.getPages();
  eq(p1.getSize().width.toFixed(1) + "x" + p1.getSize().height.toFixed(1), "595.3x841.9", "A4 portrait");
  eq(p2.getSize().width.toFixed(1) + "x" + p2.getSize().height.toFixed(1), "841.9x595.3", "A4 landscape");
  const rect = res.context.lookup(p1.node.Annots().get(0)).lookup(PDFName.of("Rect")).asArray().map((x) => Math.round(x.asNumber()));
  // Scaled by 595.28/612 and centred vertically.
  eq(JSON.stringify(rect), JSON.stringify([0, 36, 595, 806]), "link rect");
  eq((await pagesText(await bytesOf(out.blob)))[0], "Hello", "text");
});

// Every content stream's colour operators, and every image's colour space.
async function colourUse(bytes) {
  const doc = await PDFDocument.load(bytes);
  const ops = [];
  const spaces = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const sub = String(obj.dict.get(PDFName.of("Subtype")));
    if (sub === "/Image") { spaces.push(String(obj.dict.get(PDFName.of("ColorSpace")))); continue; }
    if (sub !== "/Form" && obj.dict.has(PDFName.of("Type")) && !obj.dict.has(PDFName.of("BBox"))) continue;
    let b;
    try { b = decodePDFRawStream(obj).decode(); } catch { continue; }
    let nums = 0;
    for (const t of tokens(b)) {
      if ("num" in t) { nums++; continue; }
      if ("op" in t) {
        if (["rg", "RG", "k", "K"].includes(t.op) || (["sc", "scn", "SC", "SCN"].includes(t.op) && nums > 1)) ops.push(t.op);
      }
      if ("inline" in t) spaces.push(String(t.inline.CS ?? t.inline.ColorSpace));
      if (!("num" in t)) nums = "name" in t ? nums : 0;
    }
  }
  return { ops, spaces };
}

await test("resize: preserves view coordinates in links and named destinations", async () => {
  const src = asFile(await resizeNavigationFixture());
  const [out] = await runTool("resize", [src], { pageSize: "a4", orientation: "portrait", margin: 0, resizeNoUp: true });
  const doc = await PDFDocument.load(await bytesOf(out.blob));
  const [source, target] = doc.getPages();
  const n = (name) => PDFName.of(name);
  const link = source.node.Annots().lookup(0, PDFDict).lookup(n("Dest"), PDFArray);
  eq(link.get(0).toString(), target.ref.toString(), "linked page");
  ok(Math.abs(link.get(2).asNumber() - 360.945) < 0.01 && Math.abs(link.get(3).asNumber() - 157.64) < 0.01, "the link moves with the target content");
  eq(doc.catalog.lookup(n("OpenAction"), PDFArray).toString(), link.toString(), "shared view stays in sync");
});

await test("greyscale: no RGB or CMYK image and no colour operator left; the text stays", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([400, 400]);
  page.drawText("Red text", { x: 40, y: 340, size: 20, font, color: rgb(1, 0, 0) });
  page.drawRectangle({ x: 40, y: 200, width: 100, height: 100, color: cmyk(0, 1, 1, 0), borderColor: rgb(0, 0, 1), borderWidth: 3 });
  // An RGB picture, Flate-compressed, 64×64.
  const w = 64, h = 64, px = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) { px[i * 3] = (i * 7) % 256; px[i * 3 + 1] = 128; px[i * 3 + 2] = 255 - (i % 256); }
  const img = doc.context.register(doc.context.flateStream(px, { Type: "XObject", Subtype: "Image", Width: w, Height: h, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }));
  // A palette over RGB, an ICC-less CalRGB-free sc colour, an axial shading and a form.
  const shading = doc.context.obj({ ShadingType: 2, ColorSpace: "DeviceRGB", Coords: [0, 0, 100, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: [1, 0, 0], C1: [0, 0, 1], N: 1 } });
  const form = doc.context.register(doc.context.stream("0 1 0 rg 0 0 20 20 re f", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 20, 20], Resources: {} }));
  const res = page.node.Resources();
  res.set(PDFName.of("XObject"), doc.context.obj({ Im9: img, Fm9: form }));
  res.set(PDFName.of("Shading"), doc.context.obj({ Sh9: shading }));
  res.set(PDFName.of("ColorSpace"), doc.context.obj({ CS9: "DeviceRGB", CS8: ["Indexed", "DeviceRGB", 1, PDFHexString.of("ff000000ff00")] }));
  const extra = "q /CS9 cs 0.2 0.4 0.6 sc 200 200 50 50 re f Q q /CS9 CS 1 1 0 SC 200 100 m 300 100 l S Q q 150 0 0 150 220 20 cm /Im9 Do Q q 200 300 cm /Fm9 Do Q q 0 0 100 50 re W n /Sh9 sh Q " +
    "q /CS8 cs 1 sc 10 10 20 20 re f Q q 10 0 0 10 350 350 cm BI /W 2 /H 1 /BPC 8 /CS /RGB ID \xff\x00\x00\x00\xff\x00 EI Q";
  page.node.addContentStream(doc.context.register(doc.context.stream(Buffer.from(extra, "latin1"))));
  const before = await colourUse(await doc.save());
  ok(before.ops.length >= 4 && before.spaces.includes("/DeviceRGB"), `fixture: ${JSON.stringify(before)}`);
  const [out] = await grayscale(asFile(await doc.save()));
  const bytes = await bytesOf(out.blob);
  const after = await colourUse(bytes);
  ok(!after.ops.some((op) => ["rg", "RG", "k", "K", "sc", "scn", "SC", "SCN"].includes(op)), `colour operators left: ${after.ops}`);
  ok(!after.spaces.some((s) => /RGB|CMYK/.test(s)), `colour images left: ${after.spaces}`);
  const res2 = (await PDFDocument.load(bytes)).getPage(0).node.Resources();
  const sh = res2.lookup(PDFName.of("Shading")).lookup(PDFName.of("Sh9"));
  eq(String(sh.get(PDFName.of("ColorSpace"))), "/DeviceGray", "shading space");
  const pal = res2.lookup(PDFName.of("ColorSpace")).lookup(PDFName.of("CS8"));
  eq(String(pal.get(1)), "/DeviceGray", "palette base");
  eq(out.note, undefined, "nothing left over");
  eq((await pagesText(bytes))[0], "Red text", "text");
});

await test("greyscale: red text becomes the grey of its lightness", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([200, 200]).drawText("x", { x: 10, y: 10, size: 20, font, color: rgb(1, 0, 0) });
  const [out] = await grayscale(asFile(await doc.save()));
  const d = await PDFDocument.load(await bytesOf(out.blob));
  const content = d.getPage(0).node.Contents();
  const s = Buffer.from(decodePDFRawStream(content instanceof PDFArray ? d.context.lookup(content.get(0)) : d.context.lookup(d.getPage(0).node.get(PDFName.of("Contents")))).decode()).toString("latin1");
  ok(/0\.299 g/.test(s), s.slice(0, 200));
});

await test("greyscale with pictures kept: text turns grey, the photo stays in colour", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([300, 300]);
  page.drawText("Red text", { x: 20, y: 260, size: 20, font, color: rgb(1, 0, 0) });
  const w = 8, h = 8, px = Buffer.alloc(w * h * 3, 0);
  for (let i = 0; i < w * h; i++) px[i * 3] = 255;
  const img = doc.context.register(doc.context.flateStream(px, { Type: "XObject", Subtype: "Image", Width: w, Height: h, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }));
  page.node.Resources().set(PDFName.of("XObject"), doc.context.obj({ Im1: img }));
  page.node.addContentStream(doc.context.register(doc.context.stream("q 100 0 0 100 20 20 cm /Im1 Do Q q 10 0 0 10 200 200 cm BI /W 1 /H 1 /BPC 8 /CS /RGB ID \xff\x00\x00 EI Q")));
  const [out] = await grayscale(asFile(await doc.save()), undefined, { images: false });
  const after = await colourUse(await bytesOf(out.blob));
  ok(!after.ops.some((op) => ["rg", "RG", "k", "K"].includes(op)), `colour operators left: ${after.ops}`);
  ok(after.spaces.some((s) => /RGB/.test(s)), `the photo lost its colour: ${after.spaces}`);
});

await test("greyscale with pictures kept: an indexed image keeps its palette while shared vector ink turns grey", async () => {
  const input = await indexedColorFixture();
  const pixels = async (bytes) => {
    const pdf = await openPdf(bytes.slice());
    try {
      const p = await pdf.getPage(1), viewport = p.getViewport({ scale: 1 });
      const { createCanvas } = await import("@napi-rs/canvas");
      const canvasContext = createCanvas(viewport.width, viewport.height).getContext("2d");
      await p.render({ canvasContext, viewport }).promise;
      return [40, 110].map((x) => [...canvasContext.getImageData(x, 60, 1, 1).data].slice(0, 3));
    } finally { await (await load("common")).closePdf(pdf); }
  };
  const [[r, g, b], sourceVector] = await pixels(input);
  ok(g > r + 80 && g > b + 80 && sourceVector[1] > sourceVector[0] + 80, "fixture starts with green image and vector pixels");
  const [keep] = await runTool("grayscale", [asFile(input)], { grayImages: false });
  const [photo, vector] = await pixels(await bytesOf(keep.blob));
  eq(photo.join(), [r, g, b].join(), "indexed photo retains original colour");
  ok(vector[0] > 50 && vector[0] < 200 && vector[0] === vector[1] && vector[1] === vector[2], `vector turned grey: ${vector}`);
  const [all] = await runTool("grayscale", [asFile(input)], { grayImages: true });
  for (const color of await pixels(await bytesOf(all.blob))) {
    ok(color[0] === color[1] && color[1] === color[2], `both image and vector turned grey: ${color}`);
  }
});

await test("header and footer: filled in on the chosen pages", async () => {
  const [out] = await runTool("headerFooter", [asFile(await labelled(3), "minutes.pdf")], { hfHeader: "{filename}", hfFooter: "{page} / {pages}", hfAlign: "right", pageRange: "", hfSkipFirst: 1, fontSize: 10, color: "#000000" });
  const texts = await pagesText(await bytesOf(out.blob));
  eq(texts[0], "P1", "first page skipped");
  ok(/minutes/.test(texts[1]) && /2 \/ 3/.test(texts[1]) && /3 \/ 3/.test(texts[2]), JSON.stringify(texts));
});

await test("header and footer: {page} counts from a start number, in a number style", async () => {
  const [out] = await runTool("headerFooter", [asFile(await labelled(3), "minutes.pdf")], { hfHeader: "", hfFooter: "{page} of {pages}", hfAlign: "center", pageRange: "", hfSkipFirst: 0, fontSize: 10, color: "#000000", startAt: 4, numberStyle: "i" });
  const texts = await pagesText(await bytesOf(out.blob));
  ok(/iv of vi/.test(texts[0]) && /v of vi/.test(texts[1]) && /vi of vi/.test(texts[2]), JSON.stringify(texts));
});

await test("N-up: any count a sheet (6 and 16), on a custom paper size", async () => {
  const [six] = await im.nUp(asFile(await labelled(7)), { per: 6, paper: "a4" });
  const texts = await pagesText(await bytesOf(six.blob));
  eq(texts.length, 2, "sheets");
  eq(texts[0].split(" ").length, 6, `6 on the first sheet: ${texts[0]}`);
  ok(texts[0].startsWith("P1 P2") && texts[1] === "P7", JSON.stringify(texts));
  // 16 on a 300 x 200 mm sheet: the sheet is that size (either way round).
  const [sixteen] = await runTool("nUp", [asFile(await labelled(16))], { nupPages: "16", sheetSize: "custom", pageWidth: 300, pageHeight: 200 });
  const doc = await PDFDocument.load(await bytesOf(sixteen.blob));
  eq(doc.getPageCount(), 1, "one sheet");
  const { width, height } = doc.getPage(0).getSize();
  const mm = [width, height].map((v) => Math.round((v / 72) * 25.4)).sort((a, b) => a - b);
  eq(JSON.stringify(mm), JSON.stringify([200, 300]), "custom sheet in mm");
  eq((await pagesText(await bytesOf(sixteen.blob)))[0].split(" ").length, 16, "16 pages");
});

await test("resize and booklet: a custom paper size in millimetres", async () => {
  const [out] = await runTool("resize", [asFile(await labelled(2))], { pageSize: "custom", pageWidth: 100, pageHeight: 150 });
  const page = (await PDFDocument.load(await bytesOf(out.blob))).getPage(0);
  const { width, height } = page.getSize();
  eq([width, height].map((v) => Math.round((v / 72) * 25.4)).join("x"), "100x150", "resized page");
  eq(JSON.stringify(await pagesText(await bytesOf(out.blob))), JSON.stringify(["P1", "P2"]), "text kept");
  const [book] = await runTool("booklet", [asFile(await labelled(4))], { sheetSize: "custom", pageWidth: 420, pageHeight: 297, binding: "left" });
  const sheet = (await PDFDocument.load(await bytesOf(book.blob))).getPage(0).getSize();
  eq(Math.round((Math.max(sheet.width, sheet.height) / 72) * 25.4), 420, "booklet sheet");
});

await test("remove blank pages: a custom ink limit decides what is blank", async () => {
  const label = (i) => (i === 2 ? "" : i === 3 ? "ok" : `Page ${i} has text`);
  const src = await labelled(3, label);
  // A generous limit counts the page with one short word as blank too; a zero limit keeps every page with any ink.
  const [lenient] = await runTool("removeBlank", [asFile(src)], { blankLevel: "custom", blankInk: 0.1 });
  eq(lenient.note, "blankRemoved:2", "0.1% of the page");
  const [strict] = await runTool("removeBlank", [asFile(src)], { blankLevel: "custom", blankInk: 0 });
  eq(strict.note, "blankRemoved:1", "no ink at all");
});

await test("remove blank pages: a mark at the very edge counts only when edges are read", async () => {
  const { PDFDocument, rgb } = await import("pdf-lib");
  const d = await PDFDocument.create();
  d.addPage([400, 600]).drawText("Page one", { x: 100, y: 300, size: 20 });
  // A punch hole: a dark dot within 4% of the left edge, nothing else.
  d.addPage([400, 600]).drawCircle({ x: 8, y: 300, size: 6, color: rgb(0, 0, 0) });
  const src = await d.save();
  const [ignored] = await runTool("removeBlank", [asFile(src)], { blankLevel: "normal" });
  eq(ignored.note, "blankRemoved:1", "edges ignored by default");
  const [read] = await runTool("removeBlank", [asFile(src)], { blankLevel: "custom", blankInk: 0, blankEdges: false });
  eq(read.note, "blankNone", "the dot keeps the page when edges are read");
});

await test("split: several files in one run, each split the same way", async () => {
  const outs = await runTool("split", [asFile(await labelled(4), "a.pdf"), asFile(await labelled(2), "b.pdf"), asFile(await labelled(1), "c.pdf")], { splitMode: "ranges", ranges: "1-2", mergeRanges: false });
  // A range past a file's end stops at its last page, as for one file.
  eq(outs.map((o) => o.name).join(","), "a-1-2.pdf,b-1-2.pdf,c-1.pdf", "a part from each file");
  const bad = await runTool("split", [asFile(await labelled(4), "a.pdf"), asFile(await labelled(1), "c.pdf")], { splitMode: "ranges", ranges: "3-4", mergeRanges: false });
  eq(bad.map((o) => o.name).join(","), "a-3-4.pdf", "the file the range misses gives nothing");
  eq((bad[0].skipped ?? []).map((x) => x.file).join(","), "c.pdf", "and is listed as skipped");
});

await test("page numbers and header/footer take a margin in millimetres", async () => {
  const pos = async (margin) => {
    const [out] = await runTool("headerFooter", [asFile(await labelled(1, () => ""))], { hfHeader: "", hfFooter: "FOOT", hfAlign: "center", pageRange: "", hfSkipFirst: 0, fontSize: 10, color: "#000000", margin });
    const pdf = await openPdf(await bytesOf(out.blob));
    return (await (await pdf.getPage(1)).getTextContent()).items.find((t) => t.str === "FOOT").transform[5];
  };
  const y = await pos("40");
  ok(Math.abs(y - (40 / 25.4) * 72) < 2, `40 mm footer at y ${y}`);
  ok(y > (await pos("small")), "further in than the small preset");
});

await test("the tools run through runTool as a workflow step does", async () => {
  const src = asFile(await labelled(4));
  for (const [id, o] of [["nUp", { nupPages: "4", sheetSize: "same" }], ["booklet", { sheetSize: "a4", binding: "left" }], ["resize", { pageSize: "letter" }], ["grayscale", {}], ["removeBlank", { blankLevel: "normal" }]]) {
    const [out] = await runTool(id, [src], o);
    ok(out.blob.size > 300, `${id}: ${out.blob.size} bytes`);
  }
  const [mixed] = await runTool("mix", [src, asFile(await labelled(1, () => "Z"))], { mixReverse: false });
  eq((await PDFDocument.load(await bytesOf(mixed.blob))).getPageCount(), 5, "mix");
});

console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);
