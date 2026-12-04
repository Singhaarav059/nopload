// Edit PDF stamps (src/lib/pdf/stamplayout.ts, edit.ts): a box, a double box
// or a round seal, with up to three lines under the word (a name, a company,
// a date), drawn inside the stamp in order; a plain stamp is drawn as before.
//
//   node tests/stamp-templates.mjs
import { load, refOpen, fileOf } from "./robustness/env.mjs";

const { PDFDocument, PDFArray, PDFRawStream, StandardFonts, decodePDFRawStream, degrees } = await import("pdf-lib");
const { editPdf } = await load("edit");
const { stampLayout, stampSize, stampLines } = await load("stamplayout");
const results = { failed: 0 };
async function test(name, fn) {
  try {
    await fn();
    console.log(`ok    ${name}`);
  } catch (e) {
    results.failed++;
    console.log(`FAIL  ${name}: ${e.message}`);
  }
}
const assert = (ok, what) => { if (!ok) throw new Error(what); };

async function blank(rotate = 0) {
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Helvetica);
  const p = d.addPage([612, 792]);
  p.drawText("BODY", { x: 72, y: 700, size: 12, font });
  if (rotate) p.setRotation(degrees(rotate));
  return fileOf(await d.save(), "doc.pdf");
}

// A stamp at (x, y) points from the top left, of w × h points, on a 612 × 792 page.
const stamp = (o) => {
  const [w, h] = o.size ?? stampSize(o.shape, stampLines(o.sub).length);
  return { id: "s", page: 0, kind: "stamp", x: 100 / 612, y: 100 / 792, w: w / 612, h: h / 792, color: "#2f6fed", text: o.text ?? "Received", ...(o.shape ? { shape: o.shape } : {}), ...(o.sub ? { sub: o.sub } : {}) };
};

async function save(items, rotate) {
  const [out] = await editPdf(await blank(rotate), items, "edited");
  return new Uint8Array(await out.blob.arrayBuffer());
}

async function content(bytes) {
  const d = await PDFDocument.load(bytes);
  const c = d.getPages()[0].node.Contents();
  const refs = c instanceof PDFArray ? c.asArray() : [c];
  return refs.map((r) => {
    const s = d.context.lookup(r);
    return s instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(s).decode()).toString("latin1") : "";
  }).join("\n");
}

// Text pieces with their baseline, in points from the page's bottom.
async function words(bytes) {
  const doc = await refOpen(bytes);
  const items = (await (await doc.getPage(1)).getTextContent()).items.filter((i) => i.str.trim());
  await doc.loadingTask.destroy();
  return items.map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width }));
}
const count = (s, re) => (s.match(re) ?? []).length;
// pdf-lib draws a box as a closed path of four corners (m l l l h), a ring as four curves.
const BOX = /\bm\n[^\n]* l\n[^\n]* l\n[^\n]* l\nh\nS/g;

await test("a plain stamp is one box and the word in capitals, as before", async () => {
  const bytes = await save([stamp({ size: [150, 44] })]);
  const c = await content(bytes);
  assert(count(c, BOX) === 1, `rectangles: ${count(c, BOX)}`);
  assert(count(c, /\bc\b/g) === 0, "curves in a box stamp");
  const w = await words(bytes);
  const word = w.find((i) => i.str === "RECEIVED");
  assert(word, `words: ${w.map((i) => i.str)}`);
  // Centred in the box: 100..250 across, 648..692 up.
  assert(Math.abs(word.x + word.w / 2 - 175) < 1.5, `centre ${word.x + word.w / 2}`);
  assert(word.y > 648 && word.y < 692, `baseline ${word.y}`);
  // Same size as before this change: 0.55 of the height.
  const L = stampLayout("RECEIVED", "", "box", 150, 44);
  assert(Math.abs(L.rows[0].size - 44 * 0.552) < 0.1 && Math.abs(L.border - 3.08) < 0.01, `size ${L.rows[0].size}, border ${L.border}`);
});

await test("a double box draws two outlines, the inner one thinner", async () => {
  const c = await content(await save([stamp({ shape: "double" })]));
  assert(count(c, BOX) === 2, `rectangles: ${count(c, BOX)}`);
  const widths = [...c.matchAll(/([\d.]+) w\b/g)].map((m) => Number(m[1]));
  assert(widths.length >= 2 && Math.min(...widths) < Math.max(...widths), `line widths ${widths}`);
});

