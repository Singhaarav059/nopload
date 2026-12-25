// The same PDF.js build and worker the app loads, in a browser without the
// new Map methods. Read and render real PDF pages, not just module imports.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { engines, launch, must, recorder, root } from "./lib/common.mjs";

const common = readFileSync(join(root, "src/lib/pdf/common.ts"), "utf8");
const vendor = readFileSync(join(root, "scripts/vendor.mjs"), "utf8");
const modulePath = common.match(/import\("pdfjs-dist\/([^"]+\.mjs)"\)\.then/)?.[1] ?? "build/pdf.mjs";
const workerPath = vendor.match(/pkgDir\("pdfjs-dist"\), (.*)\), "pdf\.worker\.min\.mjs"/)?.[1].match(/"([^"]+)"/g)?.map((s) => s.slice(1, -1)).join("/");
must(workerPath, "PDF.js vendor worker entry was not found");
const pdf = await PDFDocument.create();
const font = await pdf.embedFont(StandardFonts.Helvetica);
const a = pdf.addPage([180, 140]), b = pdf.addPage([180, 140]);
a.drawText("PDF render check", { x: 10, y: 110, font, size: 13 });
a.drawRectangle({ x: 20, y: 20, width: 50, height: 30, color: rgb(1, 0, 0) });
b.drawText("Page two", { x: 10, y: 105, font, size: 13 });
const bytes = Buffer.from(await pdf.save());
const dist = join(root, "node_modules/pdfjs-dist");
const hideModernMap = "delete Map.prototype.getOrInsertComputed; delete Map.prototype.getOrInsert; delete WeakMap.prototype.getOrInsertComputed; delete WeakMap.prototype.getOrInsert;\n";

const headers = JSON.parse(readFileSync(join(root, "security-headers.json"), "utf8"));
const server = createServer((req, res) => {
  for (const { key, value } of headers) res.setHeader(key, value);
  const path = new URL(req.url, "http://localhost").pathname;
  try {
    if (path === "/") { res.setHeader("Content-Type", "text/html"); res.end("<!doctype html><title>PDF compatibility</title>"); }
    else if (path === "/pdf.mjs" || path === "/worker.mjs") {
      res.setHeader("Content-Type", "application/javascript");
      const data = readFileSync(join(dist, path === "/pdf.mjs" ? modulePath : workerPath));
      res.end(path === "/pdf.mjs" ? data : Buffer.concat([Buffer.from(hideModernMap), data]));
    } else if (path === "/test.pdf") { res.setHeader("Content-Type", "application/pdf"); res.end(bytes); }
    else if (/^\/pdfjs\/(?:standard_fonts|cmaps|wasm|iccs)\/[a-z0-9._-]+$/i.test(path)) {
      if (path.endsWith(".wasm")) res.setHeader("Content-Type", "application/wasm");
      res.end(readFileSync(join(dist, path.slice("/pdfjs/".length))));
    } else { res.statusCode = 404; res.end(); }
  } catch { res.statusCode = 404; res.end(); }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const results = recorder("pdf-browser-compat");
try {
  for (const engine of engines()) {
    const browser = await launch(engine);
    try {
      await results.test(engine, "PDF reading and painted pixels work without modern Map methods", async () => {
        const tab = await browser.newPage();
        try {
          await tab.addInitScript(hideModernMap);
          await tab.goto(`http://127.0.0.1:${server.address().port}/`);
          const out = await tab.evaluate(async () => {
            if (Map.prototype.getOrInsertComputed) throw new Error("fixture still has native Map method");
            const pdf = await import("/pdf.mjs");
            pdf.GlobalWorkerOptions.workerSrc = "/worker.mjs";
            const doc = await pdf.getDocument({ url: "/test.pdf", standardFontDataUrl: "/pdfjs/standard_fonts/", wasmUrl: "/pdfjs/wasm/" }).promise;
            try {
              const first = await doc.getPage(1), second = await doc.getPage(2);
              const canvas = document.createElement("canvas");
              canvas.width = 180; canvas.height = 140;
              const ctx = canvas.getContext("2d");
              await first.render({ canvas, canvasContext: ctx, viewport: first.getViewport({ scale: 1 }) }).promise;
              const text = (await second.getTextContent()).items.map((i) => i.str).join(" ");
              return { pages: doc.numPages, text, color: [...ctx.getImageData(25, 110, 1, 1).data], thumbnail: canvas.toDataURL("image/jpeg").startsWith("data:image/jpeg") };
            } finally { await doc.loadingTask.destroy(); }
          });
          must(out.pages === 2 && out.text.includes("Page two"), JSON.stringify(out));
          must(out.color.join(",") === "255,0,0,255" && out.thumbnail, JSON.stringify(out));
          return `${out.pages} pages, visible vector ink, text and JPEG thumbnail`;
        } finally { await tab.close(); }
      });
    } finally { await browser.close(); }
  }
} finally { server.close(); }
process.exitCode = results.finish() ? 1 : 0;
