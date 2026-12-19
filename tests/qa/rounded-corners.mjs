// Independent decoded-output coverage of the Round Image Corners tool.
//   node tests/qa/rounded-corners.mjs --browsers chromium,webkit [--only regex]
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { bundleKit } from "./lib/bundle.mjs";
import { arg, base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";

const slug = "rounded-corners", r = recorder(slug);
const server = await ensureServer();
const only = arg("only") ? new RegExp(arg("only")) : null;
const W = 96, H = 84;
const face = [224, 26, 63, 255];
const source = async (width, height, hole = false) => {
  const bytes = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const clear = hole && Math.abs(x - width / 2) < 9 && Math.abs(y - height / 2) < 9;
    bytes.set(clear ? [0, 0, 0, 0] : face, (y * width + x) * 4);
  }
  return sharp(bytes, { raw: { width, height, channels: 4 } }).png().toBuffer();
};
const files = { "icon.png": await source(W, H, true), "tiny.png": await source(40, 24) };
const sample = async (raw, width = W, height = H, format = "png") => {
  const image = sharp(raw);
  const meta = await image.metadata();
  const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  must(meta.format === format && info.width === width && info.height === height && info.channels === 4, "wrong image size or format: " + JSON.stringify(meta));
  return (x, y) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
};
const checkCorners = (at, values, w = W, h = H) => {
  const alpha = [[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]].map(([x, y]) => at(x, y)[3]);
  must(alpha.join() === values.join(), "corner alpha TL,TR,BR,BL got " + alpha + ", wanted " + values);
};
const close = (actual, expected, tol = 0) => actual.every((n, i) => Math.abs(n - expected[i]) <= tol);
const variants = {
  all: [0, 0, 0, 0], top: [0, 0, 255, 255], bottom: [255, 255, 0, 0],
  left: [0, 255, 255, 0], right: [255, 0, 0, 255], "tl-br": [0, 255, 0, 255],
};
const cases = [
  ...Object.entries(variants).map(([which, corners]) => ["corner selection " + which, { which, r: 38, bgk: "clear", fmt: "png" }, async (bytes) => {
    const at = await sample(bytes); checkCorners(at, corners);
    must(at(48, 42)[3] === 0 && close(at(32, 29), face), "source transparency or nearby pixels changed");
    return "96×84 PNG · TL/TR/BR/BL alpha " + corners.join("/") + " · original interior alpha preserved";
  }]),
  ["zero radius keeps square corners", { which: "all", r: 0, bgk: "clear", fmt: "png" }, async (bytes) => {
    const at = await sample(bytes); checkCorners(at, [255, 255, 255, 255]);
    return "all four corners are opaque with radius 0";
  }],
  ["coloured background fills corners and source holes", { which: "all", r: 35, bgk: "color", bg: "#126c46", fmt: "png" }, async (bytes) => {
    const at = await sample(bytes); checkCorners(at, [255, 255, 255, 255]);
    for (const p of [[0, 0], [48, 42]]) must(close(at(...p), [18, 108, 70, 255]), "wrong colour behind the picture");
    must(close(at(32, 29), face), "foreground changed");
    return "custom #126c46 visible at cut corners and through source alpha";
  }],
  ["JPEG transparent setting flattens against white", { which: "all", r: 35, bgk: "clear", fmt: "jpeg", q: 1 }, async (bytes) => {
    const at = await sample(bytes, W, H, "jpeg");
    for (const p of [[0, 0], [48, 42]]) must(close(at(...p), [255, 255, 255, 255], 18), "JPEG should use a white matte at " + p);
    return "96×84 JPEG · white matte at corner and through source alpha";
  }],
  ["thick inside border cannot repaint cut corners", { which: "all", r: 10, bw: 24, bc: "#16d85e", bgk: "clear", fmt: "png" }, async (bytes) => {
    const at = await sample(bytes); checkCorners(at, [0, 0, 0, 0]);
    must(close(at(48, 3), [22, 216, 94, 255]) && close(at(32, 29), face), "border should frame the image without covering the middle");
    return "24-px green border with transparent outer corners and unchanged interior";
  }],
  ["oversized border on small icon yields an intact image", { which: "all", r: 35, bw: 100, bc: "#16d85e", bgk: "clear", fmt: "png" }, async (bytes) => {
    const at = await sample(bytes, 40, 24); checkCorners(at, [0, 0, 0, 0], 40, 24);
    must(close(at(20, 2), [22, 216, 94, 255]) && close(at(20, 12), face), "border should fit the short dimension and preserve the center");
    return "40×24 PNG · fitted green border, transparent corners, red center";
  }, "tiny.png"],
];

