// Redaction boxes on turned text: a page turned with /Rotate, text drawn with
// a rotation in its text matrix (a stamp at 30°, a label up the margin), and
// both at once. The box a search makes must cover every glyph it found, as
// the editor shows it (fractions of the page as seen) and as it is burned
// into the result (black where the glyphs were, the text gone, the words
// beside it kept), and stay close to the text rather than swallow the page.
//
//   node tests/redact-rotated.mjs
import { createRequire } from "node:module";
import { join } from "node:path";
import { PDFDocument, StandardFonts, degrees } from "pdf-lib";
import { load, openPdf, check, root, nodeCanvas } from "./lib/load.mjs";

globalThis.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
const { createCanvas } = createRequire(join(root, "package.json"))("@napi-rs/canvas");
// Pages with a turned box are drawn as images: a Node canvas stands in for the browser's.
nodeCanvas();
const { redact, findMatches, searchPattern, searchable } = await load("security");
const results = { failed: 0 };
const test = check(results);
const ok = (v, what) => {
  if (!v) throw new Error(what);
};

const W = 500, H = 400, SIZE = 14;
const BEFORE = "Name: ", SECRET = "SECRET-4471", AFTER = " filed";

// One page, `rotate` its /Rotate, the line drawn at (x, y) turned `angle`
// degrees counter-clockwise (pdf-lib's rotate: the text matrix). Returns the
// file and the secret's glyphs as a quad in PDF user space: along the
// baseline from the secret's first character to its last, and across it
// from the baseline to the capital height (Helvetica's is 718/1000).
async function build({ rotate = 0, angle = 0, x = 120, y = 180, box }) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([W, H]);
  if (box) page.setCropBox(...box);
  page.setRotation(degrees(rotate));
  page.drawText(BEFORE + SECRET + AFTER, { x, y, size: SIZE, font, rotate: degrees(angle) });
  const u0 = font.widthOfTextAtSize(BEFORE, SIZE);
  const u1 = u0 + font.widthOfTextAtSize(SECRET, SIZE);
  const [c, s] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  // A point of the glyphs: u along the baseline, v up from it.
  const at = (u, v) => [x + u * c - v * s, y + u * s + v * c];
  return { bytes: new Uint8Array(await doc.save()), at, u0, u1, cap: 0.718 * SIZE };
}

// User space → fractions of the page as seen (top-left origin), by hand from
// /Rotate (clockwise) and the visible box, without the code under test.
function toSeen(rotate, [bx, by, bw, bh]) {
  const vw = rotate % 180 ? bh : bw, vh = rotate % 180 ? bw : bh;
  return ([X, Y]) => {
    const [px, py] = [X - bx, Y - by];
    // (vx, vy): points from the visual bottom-left.
    const [vx, vy] = rotate === 90 ? [py, bw - px] : rotate === 180 ? [bw - px, bh - py] : rotate === 270 ? [bh - py, px] : [px, py];
    return [vx / vw, 1 - vy / vh];
  };
}

// Points spread over the glyphs, a little inside their outline.
function inkPoints({ at, u0, u1, cap }) {
  const pts = [];
  const inset = SIZE * 0.04;
  for (let i = 0; i <= 12; i++)
    for (let j = 0; j <= 4; j++) pts.push(at(u0 + inset + ((u1 - u0 - 2 * inset) * i) / 12, inset + ((cap - 2 * inset) * j) / 4));
  return pts;
}

const inside = (r, [fx, fy], e = 1e-6) => fx >= r.x - e && fx <= r.x + r.w + e && fy >= r.y - e && fy <= r.y + r.h + e;
function inPoly(q, [fx, fy]) {
  let c = false;
  for (let i = 0, j = q.length - 1; i < q.length; j = i++)
    if (q[i][1] > fy !== q[j][1] > fy && fx < ((q[j][0] - q[i][0]) * (fy - q[i][1])) / (q[j][1] - q[i][1]) + q[i][0]) c = !c;
  return c;
}
const offAxis = (a) => Math.abs((((a % 90) + 90) % 90) > 45 ? 90 - (((a % 90) + 90) % 90) : ((a % 90) + 90) % 90);
// The page as seen, in points.
const vw0 = (k) => ((k.rotate ?? 0) % 180 ? (k.box ?? [0, 0, W, H])[3] : (k.box ?? [0, 0, W, H])[2]);
const vh0 = (k) => ((k.rotate ?? 0) % 180 ? (k.box ?? [0, 0, W, H])[2] : (k.box ?? [0, 0, W, H])[3]);

