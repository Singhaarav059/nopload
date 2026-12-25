// Crop PDF: auto-crop trims every page to its content; a box drawn with
// "current page" crops page 1 only; margins can be typed in mm; with two files, the same box crops both.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import JSZip from "jszip";
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream, degrees, StandardFonts } from "pdf-lib";
import { must } from "./lib.mjs";

const mixed = "organize-crop-mixed.pdf";

async function visibleInk(bytes) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  try {
    const doc = await task.promise, rendered = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i), viewport = page.getViewport({ scale: 1 });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height)), canvasContext = canvas.getContext("2d");
      await page.render({ canvas, canvasContext, viewport }).promise;
      const rgba = canvasContext.getImageData(0, 0, canvas.width, canvas.height).data;
      let colored = 0;
      for (let p = 0; p < rgba.length; p += 4) {
        if (Math.max(rgba[p], rgba[p + 1], rgba[p + 2]) - Math.min(rgba[p], rgba[p + 1], rgba[p + 2]) > 65) colored++;
      }
      rendered.push({ colored, text: (await page.getTextContent()).items.map((t) => t.str).join(" ") });
    }
    return rendered;
  } finally { await task.destroy(); }
}

async function operators(bytes) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return doc.getPages().map((page) => {
    const contents = page.node.Contents();
    const entries = contents instanceof PDFArray ? contents.asArray().map((ref) => doc.context.lookup(ref)) : [contents];
    return entries.filter((stream) => stream instanceof PDFRawStream).map((stream) => Buffer.from(decodePDFRawStream(stream).decode()).toString("hex"));
  });
}


// Hosted native export verified on 736e1c7 in desktop WebKit. Generate the
// same ordinary PDF here so the test needs no checked-in binary or download.
const rotated = await (async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([400, 500]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.setCropBox(60, 75, 240, 300);
  page.setRotation(degrees(90));
  page.drawText("VISIBLE", { x: 135, y: 230, font, size: 12 });
  page.drawText("HIDDEN", { x: 4, y: 160, font, size: 12 });
  const path = join(mkdtempSync(join(tmpdir(), "e2e-crop-")), "rotated-90.pdf");
  writeFileSync(path, await pdf.save());
  return path;
})();

