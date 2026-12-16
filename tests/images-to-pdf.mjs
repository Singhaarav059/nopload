// Images to PDF's pictures per page (src/lib/pdf/convert.ts imagesToPdf):
// n pictures fill a page's grid left to right, top to bottom, inside the
// margins and with the margin between them, then the next page starts.
//
//   node tests/images-to-pdf.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { PDFDocument, PDFRawStream, PDFName, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } from "pdf-lib";
import sharp from "sharp";
import { loadImage as decodeImage } from "@napi-rs/canvas";
import { load, eq, root, nodeCanvas } from "./lib/load.mjs";

// JPEGs go into the PDF byte for byte; the browser's decode is only a check
// that the file isn't broken, which Node can't do.
globalThis.createImageBitmap ??= async () => ({ close() {} });
const { imagesToPdf, cellsFor, extractImages } = await load("convert");
let failed = 0;
const test = async (name, fn) => {
  try {
    const note = await fn();
    console.log(`ok    ${name}${note ? `  (${note})` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n      ${e.stack}`);
  }
};
const ok = (c, m) => { if (!c) throw new Error(m); };
const jpg = readFileSync(join(root, "tests/fixtures/images/orient-1.jpg"));
const blob = () => new Blob([jpg], { type: "image/jpeg" });
const MM = 72 / 25.4;
// Where each picture is drawn on each page: [x, y, w, h] in points, from the "w 0 0 h x y cm" before each Do.
async function placed(out) {
  const doc = await PDFDocument.load(await out[0].blob.arrayBuffer());
  return doc.getPages().map((p) => {
    const c = p.node.Contents();
    const streams = c?.asArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
    const text = streams.map((s) => (s instanceof PDFRawStream ? (s.dict.get(doc.context.obj("Filter")) ? inflateSync(s.contents) : s.contents) : s.getContents?.() ?? "")).map((b) => Buffer.from(b).toString("latin1")).join("\n");
    // Each picture: q, its cm matrices (a translate, then turn and scale), Do.
    return [...text.matchAll(/q\s+((?:[\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+ cm\s+)+)\/\S+ Do/g)].map((m) => {
      let [a, b, c, d, e, f] = [1, 0, 0, 1, 0, 0];
      for (const cm of m[1].trim().split(/\s*cm\s*/).filter(Boolean)) {
        const [a2, b2, c2, d2, e2, f2] = cm.split(/\s+/).map(Number);
        [a, b, c, d, e, f] = [a2 * a + b2 * c, a2 * b + b2 * d, c2 * a + d2 * c, c2 * b + d2 * d, e2 * a + f2 * c + e, e2 * b + f2 * d + f];
      }
      return [e, f, a, d];
    });
  });
}
const base = { orientation: "auto", pageSize: "a4", margin: 10, separate: false, fit: "contain" };

await test("the grid: upright pages stack, wide pages sit side by side", () => {
  eq(cellsFor(2, false).join(), "1,2", "2 upright");
  eq(cellsFor(2, true).join(), "2,1", "2 wide");
  eq(cellsFor(4, false).join(), "2,2", "4");
  eq(cellsFor(6, false).join(), "2,3", "6 upright");
  eq(cellsFor(9, true).join(), "3,3", "9");
});

await test("one per page, as before", async () => {
  const pages = await placed(await imagesToPdf([blob(), blob()], ["a.jpg", "b.jpg"], base));
  eq(pages.map((p) => p.length).join(), "1,1", "pictures per page");
});

await test("two per page: three pictures make two A4 pages, front above back", async () => {
  const out = await imagesToPdf([blob(), blob(), blob()], ["front.jpg", "back.jpg", "c.jpg"], { ...base, perPage: 2 });
  const doc = await PDFDocument.load(await out[0].blob.arrayBuffer());
  const [w, h] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()];
  ok(Math.abs(w - 210 * MM) < 1 && Math.abs(h - 297 * MM) < 1, `upright A4, ${w}x${h}`);
  const pages = await placed(out);
  eq(pages.map((p) => p.length).join(), "2,1", "pictures per page");
  const [a, b] = pages[0];
  ok(a[1] > h / 2 && b[1] + b[3] < h / 2 + 1, `first on top, second below: ${JSON.stringify(pages[0])}`);
  // Inside the margins and not overlapping, with at least the margin between.
  const m = 10 * MM;
  for (const [x, y, pw, ph] of pages[0]) ok(x >= m - 0.5 && y >= m - 0.5 && x + pw <= w - m + 0.5 && y + ph <= h - m + 0.5, `outside the margins: ${[x, y, pw, ph]}`);
  ok(a[1] - (b[1] + b[3]) >= m - 0.5, `gap ${a[1] - (b[1] + b[3])}`);
  return `${pages[0].map((p) => p.map(Math.round).join(" ")).join(" | ")}`;
});

await test("four per page in reading order", async () => {
  const pages = await placed(await imagesToPdf(Array.from({ length: 4 }, blob), ["1", "2", "3", "4"].map((n) => `${n}.jpg`), { ...base, perPage: 4, fit: "stretch" }));
  eq(pages.length, 1, "one page");
  const [p1, p2, p3, p4] = pages[0];
  ok(p1[0] < p2[0] && Math.abs(p1[1] - p2[1]) < 0.5, "1 and 2 side by side");
  ok(p3[1] < p1[1] && Math.abs(p3[0] - p1[0]) < 0.5 && p4[0] > p3[0], "3 and 4 below");
  ok(Math.abs(p1[2] - p2[2]) < 0.01 && Math.abs(p1[3] - p3[3]) < 0.01, "equal cells");
});

