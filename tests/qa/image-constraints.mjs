// Pixel and size assertions against the actual tool engine in a real browser.
import sharp from "sharp";
import { bundleKit } from "./lib/bundle.mjs";
import { base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";

const server = await ensureServer();
const code = await bundleKit();
const r = recorder("image-constraints");
const width = 512, height = 384;
let seq = 1;
const rgba = Buffer.from(Array.from({ length: width * height * 4 }, (_, i) => {
  seq = (Math.imul(seq, 1664525) + 1013904223) >>> 0;
  return i % 4 === 3 ? 255 : seq >>> 24;
}));
const square = (size) => sharp({ create: { width: size, height: size, channels: 4, background: "#ffffff" } }).png().toBuffer();
const files = {
  "noise.png": await sharp(rgba, { raw: { width, height, channels: 4 } }).png().toBuffer(),
  "small.png": await square(32),
  "large.png": await square(64),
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
          return body ? route.fulfill({ body, contentType: "image/png" }) : route.fulfill({ status: 404 });
        }
        return route.continue();
      });
      const page = await ctx.newPage();
      await page.goto(base + "/__qa/harness");
      await page.addScriptTag({ content: code });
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
          outputs.push(data.length);
        }
        must(outputs[1] < outputs[0], "Deflate must shrink this solid image");
        return `Lossless TIFF, ${outputs[0]} B raw / ${outputs[1]} B Deflate`;
      });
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