const full = (c) => c.join() === "0,0,595,842";
const spec = {
  slug: "crop-pdf",
  files: ["report.pdf"],
  prepare: (h) => h.waitStage(),
  variants: {
    "defaults (auto-crop)": {
      set: async (h) => { await h.properties(); await h.icon("crop", "main aside").click(); },
      check: (r) => must(r.type === "pdf" && r.pages === 3 && r.crop.every((c) => !full(c)), `${r.type} crop boxes ${JSON.stringify(r.crop)}`),
    },
    "auto trim fits ink on all page sizes and preserves the blank page": {
      files: [mixed],
      set: (h) => h.icon("crop", "main aside").click(),
      check: async (r, h) => {
        must(r.type === "pdf" && r.pages === 3, `wrong export: ${r.type} ${r.pages}p`);
        const original = readFileSync(h.fx(mixed)), exported = readFileSync(r.path);
        const before = await visibleInk(original), after = await visibleInk(exported);
        must(after[0].text.includes("TOP RECORD") && after[1].text.includes("BOTTOM RECORD"), "trim hid text in the downloaded PDF");
        must(after.slice(0, 2).every((page, i) => page.colored > before[i].colored * 0.85), "trim cut off ink on a nonblank page");
        must(after[2].colored === 0 && after[2].text === "", "blank page was altered");
        must(r.crop[0][2] < 400 && r.crop[1][3] < 690, "shared white margins were not trimmed");
        must(JSON.stringify(await operators(exported)) === JSON.stringify(await operators(original)), "crop changed existing PDF drawing instructions");
        return "top-left and bottom-right ink remain visible on differently sized pages; original operators unchanged";
      },
    },
    "auto trim current page leaves all other page boxes untouched": {
      files: [mixed],
      set: async (h) => { await h.radio("cropScope", 1); await h.icon("crop", "main aside").click(); },
      check: (r) => {
        must(r.type === "pdf" && r.pages === 3 && r.crop[0][2] < 200 && r.crop[0][3] < 80, "current page was not tightly trimmed");
        must(r.crop[1].join() === "0,0,520,690" && r.crop[2].join() === "0,0,300,460", "trim touched an unselected page");
      },
    },
    "auto trim includes the bounds of every file in a batch": {
      files: [mixed, "organize-crop-second.pdf"],
      set: (h) => h.icon("crop", "main aside").click(),
      check: async (r) => {
        must(r.type === "zip" && r.entries.length === 2, "expected both cropped PDFs in the ZIP");
        const zip = await JSZip.loadAsync(readFileSync(r.path));
        const first = await zip.file("organize-crop-mixed-cropped.pdf").async("nodebuffer");
        const second = await zip.file("organize-crop-second-cropped.pdf").async("nodebuffer");
        const a = await visibleInk(first), b = await visibleInk(second);
        must(a[0].text.includes("TOP RECORD") && a[1].text.includes("BOTTOM RECORD"), "trim hid ink in the first PDF");
        must(b[0].text.includes("SECOND FILE") && b[0].colored > 500, "trim hid ink in the second PDF");
        return "the shared box contains independently placed ink in both downloaded PDFs";
      },
    },
    "two files, one box": {
      files: ["report.pdf", "report-v2.pdf"],
      set: (h) => h.drag(0.1, 0.1, 0.8, 0.6),
      check: (r) => {
        must(r.type === "zip" && r.entries.length === 2, `${r.type} with ${r.entries?.length} files`);
        const boxes = new Set(r.entries.flatMap((e) => e.crop.map((c) => c.join())));
        must(boxes.size === 1 && !full(r.entries[0].crop[0]), `crop boxes ${[...boxes].join(" | ")}`);
      },
    },
    // 20 mm typed on each side = 56.7 pt off each edge of the A4 page (box is x, y, width, height).
    "margins typed in mm": {
      set: async (h) => {
        await h.properties();
        for (const k of ["top", "right", "bottom", "left"]) {
          const f = h.page.locator(`main [data-crop-margins] input[data-side="${k}"]`);
          await f.fill("20"); await f.press("Enter");
        }
      },
      check: (r) => {
        const c = r.crop[0], near = (a, b) => Math.abs(a - b) < 1;
        must(r.type === "pdf" && near(c[0], 56.7) && near(c[1], 56.7) && near(c[2], 481.6) && near(c[3], 728.6), `${r.type} crop box ${JSON.stringify(c)}`);
      },
    },
    "asymmetric margins use visual edges on an already cropped and rotated page": {
      files: [rotated],
      set: async (h) => {
        for (const [side, mm] of Object.entries({ top: 10, right: 20, bottom: 30, left: 40 })) {
          const input = h.page.locator(`main [data-crop-margins] input[data-side="${side}"]`);
          await input.fill(String(mm)); await input.press("Enter");
        }
      },
      check: async (r) => {
        must(r.type === "pdf" && r.pages === 1, "expected one downloaded PDF page");
        const bytes = readFileSync(r.path);
        const page = (await PDFDocument.load(bytes)).getPage(0);
        must(page.getRotation().angle === 90, "rotation changed");
        const box = page.getCropBox(), media = page.getMediaBox(), pt = 72 / 25.4;
        // At 90 degrees, the visual top/left move the PDF x/y origins.
        const expected = { x: 60 + 10 * pt, y: 75 + 40 * pt, width: 240 - 40 * pt, height: 300 - 60 * pt };
        must(Object.entries(expected).every(([k, v]) => Math.abs(box[k] - v) < 0.4 && Math.abs(media[k] - v) < 0.4), `wrong visual crop: ${JSON.stringify({ box, media })}`);
        const [visible] = await visibleInk(bytes);
        must(visible.text === "VISIBLE", `unexpected visible text: ${visible.text}`);
        return "rotation and visual margins preserved; previously cropped text did not reappear";
      },
    },
    "current page": {
      set: async (h) => { await h.radio("cropScope", 1); await h.drag(0.1, 0.1, 0.8, 0.6); },
      check: (r) => must(r.type === "pdf" && r.pages === 3 && !full(r.crop[0]) && full(r.crop[1]), `${r.type} crop boxes ${JSON.stringify(r.crop)}`),
    },
  },
};
export default spec;
