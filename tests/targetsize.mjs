// Compress to a size, and the exam-form photo kit. Builds a scan-like PDF
// (ten pages of 200 dpi greyish paper with a hidden text layer, as OCR'd
// scans have) and a photo-heavy one, then asks for 100, 200 and 500 KB. Each
// must land at or under the target and within 15% of it, or say plainly that
// the target can't be reached. Every result must open in pdf.js with its text.
//
//   node tests/targetsize.mjs
import { PDFDocument, StandardFonts, TextRenderingMode, rgb, setTextRenderingMode } from "pdf-lib";
import { join } from "node:path";
import { createRequire } from "node:module";
import { load, openPdf, check, eq, root, nodeCanvas } from "./lib/load.mjs";

const { compressToSize } = await load("targetsize");
nodeCanvas();
globalThis.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
const { fitImage, bandHeight, EXAM_PRESETS } = await load("examkit");
const { jpegFrame, decodeJpeg } = await load("jpeg");
const sharp = createRequire(join(root, "package.json"))("sharp");
const results = { failed: 0 };
const test = check(results);
const ok = (cond, what) => { if (!cond) throw new Error(what); };
const KB = 1024;

let seed = 11;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

// A scanned A4 page: warm off-white paper with grain, and rows of dark
// "words" with soft edges, saved the way a scanner would (colour JPEG, q70).
async function scanPage(w, h) {
  const data = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    // Uneven lighting, and the odd speck of dust.
    const g = 234 + 4 * Math.sin((i % w) / 90) * Math.cos(i / w / 130) - (rnd() < 0.0005 ? 60 : 0);
    data[i * 3] = g + 6;
    data[i * 3 + 1] = g + 2;
    data[i * 3 + 2] = g - 8;
  }
  const line = Math.round(h / 40);
  for (let y = Math.round(h * 0.08); y < h * 0.92; y += line) {
    let x = Math.round(w * 0.1);
    while (x < w * 0.88) {
      const word = Math.round(w * (0.02 + rnd() * 0.07));
      for (let yy = y; yy < y + line * 0.45; yy++)
        for (let xx = x; xx < Math.min(x + word, w * 0.9); xx++) {
          if ((xx - x) % 12 < 5) continue; // strokes, not solid blocks
          const v = 60;
          data.set([v, v, v + 4], (yy * w + xx) * 3);
        }
      x += word + Math.round(w * 0.012);
    }
  }
  return new Uint8Array(await sharp(Buffer.from(data), { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 70 }).toBuffer());
}

// Smooth colour fields with fine noise: compresses like a photo.
async function photo(w, h) {
  const data = new Uint8Array(w * h * 3);
  const f = 40 + rnd() * 80;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const n = (rnd() - 0.5) * 30;
      data.set([
        128 + 90 * Math.sin(x / f) * Math.cos(y / (f * 0.7)) + n,
        120 + 80 * Math.sin((x + y) / (f * 1.4)) + n,
        110 + 70 * Math.cos(x / (f * 0.6) - y / f) + n,
      ].map((v) => Math.max(0, Math.min(255, Math.round(v)))), (y * w + x) * 3);
    }
  return new Uint8Array(await sharp(Buffer.from(data), { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 92 }).toBuffer());
}

const WORDS = (n) => `Scanned page ${n} reference NOP-${1000 + n}`;

async function scanPdf() {
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 10; n++) {
    const img = await d.embedJpg(await scanPage(1654, 2339));
    const page = d.addPage([595, 842]);
    page.drawImage(img, { x: 0, y: 0, width: 595, height: 842 });
    // The invisible OCR text layer (rendering mode 3), as OCR tools write it.
    page.pushOperators(setTextRenderingMode(TextRenderingMode.Invisible));
    page.drawText(WORDS(n), { x: 60, y: 760, size: 14, font });
  }
  return d.save();
}

async function photoPdf() {
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 4; n++) {
    const page = d.addPage([595, 842]);
    page.drawText(`Photo report ${n}`, { x: 50, y: 790, size: 20, font, color: rgb(0.1, 0.1, 0.1) });
    page.drawImage(await d.embedJpg(await photo(1800, 1200)), { x: 50, y: 420, width: 495, height: 330 });
    page.drawImage(await d.embedJpg(await photo(1500, 1000)), { x: 50, y: 60, width: 495, height: 330 });
  }
  return d.save();
}

