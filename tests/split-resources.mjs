// Split PDF with shared resources: each part carries only the images its own
// pages draw. A 4-page file where pages 1-2 show image A and pages 3-4 image
// B, its pages naming both through one shared /Resources dictionary (on the
// page tree, or one dictionary every page points at), or drawing them through
// forms (one that borrows the page's resources, or forms that share one
// /Resources dictionary). Split into 1-2 and 3-4, each part must hold its own
// image and not the other, still reachable from its pages, and be smaller by
// the image it left behind.
//
//   node tests/split-resources.mjs
import { PDFDocument, PDFName, PDFDict, PDFRawStream, PDFStream } from "pdf-lib";
import { load, check, eq } from "./lib/load.mjs";

const { split } = await load("organize");
const results = { failed: 0 };
const test = check(results);
const ok = (v, what) => {
  if (!v) throw new Error(what);
};
const N = PDFName.of;

let seed = 7;
const noise = (n) => Uint8Array.from({ length: n }, () => ((seed = (Math.imul(seed, 1103515245) + 12345) | 0) >>> 16) & 0xff);
// Image A is 64 px wide, image B 80 px: told apart by their width.
const SIDE = { A: 64, B: 80 };
const image = (doc, side) => doc.context.register(doc.context.flateStream(noise(side * side * 3), { Type: "XObject", Subtype: "Image", Width: side, Height: side, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }));
const which = (obj) => (obj.dict.get(N("Width"))?.asNumber() === SIDE.A ? "A" : "B");

// The 4-page file, its pages naming A and B in the way `style` says.
async function shared(style) {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const A = image(doc, SIDE.A), B = image(doc, SIDE.B);
  const both = ctx.register(ctx.obj({ XObject: { ImA: A, ImB: B } }));
  for (let i = 0; i < 4; i++) {
    const page = doc.addPage([300, 300]);
    const draw = `q 100 0 0 100 50 50 cm /${i < 2 ? "ImA" : "ImB"} Do Q`;
    const contents = (ops) => page.node.set(N("Contents"), ctx.register(ctx.flateStream(ops)));
    if (style === "tree") {
      page.node.delete(N("Resources"));
      doc.catalog.Pages().set(N("Resources"), both);
      contents(draw);
    } else if (style === "page") {
      page.node.set(N("Resources"), both);
      contents(draw);
    } else if (style === "borrowing form") {
      const form = ctx.register(ctx.flateStream(draw, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 300, 300] }));
      page.node.set(N("Resources"), ctx.obj({ XObject: { ImA: A, ImB: B, Fm1: form } }));
      contents("/Fm1 Do");
    } else if (style === "forms sharing resources") {
      const form = ctx.register(ctx.flateStream(draw, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 300, 300], Resources: both }));
      page.node.set(N("Resources"), ctx.obj({ XObject: { Fm1: form } }));
      contents("/Fm1 Do");
    }
  }
  return { bytes: await doc.save(), sizes: { A: ctx.lookup(A).contents.length, B: ctx.lookup(B).contents.length } };
}

// The images a file holds, and those its pages reach through their
// resources (and the resources of the forms they name), as "A", "B" or "AB".
function imagesIn(doc) {
  const held = new Set();
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream && obj.dict.get(N("Subtype")) === N("Image")) held.add(which(obj));
  }
  const reached = new Set();
  const seen = new Set();
  const walk = (resources) => {
    const xobjects = resources instanceof PDFDict ? doc.context.lookup(resources.get(N("XObject"))) : undefined;
    if (!(xobjects instanceof PDFDict)) return;
    for (const value of xobjects.values()) {
      const x = doc.context.lookup(value);
      if (!(x instanceof PDFStream) || seen.has(x)) continue;
      seen.add(x);
      if (x.dict.get(N("Subtype")) === N("Image")) reached.add(which(x));
      else walk(doc.context.lookup(x.dict.get(N("Resources"))));
    }
  };
  for (const page of doc.getPages()) walk(page.node.Resources());
  return { held: [...held].sort().join(""), reached: [...reached].sort().join("") };
}

const opts = { splitMode: "ranges", ranges: "1-2, 3-4", every: 1, maxSize: 5, sizeUnit: "MB", mergeRanges: false };

for (const style of ["tree", "page", "borrowing form", "forms sharing resources"]) {
  await test(`shared resources (${style}): pages 1-2 keep only image A, pages 3-4 only image B`, async () => {
    const { bytes, sizes } = await shared(style);
    const parts = await split(new File([bytes], "shared.pdf", { type: "application/pdf" }), opts);
    eq(parts.length, 2, "parts");
    for (const [part, own, other] of [[parts[0], "A", "B"], [parts[1], "B", "A"]]) {
      const doc = await PDFDocument.load(new Uint8Array(await part.blob.arrayBuffer()));
      eq(doc.getPageCount(), 2, `${part.name}: pages`);
      const { held, reached } = imagesIn(doc);
      eq(held, own, `${part.name}: images it holds`);
      eq(reached, own, `${part.name}: images its pages reach`);
      ok(part.blob.size < bytes.length - sizes[other] * 0.9, `${part.name}: ${part.blob.size} bytes, should be under ${bytes.length} less image ${other}'s ${sizes[other]}`);
    }
  });
}

await test("shared resources: split every page, each one-page part holds only its own image", async () => {
  const { bytes } = await shared("forms sharing resources");
  const parts = await split(new File([bytes], "shared.pdf", { type: "application/pdf" }), { ...opts, splitMode: "every", every: 1 });
  const held = [];
  for (const part of parts) held.push(imagesIn(await PDFDocument.load(new Uint8Array(await part.blob.arrayBuffer()))).held);
  eq(held.join(","), "A,A,B,B", "images per part");
});

console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);
