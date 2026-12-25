import sharp from "sharp";
import { bundleKit } from "./lib/bundle.mjs";
import { base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";
const server = await ensureServer();
const code = await bundleKit(), report = recorder("backgrounds");
for (const engine of engines()) {
  const browser = await launch(engine);
  try {
    const page = await browser.newPage();
    await page.route("**/__qa/background", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Background generator tests</title>" }));
    await page.goto(base + "/__qa/background");
    await page.addScriptTag({ content: code });
    const generate = (o) => page.evaluate((o) => window.QA.blobs("background-generator", { o }), o);
    const image = (r) => { must(r.files?.[0], r.error ?? "No background file"); return sharp(Buffer.from(r.files[0].b64, "base64")); };
    await report.test(engine, "tiny dotted custom size renders at exactly the requested dimensions", async () => {
      const r = await generate({ kind: "dots", size: "3×5", fmt: "png" });
      const { width, height } = await image(r).metadata();
      must(width === 3 && height === 5, JSON.stringify({ width, height }));
    });
    await report.test(engine, "gradient angle determines which side contains each end color", async () => {
      const run = async (angle) => {
        const r = await generate({ kind: "linear", size: "100x50", a: "#ff0000", b: "#888888", c: "#0000ff", angle, fmt: "png" });
        return image(r).raw().toBuffer({ resolveWithObject: true });
      };
      const { data, info: { channels } } = await run(90);
      must(data[0] > data[2] && data[99 * channels] < data[99 * channels + 2], "positive angle must run left to right");
      const { data: reverse } = await run(270);
      must(reverse[0] < reverse[2] && reverse[99 * channels] > reverse[99 * channels + 2], "reverse angle must run right to left");
    });
    await report.test(engine, "malformed sizes and sizes over the canvas budget are explicit errors", async () => {
      must((await generate({ size: "1600" })).error?.includes("width and height"), "missing height was not reported");
      must((await generate({ size: "16384x16384" })).error?.includes("megapixels"), "oversize request was not reported");
      must((await generate({ size: "1920x1080", kind: "dots", spacing: 1 })).error?.includes("between dots"), "dense dots were silently changed");
    });
    await page.close();
  } finally { await browser.close(); }
}
server?.kill();
process.exitCode = report.finish() ? 1 : 0;