const scan = await scanPdf();
const photos = await photoPdf();
console.log(`      scan.pdf ${(scan.length / KB).toFixed(0)} KB, photos.pdf ${(photos.length / KB).toFixed(0)} KB`);

async function textOf(bytes) {
  const doc = await openPdf(bytes);
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    out.push((await page.getTextContent()).items.map((x) => x.str).join(" "));
    // Every image must decode: render the page's operator list.
    await page.getOperatorList();
  }
  return out;
}

for (const [name, bytes, pages, words] of [["scan.pdf", scan, 10, WORDS], ["photos.pdf", photos, 4, (n) => `Photo report ${n}`]]) {
  for (const kb of [100, 200, 500]) {
    await test(`${name} to ${kb} KB lands under it and within 15%, or says it can't`, async () => {
      const t0 = Date.now();
      const [res] = await compressToSize(new File([bytes], name), { targetBytes: kb * KB, gray: true });
      const size = res.blob.size;
      console.log(`      ${(size / KB).toFixed(1)} KB, ${res.note}, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      if (res.note.startsWith("targetMissed:")) {
        const [, target, , got] = res.note.split(":").map(Number);
        eq(target, kb * KB, "target in the note");
        eq(got, size, "size in the note");
        ok(size > kb * KB, "reported missed but fits");
      } else {
        ok(res.note.startsWith("target:"), `note ${res.note}`);
        ok(size <= kb * KB, `${size} bytes is over ${kb * KB}`);
        ok(size >= kb * KB * 0.85, `${size} bytes is more than 15% under ${kb * KB}`);
      }
      const text = await textOf(new Uint8Array(await res.blob.arrayBuffer()));
      eq(text.length, pages, "pages");
      for (let n = 1; n <= pages; n++) ok(text[n - 1].includes(words(n)), `page ${n} lost its text: ${text[n - 1].slice(0, 80)}`);
    });
  }
}

await test("a 3 MB, 10-page scan reaches 200 KB (204,800 bytes)", async () => {
  ok(scan.length > 2.5 * KB * KB, `fixture is only ${scan.length} bytes`);
  const [res] = await compressToSize(new File([scan], "scan.pdf"), { targetBytes: 200 * KB, gray: true });
  ok(res.note.startsWith("target:"), `note ${res.note}`);
  ok(res.blob.size <= 204800, `${res.blob.size} bytes`);
});

await test("a file already under the target comes back unchanged", async () => {
  const d = await PDFDocument.create();
  d.addPage([200, 200]).drawText("small", { x: 20, y: 100 });
  const small = await d.save();
  const [res] = await compressToSize(new File([small], "small.pdf"), { targetBytes: 50 * KB, gray: false });
  eq(res.note, `underTarget:${50 * KB}:${small.length}`, "note");
  const back = new Uint8Array(await res.blob.arrayBuffer());
  ok(back.length === small.length && back.every((b, i) => b === small[i]), "bytes changed");
});

await test("an unreachable target is reported with the smallest result", async () => {
  // Text only, with a big embedded font: there are no images to shrink.
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Courier);
  for (let i = 0; i < 40; i++) d.addPage([595, 842]).drawText(`Page ${i} `.repeat(200), { x: 20, y: 400, size: 6, font, maxWidth: 560 });
  const bytes = await d.save({ useObjectStreams: false });
  const [res] = await compressToSize(new File([bytes], "text.pdf"), { targetBytes: 2 * KB, gray: true });
  ok(res.note.startsWith("targetMissed:"), `note ${res.note}`);
  ok(res.blob.size > 2 * KB, "it fits after all");
  ok(res.blob.size <= bytes.length, "bigger than the input");
});

await test("with pages as pictures allowed, a drawing-heavy file fits, and its text can still be found", async () => {
  // Thousands of vector strokes a page: Compress has no pictures to shrink here.
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Helvetica);
  for (let p = 0; p < 3; p++) {
    const page = d.addPage([595, 842]);
    for (let i = 0; i < 2500; i++) page.drawLine({ start: { x: rnd() * 595, y: rnd() * 842 }, end: { x: rnd() * 595, y: rnd() * 842 }, thickness: 0.3, color: rgb(rnd(), rnd(), rnd()) });
    page.drawText(`Plan sheet ${p + 1} reference QX-4471`, { x: 40, y: 800, size: 14, font });
  }
  const bytes = await d.save({ useObjectStreams: false });
  const target = 120 * KB;
  ok(bytes.length > target * 1.5, `input only ${bytes.length}`);
  const [plain] = await compressToSize(new File([bytes], "plan.pdf"), { targetBytes: target, gray: false });
  ok(plain.note.startsWith("targetMissed:"), `without pictures: ${plain.note}`);
  const [res] = await compressToSize(new File([bytes], "plan.pdf"), { targetBytes: target, gray: false, raster: true });
  ok(res.note.startsWith("targetRaster:"), `note ${res.note}`);
  ok(res.blob.size <= target, `${res.blob.size} bytes`);
  const dpi = Number(res.note.split(":")[4]);
  ok(dpi >= 30 && dpi <= 150, `dpi ${dpi}`);
  const pdf = await openPdf(new Uint8Array(await res.blob.arrayBuffer()));
  eq(pdf.numPages, 3, "pages");
  const text = (await (await pdf.getPage(2)).getTextContent()).items.map((i) => i.str).join(" ");
  ok(text.includes("QX-4471"), `text: ${text}`);
  const [tiny] = await compressToSize(new File([bytes], "plan.pdf"), { targetBytes: 2 * KB, gray: true, raster: true });
  ok(tiny.note.startsWith("targetMissedRaster:"), `tiny: ${tiny.note}`);
});

await test("without greyscale allowed, colour images stay colour", async () => {
  const [res] = await compressToSize(new File([photos], "photos.pdf"), { targetBytes: 200 * KB, gray: false });
  const doc = await PDFDocument.load(await res.blob.arrayBuffer());
  const spaces = doc.context.enumerateIndirectObjects()
    .filter(([, o]) => o.dict?.get?.(doc.context.obj("Subtype")) === doc.context.obj("Image"))
    .map(([, o]) => String(o.dict.get(doc.context.obj("ColorSpace"))));
  ok(spaces.length && spaces.every((s) => s !== "/DeviceGray"), `colour spaces ${spaces.join(" ")}`);
});

// ── Exam kit

async function rgbPixels(w, h) {
  const jpg = await photo(w, h);
  return decodeJpeg(jpg);
}

await test("exam photo preset: 200x230 px, at most 50 KB", async () => {
  const spec = EXAM_PRESETS.photo;
  eq(`${spec.w}x${spec.h}`, "200x230", "preset size");
  const r = await fitImage(await rgbPixels(1200, 1600), { ...spec, fit: "crop", gray: false });
  const f = jpegFrame(r.bytes);
  eq(`${f.w}x${f.h}`, "200x230", "output size");
  ok(r.bytes.length <= spec.maxKb * KB, `${r.bytes.length} bytes`);
  ok(r.bytes.length >= spec.minKb * KB, `${r.bytes.length} bytes is under ${spec.minKb} KB`);
  ok(["fits", "padded"].includes(r.note), `note ${r.note}`);
});

for (const [name, size, fit] of [["thumb", "240x240", "crop"], ["declaration", "800x400", "pad"]]) {
  await test(`bank-exam ${name} preset: ${size} px inside its KB range`, async () => {
    const spec = EXAM_PRESETS[name];
    eq(`${spec.w}x${spec.h}`, size, "preset size");
    const r = await fitImage(await rgbPixels(1600, 1200), { ...spec, fit, gray: name === "declaration" });
    const f = jpegFrame(r.bytes);
    eq(`${f.w}x${f.h}`, size, "output size");
    ok(r.bytes.length <= spec.maxKb * KB && r.bytes.length >= spec.minKb * KB, `${r.bytes.length} bytes, wanted ${spec.minKb} to ${spec.maxKb} KB`);
    return `${(r.bytes.length / KB).toFixed(1)} KB, ${r.note}`;
  });
}

await test("a name and date strip under the photo: same frame, photo above, strip below", async () => {
  const w = 200, h = 230, bh = bandHeight(h, 2);
  ok(bh === 46, `strip ${bh} px for two lines`);
  ok(bandHeight(h, 0) === 0 && bandHeight(60, 3) === 20, "no lines no strip; never more than a third");
  // A strip that's white with a black bar in the middle, like a line of text.
  const below = { w, h: bh, ch: 1, data: new Uint8Array(w * bh).fill(255) };
  below.data.fill(0, (bh >> 1) * w + 40, (bh >> 1) * w + 160);
  const src = { w: 400, h: 400, ch: 3, data: new Uint8Array(400 * 400 * 3).fill(200) };
  const r = await fitImage(src, { ...EXAM_PRESETS.photo, fit: "crop", gray: false, below });
  const f = jpegFrame(r.bytes);
  eq(`${f.w}x${f.h}`, "200x230", "output size");
  const px = await decodeJpeg(r.bytes);
  const at = (x, y) => px.data[(y * px.w + x) * px.ch];
  ok(Math.abs(at(100, (h - bh) >> 1) - 200) < 20, `photo grey above, ${at(100, (h - bh) >> 1)}`);
  ok(at(10, h - bh + 4) > 230, `strip white at its edge, ${at(10, h - bh + 4)}`);
  ok(at(100, h - bh + (bh >> 1)) < 60, `text dark in the strip, ${at(100, h - bh + (bh >> 1))}`);
  return `${(r.bytes.length / KB).toFixed(1)} KB, strip ${bh} px`;
});

await test("exam signature preset meets its KB range, padding if it must", async () => {
  const spec = EXAM_PRESETS.signature;
  // A dark scribble on white: very little to encode.
  const w = 900, h = 400, data = new Uint8Array(w * h * 3).fill(255);
  for (let x = 50; x < 850; x++) {
    const y = Math.round(200 + 120 * Math.sin(x / 40));
    for (let t = -4; t <= 4; t++) data.fill(20, ((y + t) * w + x) * 3, ((y + t) * w + x) * 3 + 3);
  }
  const r = await fitImage({ w, h, ch: 3, data }, { ...spec, fit: "pad", gray: true });
  const f = jpegFrame(r.bytes);
  eq(`${f.w}x${f.h}`, `${spec.w}x${spec.h}`, "output size");
  eq(f.n, 1, "components");
  ok(r.bytes.length <= spec.maxKb * KB && r.bytes.length >= spec.minKb * KB, `${r.bytes.length} bytes`);
  ok(["fits", "padded"].includes(r.note), `note ${r.note}`);
  // Still a JPEG the decoder reads.
  const px = await decodeJpeg(r.bytes);
  eq(`${px.w}x${px.h}`, `${spec.w}x${spec.h}`, "decoded size");
});

await test("an exam size that can't be met is reported, not faked", async () => {
  const r = await fitImage(await rgbPixels(800, 800), { w: 800, h: 800, minKb: 0, maxKb: 1, fit: "crop", gray: false });
  eq(r.note, "tooBig", "note");
  ok(r.bytes.length > KB, "fits after all");
});

await test("exam crop keeps the chosen part, and the JPEG says its DPI", async () => {
  // Left half black, right half white: a square crop from a 2:1 picture.
  const w = 400, h = 200, data = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) data.fill(255, (y * w + w / 2) * 3, (y * w + w) * 3);
  const mean = async (bytes) => { const p = await decodeJpeg(bytes); let t = 0; for (const v of p.data) t += v; return t / p.data.length; };
  const left = await fitImage({ w, h, ch: 3, data }, { w: 100, h: 100, minKb: 0, maxKb: 50, fit: "crop", gray: false, anchor: "middle-left", dpi: 300 });
  const right = await fitImage({ w, h, ch: 3, data }, { w: 100, h: 100, minKb: 0, maxKb: 50, fit: "crop", gray: false, anchor: "top-right" });
  ok(await mean(left.bytes) < 30 && await mean(right.bytes) > 225, `left ${await mean(left.bytes)}, right ${await mean(right.bytes)}`);
  const b = left.bytes;
  eq(String.fromCharCode(...b.subarray(6, 11)), "JFIF\0", "JFIF header");
  eq([b[13], (b[14] << 8) | b[15], (b[16] << 8) | b[17]].join(), "1,300,300", "units and density");
});

await test("a file already under the target still loses its details when asked", async () => {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  doc.setTitle("Secret plan");
  const f = new File([await doc.save()], "small.pdf", { type: "application/pdf" });
  const [out] = await compressToSize(f, { targetBytes: 1 << 20, gray: false, strip: { meta: true } });
  eq(out.note.startsWith("underTarget:"), true, "under target");
  const back = await PDFDocument.load(new Uint8Array(await out.blob.arrayBuffer()), { updateMetadata: false });
  eq(back.getTitle(), undefined, "title removed");
  eq(Number(out.note.split(":")[2]), out.blob.size, "the size shown is the file's");
});

console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);
