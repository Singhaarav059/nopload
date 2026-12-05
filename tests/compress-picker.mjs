// Compress PDF's per-image picker: inspectImages lists every picture with its
// bytes, drawn resolution, thumbnail and predicted size per choice, and a run
// with perImage honours each choice (keep leaves the picture's bytes alone).
//
//   node tests/compress-picker.mjs
import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { load, check, eq, nodeCanvas } from "./lib/load.mjs";

const { compress, inspectImages } = await load("optimize");
const { encodeJpeg } = await load("jpeg");
nodeCanvas();
const results = { failed: 0 };
const test = check(results);
const ok = (cond, what) => { if (!cond) throw new Error(what); };

function photo(w, h, shift) {
  const data = new Uint8Array(w * h * 3);
  let seed = 7 + shift;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const n = (rnd() - 0.5) * 18;
      data.set([128 + 90 * Math.sin((x + shift) / 97) * Math.cos(y / 61) + n, 120 + 80 * Math.sin((x + y) / 140) + n, 110 + 70 * Math.cos(x / 53 - y / 89) + n].map((v) => Math.max(0, Math.min(255, Math.round(v)))), (y * w + x) * 3);
    }
  return { w, h, ch: 3, data };
}

const doc = await PDFDocument.create();
const sizes = [[1600, 1200, 0], [1200, 900, 40], [900, 700, 90]];
for (const [w, h, s] of sizes) {
  const page = doc.addPage([595, 842]);
  page.drawImage(await doc.embedJpg(await encodeJpeg(photo(w, h, s), 92)), { x: 50, y: 400, width: 288, height: 216 });
}
const bytes = await doc.save();
const file = new File([bytes], "pics.pdf", { type: "application/pdf" });

async function imageBytes(blob) {
  const d = await PDFDocument.load(new Uint8Array(await blob.arrayBuffer()));
  const found = [];
  for (const [, obj] of d.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream && obj.dict.get(PDFName.of("Subtype")) === PDFName.of("Image")) found.push(obj.contents.length);
  }
  return found.sort((a, b) => b - a);
}

const { images, fileBytes } = await inspectImages(file);

await test("lists every picture, largest first, with size, drawn resolution and a thumbnail", async () => {
  eq(images.length, 3, "three pictures");
  ok(images[0].bytes >= images[1].bytes && images[1].bytes >= images[2].bytes, "sorted by bytes");
  ok(fileBytes === bytes.length, "file size reported");
  const big = images.find((i) => i.w === 1600);
  ok(big.ppi === 400, `1600 px over 4 in is 400 ppi, got ${big.ppi}`);
  ok(big.thumb.width <= 72 && big.thumb.height <= 72 && big.thumb.data.length === big.thumb.width * big.thumb.height * 4, "thumbnail is small RGBA");
});

await test("predicted sizes order keep > medium > strong and match what a run makes", async () => {
  for (const i of images) ok(i.est.keep >= i.est.medium && i.est.medium >= i.est.strong, `${i.w}: ${JSON.stringify(i.est)}`);
  const big = images.find((i) => i.w === 1600);
  ok(big.est.strong < big.est.medium, "strong beats medium on a 400 ppi photo");
  const out = await compress(file, { level: "recommended", perImage: Object.fromEntries(images.map((i) => [i.key, "medium"])) });
  const got = await imageBytes(out[0].blob);
  const predicted = images.map((i) => i.est.medium).sort((a, b) => b - a);
  eq(got.length, 3, "three pictures remain");
  got.forEach((g, n) => ok(Math.abs(g - predicted[n]) / predicted[n] < 0.02, `picture ${n}: made ${g}, predicted ${predicted[n]}`));
});

await test("keep leaves that picture's bytes alone while others shrink", async () => {
  const [a, b, c] = images;
  const out = await compress(file, { level: "recommended", perImage: { [a.key]: "keep", [b.key]: "strong" } });
  const got = await imageBytes(out[0].blob);
  ok(got.includes(a.bytes), `the kept picture still has ${a.bytes} bytes (${got.join(", ")})`);
  ok(got.some((g) => Math.abs(g - b.est.strong) / b.est.strong < 0.02), "the strong one matches its prediction");
  ok(got.some((g) => Math.abs(g - c.est.medium) / c.est.medium < 0.02), "the unmarked one follows the level (recommended)");
});

process.exit(results.failed ? 1 : 0);