await test("landscape with six: three across, two down", async () => {
  const pages = await placed(await imagesToPdf(Array.from({ length: 6 }, blob), Array.from({ length: 6 }, (_, i) => `${i}.jpg`), { ...base, orientation: "landscape", perPage: 6, fit: "stretch" }));
  const ys = new Set(pages[0].map((p) => Math.round(p[1])));
  const xs = new Set(pages[0].map((p) => Math.round(p[0])));
  eq(`${xs.size}x${ys.size}`, "3x2", "columns by rows");
});

await test("page size Fit ignores pictures per page", async () => {
  const pages = await placed(await imagesToPdf([blob(), blob()], ["a.jpg", "b.jpg"], { ...base, pageSize: "fit", perPage: 4 }));
  eq(pages.map((p) => p.length).join(), "1,1", "one per page");
});

await test("image extraction keeps distinct soft masks and drops duplicate exports", async () => {
  const doc = await PDFDocument.create(), ctx = doc.context;
  const width = 64, height = 64, pixels = width * height;
  const raw = new Uint8Array(pixels * 3).fill(112);
  const imageSpec = { Type: "XObject", Subtype: "Image", Width: width, Height: height, BitsPerComponent: 8 };
  for (const alpha of [64, 192, 64]) {
    const mask = ctx.register(ctx.flateStream(new Uint8Array(pixels).fill(alpha), { ...imageSpec, ColorSpace: "DeviceGray" }));
    const image = ctx.register(ctx.flateStream(raw, { ...imageSpec, ColorSpace: "DeviceRGB", SMask: mask }));
    const page = doc.addPage([120, 120]);
    const key = PDFName.of("Photo");
    page.node.setXObject(key, image);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(width, 0, 0, height, 20, 20), drawObject(key), popGraphicsState());
  }
  const result = await extractImages(new File([await doc.save()], "photos.pdf", { type: "application/pdf" }));
  eq(result.length, 2, "one output per distinct rendered picture");
  const alpha = await Promise.all(result.map(async (item) => {
    const png = await sharp(Buffer.from(await item.blob.arrayBuffer())).ensureAlpha().raw().toBuffer();
    return png[3];
  }));
  eq(alpha.sort((a, b) => a - b).join(","), "64,192", "both masks survived PNG encoding");
});

const { runTool } = await load("run");
const photos = () => [
  new File([jpg], "first.jpg", { type: "image/jpeg" }),
  new File(["unreadable JPEG"], "broken.jpg", { type: "image/jpeg" }),
  new File([readFileSync(join(root, "tests/fixtures/images/orient-6.jpg"))], "last.jpg", { type: "image/jpeg" }),
];
const realImageDecode = () => {
  const previous = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async (blob) => {
    try {
      const image = await decodeImage(Buffer.from(await blob.arrayBuffer()));
      image.close = () => {};
      return image;
    } catch (cause) {
      throw new DOMException(`Could not decode image: ${cause}`, "InvalidStateError");
    }
  };
  return () => { globalThis.createImageBitmap = previous; };
};
await test("JPG to PDF skips an invalid file without a grid hole or reordering", async () => {
  const reset = realImageDecode();
  try {
    const progress = [], states = [];
    const out = await runTool("jpgToPdf", photos(), { ...base, perPage: 2 }, (d, total) => progress.push(`${d}/${total}`), undefined, undefined, (i, state) => states.push(`${i}:${state}`));
    eq(out[0].name, "first-and-more.pdf", "combined name");
    eq(out[0].skipped?.map(({file, code}) => `${file}:${code}`).join(), "broken.jpg:image_unsupported", "skipped file");
    const pages = await placed(out);
    eq(pages.map((page) => page.length).join(), "2", "grid occupancy");
    ok(pages[0][0][1] > pages[0][1][1], "photos are placed in order");
    ok(Math.abs(pages[0][0][2]) > 1 && Math.abs(pages[0][1][2]) < 0.01, "upright first, EXIF-rotated last");
    eq(progress.join(), "1/3,2/3,3/3", "progress");
    eq(states.join(), "0:work,0:done,1:work,1:fail,2:work,2:done", "file states");
    const separate = await runTool("jpgToPdf", photos(), { ...base, separate: true });
    eq(separate.map(({name}) => name).join(), "first.pdf,last.pdf", "surviving outputs in input order");
  } finally { reset(); }
});
await test("Scan skips a bad photo in both color and filtered modes", async () => {
  nodeCanvas();
  const reset = realImageDecode();
  try {
    for (const filter of ["color", "grayscale"]) {
      const out = await runTool("scan", photos(), { ...base, filter });
      ok(/^scan-\d{4}-\d{2}-\d{2}\.pdf$/.test(out[0].name), "dated scan output");
      eq(out[0].skipped?.map(({file}) => file).join(), "broken.jpg", "original source name");
      eq((await placed(out)).map((p) => p.length).join(), "1,1", "two surviving pages");
    }
  } finally { reset(); }
});
await test("an all-invalid image batch reports its source error and cancellation wins", async () => {
  const reset = realImageDecode();
  try {
    const bad = photos()[1];
    await runTool("jpgToPdf", [bad], base).then(() => { throw new Error("unexpected PDF"); }, (e) => {
      eq(e.code, "image_unsupported", "typed error");
      eq(e.fileName, "broken.jpg", "source filename");
    });
    const controller = new AbortController();
    const reason = new DOMException("Cancelled", "AbortError");
    await runTool("scan", photos(), { ...base, filter: "color" }, () => controller.abort(reason), undefined, controller.signal)
      .then(() => { throw new Error("unexpected PDF after cancel"); }, (e) => eq(e, reason, "original abort reason"));
  } finally { reset(); }
});

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