try {
  const code = await bundleKit();
  for (const engine of engines()) {
    const browser = await launch(engine);
    try {
      const ctx = await browser.newContext({ bypassCSP: true });
      await ctx.route("**/__qa/harness", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Round Corners QA</title>" }));
      await ctx.route("**/__qa/fx/*.png", (route) => {
        const name = new URL(route.request().url()).pathname.split("/").pop();
        return files[name] ? route.fulfill({ body: files[name], contentType: "image/png" }) : route.fulfill({ status: 404 });
      });
      const page = await ctx.newPage(); await page.goto(base + "/__qa/harness");
      await page.addScriptTag({ content: code });
      await page.waitForFunction(() => !!window.QA?.blobs);
      for (const [name, o, check, file = "icon.png"] of cases) {
        if (only && !only.test(name)) continue;
        await r.test(engine, name, async () => {
          const got = await page.evaluate(([slug, o, file]) => window.QA.blobs(slug, { o, files: [file] }), [slug, o, file]);
          must(got.files?.length === 1, got.error ?? "no image was exported");
          return { ok: true, slug, scope: "engine-decoded-output", optionKeys: Object.keys(o), optionValues: o,
            detail: await check(Buffer.from(got.files[0].b64, "base64")) };
        });
      }
      await ctx.close();
      for (const [label, viewport, which] of [["desktop", { width: 1280, height: 900 }, "top"], ["phone", { width: 360, height: 740 }, "tl-br"]]) {
        if (only && !only.test("ui " + label)) continue;
        await r.test(engine, "ui " + label + ": corner selector and PNG download", async () => {
          const c = await browser.newContext({ viewport, hasTouch: label === "phone", isMobile: label === "phone" && engine !== "firefox", acceptDownloads: true });
          try {
            const p = await c.newPage();
            await p.goto(base + "/en/" + slug);
            const ws = p.locator('[data-kit-tool="' + slug + '"]');
            await ws.waitFor();
            await p.waitForFunction((s) => {
              const i = document.querySelector('[data-kit-tool="' + s + '"] #opt-which');
              return !!i && Object.keys(i).some((key) => key.startsWith("__reactProps"));
            }, slug);
            const drawer = ws.locator(".kw-panel .tk-grab");
            if (await drawer.isVisible() && await drawer.getAttribute("aria-expanded") === "false") await drawer.click();
            await ws.locator("#opt-which").selectOption(which);
            if (await drawer.isVisible() && await drawer.getAttribute("aria-expanded") === "true") await drawer.click();
            await ws.locator('[data-tray] input[type=file]:not([webkitdirectory])').first().setInputFiles({ name: "icon.png", mimeType: "image/png", buffer: files["icon.png"] });
            const download = ws.locator("section.kw-out").getByRole("button", { name: "Download", exact: true });
            const [file] = await Promise.all([p.waitForEvent("download", { timeout: 25000 }), download.click({ timeout: 24000 })]);
            const at = await sample(readFileSync(await file.path()));
            checkCorners(at, variants[which]);
            must(at(48, 42)[3] === 0, "PNG download did not preserve source alpha");
            const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
            must(overflow <= 1, "workspace scrolls sideways");
            return { ok: true, slug, scope: "browser-ui-decoded-download", viewport: label, optionKeys: ["which"],
              optionValues: { which }, detail: "downloaded and decoded selected corners; no sideways overflow" };
          } finally { await c.close(); }
        });
      }
    } finally { await browser.close(); }
  }
} finally { server?.kill(); }
process.exitCode = r.finish() ? 1 : 0;