// The page's text as pdf.js extracts it (what a reader copies or searches).
async function textOf(bytes) {
  const page = await (await openPdf(bytes.slice())).getPage(1);
  return (await page.getTextContent()).items.map((i) => i.str).join(" ");
}

// The result's first page drawn at 3 px per point, as the page is seen.
async function draw(bytes) {
  const pdf = await openPdf(bytes.slice());
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 3 });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = canvas.getContext("2d");
  await page.render({ canvasContext: ctx, canvas, viewport }).promise;
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return ([fx, fy]) => {
    const px = Math.min(width - 1, Math.max(0, Math.round(fx * width)));
    const py = Math.min(height - 1, Math.max(0, Math.round(fy * height)));
    const k = (py * width + px) * 4;
    return [data[k], data[k + 1], data[k + 2]];
  };
}

const CASES = [
  { name: "page /Rotate 90", rotate: 90 },
  { name: "page /Rotate 180", rotate: 180 },
  { name: "page /Rotate 270", rotate: 270 },
  { name: "text turned 90° on a page turned 90° (reads upright)", rotate: 90, angle: 90, x: 300, y: 40 },
  { name: "text turned 270° on a page turned 270°", rotate: 270, angle: 270, x: 150, y: 360 },
  { name: "text at 30°", angle: 30, x: 60, y: 60 },
  { name: "text at 45° on a page turned 90°", rotate: 90, angle: 45, x: 80, y: 40 },
  { name: "text at 135° on a page turned 180°", rotate: 180, angle: 135, x: 420, y: 60 },
  { name: "text at -20°", angle: -20, x: 60, y: 300 },
  { name: "text at 5° (close to level)", angle: 5, x: 60, y: 150 },
  // Too close to level to need a turned box, but a long line still climbs more than a third of a letter.
  { name: "text at 2°", angle: 2, x: 60, y: 150 },
  { name: "text at 95° on a page turned 270°, cropped", rotate: 270, angle: 95, x: 260, y: 20, box: [30, 10, 440, 380] },
];