await test("a round seal draws two rings (curves, no rectangle)", async () => {
  const c = await content(await save([stamp({ shape: "round" })]));
  assert(count(c, BOX) === 0, "a rectangle in a seal");
  assert(count(c, /\bc\b/g) === 8, `curves: ${count(c, /\bc\b/g)}`);
});

for (const shape of ["box", "double", "round"]) {
  await test(`${shape}: the word, then each line under it, in order, inside the stamp`, async () => {
    const sub = "Jane Roe\nAcme Ltd\n04.12.2026";
    const it = stamp({ shape, sub });
    const [W, H] = stampSize(shape, 3);
    const w = await words(await save([it]));
    const ys = ["RECEIVED", "Jane Roe", "Acme Ltd", "04.12.2026"].map((s) => {
      const f = w.find((i) => i.str === s);
      assert(f, `missing ${s}: ${w.map((i) => i.str)}`);
      assert(f.x >= 100 && f.x + f.w <= 100 + W, `${s} spills across: ${f.x}..${f.x + f.w}`);
      return f.y;
    });
    for (let i = 1; i < ys.length; i++) assert(ys[i] < ys[i - 1], `order ${ys}`);
    assert(ys[0] < 692 && ys.at(-1) > 692 - H, `outside the stamp: ${ys}, ${692 - H}..692`);
  });
}

await test("a seal's lines fit inside its ring, long ones drawn smaller", async () => {
  const [W, H] = stampSize("round", 2);
  const L = stampLayout("CONFIDENTIAL", "A very long company name, Private Limited\n04.12.2026", "round", W, H);
  for (const r of L.rows) {
    const dy = Math.abs(r.cy - H / 2) + r.size / 2;
    const ring = H / 2 - L.inner.inset;
    const chord = 2 * Math.sqrt(ring * ring - dy * dy);
    assert(r.maxWidth < chord, `${r.text}: ${r.maxWidth} wider than the chord ${chord}`);
  }
  const w = await words(await save([stamp({ shape: "round", text: "Confidential", sub: "A very long company name, Private Limited\n04.12.2026" })]));
  const long = w.find((i) => i.str.startsWith("A very long"));
  assert(long && long.w <= L.rows[1].maxWidth + 0.5, `long line ${long?.w} > ${L.rows[1].maxWidth}`);
});

await test("up to 3 lines: a 4th is left out; blank lines don't count", async () => {
  assert(stampLines("a\n\n b \nc\nd").join("|") === "a|b|c", stampLines("a\n\n b \nc\nd").join("|"));
  const w = await words(await save([stamp({ sub: "one\ntwo\nthree\nfour" })]));
  assert(w.some((i) => i.str === "three") && !w.some((i) => i.str === "four"), w.map((i) => i.str).join(","));
});

await test("lines with no word: just the lines, still in the stamp", async () => {
  const w = await words(await save([stamp({ text: "", sub: "Checked by J. Roe" })]));
  const f = w.find((i) => i.str === "Checked by J. Roe");
  assert(f && f.y < 692 && f.y > 692 - stampSize("box", 1)[1], JSON.stringify(f));
});

await test("an empty stamp draws nothing", async () => {
  const c = await content(await save([stamp({ text: "  " })]));
  assert(count(c, BOX) === 0, "drew an empty box");
});

await test("default sizes: a box grows by line, a seal stays round", async () => {
  const [w0, h0] = stampSize("box", 0), [, h2] = stampSize("box", 2), [rw, rh] = stampSize("round", 1);
  assert(w0 === 150 && h0 === 44 && h2 > h0 && rw === rh, `${w0}x${h0}, ${h2}, ${rw}x${rh}`);
});

await test("on a page turned 90°, the seal's words still come out", async () => {
  const w = await words(await save([stamp({ shape: "round", sub: "04.12.2026" })], 90));
  assert(w.some((i) => i.str === "RECEIVED") && w.some((i) => i.str === "04.12.2026"), w.map((i) => i.str).join(","));
});

console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);
