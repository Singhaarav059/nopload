// Pixel and size assertions against the actual tool engine in a real browser.
import sharp from "sharp";
import { bundleEntry, bundleKit } from "./lib/bundle.mjs";
import { base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";

const server = await ensureServer();
const code = await bundleKit();
const previewCode = await bundleEntry("tests/qa/lib/display-preview.ts", "qa-display-preview");
const r = recorder("image-constraints");
const width = 512, height = 384;
let seq = 1;
const rgba = Buffer.from(Array.from({ length: width * height * 4 }, (_, i) => {
  seq = (Math.imul(seq, 1664525) + 1013904223) >>> 0;
  return i % 4 === 3 ? 255 : seq >>> 24;
}));
const square = (size) => sharp({ create: { width: size, height: size, channels: 4, background: "#ffffff" } }).png().toBuffer();
const mirrorWidth = 7, mirrorHeight = 5;
const mirrorPixel = (x, y) => {
  if ((x % 3 === 0) !== (y % 3 === 0)) return [0, 0, 0, 0];
  // Partial-alpha primary colours are exact despite browser premultiplication
  // and unpremultiplication rounding; opaque pixels encode their coordinates.
  if ((x + y) % 2 === 0) return [[255, 0, 0, 128], [0, 255, 0, 128], [0, 0, 255, 128]][(x + 2 * y) % 3];
  return [28 + x * 30, 22 + y * 41, 180 - x * 19, 255];
};
const mirrorRgba = Buffer.from(Array.from({ length: mirrorWidth * mirrorHeight }, (_, i) => mirrorPixel(i % mirrorWidth, Math.floor(i / mirrorWidth))).flat());
const files = {
  "mirror.png": await sharp(mirrorRgba, { raw: { width: mirrorWidth, height: mirrorHeight, channels: 4 } }).png().toBuffer(),
  "noise.png": await sharp(rgba, { raw: { width, height, channels: 4 } }).png().toBuffer(),
  "small.png": await square(32),
  "large.png": await square(64),
  "too-large.tiff": await sharp({ create: { width: 4096, height: 4096, channels: 3, background: "#ffffff" } }).tiff({ compression: "deflate" }).toBuffer(),
};

try {
  for (const engine of engines()) {
    const browser = await launch(engine);
    try {
      const ctx = await browser.newContext({ bypassCSP: true });
      await ctx.route("**/*", (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === "/__qa/harness") return route.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset=utf-8><title>Image QA</title>" });
        if (path.startsWith("/__qa/fx/")) {
          const body = files[path.slice(9)];
          return body ? route.fulfill({ body, contentType: path.endsWith(".tiff") ? "image/tiff" : "image/png" }) : route.fulfill({ status: 404 });
        }
        return route.continue();
      });
      const page = await ctx.newPage();
      await page.goto(base + "/__qa/harness");
      await page.addScriptTag({ content: code });
      await page.addScriptTag({ content: previewCode });
      const run = (slug, spec) => page.evaluate(([slug, spec]) => window.QA.blobs(slug, spec), [slug, spec]);
      await r.test(engine, "compress image keeps exact pixels and reports an impossible byte limit", async () => {
        const out = await run("compress-image-to-kb", { files: ["noise.png"], o: { fmt: "png", kb: 2, exw: width, exh: height } });
        must(out.files?.length === 1, JSON.stringify(out).slice(0, 180));
        const bytes = Buffer.from(out.files[0].b64, "base64");
        const size = await sharp(bytes).metadata();
        must(size.width === width && size.height === height, `unexpected size ${size.width}×${size.height}`);
        must(bytes.length > 2048 && /exceeds|requested dimensions/i.test(out.note ?? ""), `unexpected result ${bytes.length}: ${out.note}`);
        return `${size.width}×${size.height}, ${bytes.length} bytes; limit explained`;
      });
      await r.test(engine, "Image Compressor offers real raw and Deflate TIFF", async () => {
        const outputs = [];
        for (const [e_tiffz, compression] of [[false, 1], [true, 8]]) {
          const result = await run("image-compressor", { files: ["large.png"], o: { fmt: "tiff", e_tiffz, keepSmaller: false } });
          must(result.files?.length === 1 && /\.tiff?$/.test(result.files[0].name), JSON.stringify(result).slice(0, 180));
          const data = Buffer.from(result.files[0].b64, "base64");
          const ifd = data.readUInt32LE(4), n = data.readUInt16LE(ifd);
          const tag = Array.from({ length: n }, (_, index) => ifd + 2 + index * 12).find((p) => data.readUInt16LE(p) === 259);
          must(tag && data.readUInt16LE(tag + 8) === compression, `wrong TIFF compression tag; expected ${compression}`);
          const { data: pixels, info } = await sharp(data).removeAlpha().raw().toBuffer({ resolveWithObject: true });
          must(info.width === 64 && info.height === 64 && pixels.every((v) => v === 255), "TIFF output changed dimensions or pixels");
          const preview = await page.evaluate(async ({ b64, name }) => {
            const input = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: "image/tiff" });
            const png = await window.decodeDisplayPreview(input, name);
            if (png?.type !== "image/png") return null;
            const image = await createImageBitmap(png);
            const cv = new OffscreenCanvas(image.width, image.height), g = cv.getContext("2d");
            g.drawImage(image, 0, 0); image.close();
            return [cv.width, cv.height, ...g.getImageData(32, 32, 1, 1).data];
          }, result.files[0]);
          must(preview?.join() === "64,64,255,255,255,255", `missing or incorrect TIFF preview: ${preview}`);
          outputs.push(data.length);
        }
        must(outputs[1] < outputs[0], "Deflate must shrink this solid image");
        const declined = await page.evaluate(async () => {
          const input = await fetch("/__qa/fx/too-large.tiff").then((r) => r.blob());
          return (await window.decodeDisplayPreview(input, "too-large.tiff")) === null;
        });
        must(declined, "large TIFF preview exceeded the pixel cap");
        return `Lossless TIFF, ${outputs[0]} B raw / ${outputs[1]} B Deflate; large preview declined`;
      });
      for (const side of ["left", "right", "top", "bottom"]) {
        await r.test(engine, `mirror alpha pixels ${side}`, async () => {
          const out = await run("mirror-image", { files: ["mirror.png"], o: { side, fmt: "png" } });
          must(out.files?.length === 1 && /\.png$/.test(out.files[0].name), JSON.stringify(out).slice(0, 180));
          const { data, info } = await sharp(Buffer.from(out.files[0].b64, "base64")).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
          must(info.width === mirrorWidth && info.height === mirrorHeight, `wrong size ${info.width}×${info.height}`);
          for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
            const rx = mirrorWidth - 1 - x, ry = mirrorHeight - 1 - y;
            const want = mirrorPixel(side === "left" ? Math.min(x, rx) : side === "right" ? Math.max(x, rx) : x,
              side === "top" ? Math.min(y, ry) : side === "bottom" ? Math.max(y, ry) : y);
            const i = (y * info.width + x) * 4, got = [...data.subarray(i, i + 4)];
            must(got[3] === want[3] && (!want[3] || got.slice(0, 3).every((v, c) => Math.abs(v - want[c]) <= 1)),
              `${side} (${x},${y}): RGBA ${got} expected ${want}`);
          }
          return { ok: true, slug: "mirror-image", optionKeys: ["side", "fmt"], optionValues: { side, fmt: "png" },
            detail: `${info.width}×${info.height} · every decoded RGBA pixel, including centre and discarded half` };
        });
      }
      await r.test(engine, "different source sizes are not pixel-identical after optional scaling", async () => {
        for (const align of ["actual", "scale"]) {
          const out = await run("compare-images", { files: ["small.png", "large.png"], o: { align, tol: 16 } });
          const same = out.stats?.find(([label]) => /pixel-identical/i.test(label));
          must(same?.[1] === "No", `${align}: ${JSON.stringify(out.stats)}`);
        }
        return "Original and scaled views both retain the source-size distinction";
      });
    } finally {
      await browser.close();
    }
  }
} finally {
  server?.kill();
}
process.exitCode = r.finish() ? 1 : 0;