for (const k of CASES) {
  await test(k.name, async () => {
    const rotate = k.rotate ?? 0;
    const g = await build(k);
    const seen = toSeen(rotate, k.box ?? [0, 0, W, H]);
    // Read as the editor reads it.
    const { pages: [t] } = await searchable(new File([g.bytes], "turned.pdf"), "eng");
    const hits = findMatches([t], searchPattern(SECRET));
    ok(hits.length > 0, `no hit for the secret in ${JSON.stringify(t.lines.map((l) => l.text))}`);
    ok(new Set(hits.map((h) => h.hit)).size === 1, `one match expected, got ${new Set(hits.map((h) => h.hit)).size}`);

    // The editor's boxes: every point of the glyphs is in one of them…
    const ink = inkPoints(g).map(seen);
    const missed = ink.filter((p) => !hits.some((h) => inside(h.rect, p)));
    ok(!missed.length, `${missed.length}/${ink.length} glyph points outside the boxes, e.g. ${missed.slice(0, 2).map((p) => p.map((v) => v.toFixed(3)).join(",")).join(" ")}; boxes ${JSON.stringify(hits.map((h) => h.rect))}`);
    // Slanted text gets a box turned with it, and every glyph point is inside its corners too.
    const slanted = offAxis(k.angle ?? 0) >= 3;
    ok(hits.every((h) => !!h.quad === slanted), `turned box expected: ${slanted}, got ${JSON.stringify(hits.map((h) => h.quad ?? null))}`);
    if (slanted) {
      const polys = hits.map((h) => h.quad.map(([qx, qy]) => [h.rect.x + qx * h.rect.w, h.rect.y + qy * h.rect.h]));
      const out = ink.filter((p) => !polys.some((q) => inPoly(q, p)));
      ok(!out.length, `${out.length}/${ink.length} glyph points outside the turned box`);
      // Snug: the turned box is no bigger than the glyphs' own box, grown by the padding (0.12) and the em above and below.
      const area = (q) => Math.abs(q.reduce((a, [x, y], i) => a + x * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * y, 0)) / 2;
      const want = ((g.u1 - g.u0 + SIZE * 0.24) * SIZE * 1.44) / (vw0(k) * vh0(k));
      ok(polys.every((q) => area(q) <= want * 1.05),`turned box too large: ${polys.map(area)} > ${want}`);
    }
    // …and the boxes stay near the glyphs: within the square around them, grown by 0.6 of the size.
    const vw = rotate % 180 ? (k.box ?? [0, 0, W, H])[3] : (k.box ?? [0, 0, W, H])[2];
    const vh = rotate % 180 ? (k.box ?? [0, 0, W, H])[2] : (k.box ?? [0, 0, W, H])[3];
    const xs = ink.map((p) => p[0]), ys = ink.map((p) => p[1]);
    const [mx, my] = [(SIZE * 0.6) / vw, (SIZE * 0.6) / vh];
    for (const h of hits) {
      const r = h.rect;
      ok(r.x >= Math.min(...xs) - mx && r.x + r.w <= Math.max(...xs) + mx && r.y >= Math.min(...ys) - my && r.y + r.h <= Math.max(...ys) + my,
        `box ${JSON.stringify(r)} reaches well past the glyphs`);
    }

    // The result: the secret is gone, the words beside it stay, and the page
    // is black wherever its glyphs were.
    const [res] = await redact(new File([g.bytes], "turned.pdf"), hits, { redactDpi: "100" });
    const out = new Uint8Array(await res.blob.arrayBuffer());
    const after = await textOf(out);
    ok(!/SECRET|4471/.test(after), `secret left in "${after}"`);
    ok(/Name:/.test(after) && /filed/.test(after), `text beside the box lost: "${after}"`);
    // A turned box puts its page through the image path, and the result says so; its other text stays.
    ok(res.note === (slanted ? "redactRaster::1" : undefined), `note ${res.note}`);
    const pixel = await draw(out);
    const light = ink.filter((p) => pixel(p).some((v) => v > 60));
    ok(!light.length, `${light.length}/${ink.length} glyph points not blacked out in the result, e.g. rgb ${light.slice(0, 2).map((p) => pixel(p).join(",")).join(" ")}`);
    // Not the whole page: a corner far from the text stays white.
    const far = [[0.01, 0.01], [0.99, 0.01], [0.01, 0.99], [0.99, 0.99]].filter((p) => !hits.some((h) => inside(h.rect, p, 0.02)));
    ok(far.some((p) => pixel(p).every((v) => v > 200)), "the page is black away from the text");
  });
}

await test("a turned box in another colour, with its label along the text", async () => {
  const g = await build({ angle: 30, x: 60, y: 60 });
  const { pages } = await searchable(new File([g.bytes], "turned.pdf"), "eng");
  const hits = findMatches(pages, searchPattern(SECRET));
  const [res] = await redact(new File([g.bytes], "turned.pdf"), hits, { redactDpi: "100", redactFill: "#2f6fed", redactLabel: "X1" });
  const out = new Uint8Array(await res.blob.arrayBuffer());
  const after = await textOf(out);
  ok(!/SECRET|4471/.test(after) && /X1/.test(after) && /Name:/.test(after), `text after: "${after}"`);
  const pixel = await draw(out);
  // Blue where the glyphs were, away from the label in the middle.
  const ends = [inkPoints(g)[0], inkPoints(g).at(-1)].map(toSeen(0, [0, 0, W, H]));
  for (const p of ends) ok(pixel(p)[2] > 180 && pixel(p)[0] < 90, `rgb ${pixel(p)} at ${p}`);
});

await test("a page left with no text to select is named for OCR", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([W, H]).drawText(SECRET, { x: 100, y: 100, size: SIZE, font, rotate: degrees(30) });
  const bytes = new Uint8Array(await doc.save());
  const { pages } = await searchable(new File([bytes], "only.pdf"), "eng");
  const [res] = await redact(new File([bytes], "only.pdf"), findMatches(pages, searchPattern(SECRET)), { redactDpi: "100" });
  ok(res.note === "redactRaster:1:", `note ${res.note}`);
});

console.log(results.failed ?`\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);
