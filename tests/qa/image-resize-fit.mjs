// Test actual resized exports in a browser; Sharp independently decodes the geometry and pixels.
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { bundleKit } from "./lib/bundle.mjs";
import { arg, base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";

const server = await ensureServer(), r = recorder("image-resize-fit");
const only = arg("only") ? new RegExp(arg("only")) : null;
const slug = "image-resizer", W = 96, H = 64;
const pal = [[230, 24, 41, 255], [23, 210, 34, 255], [17, 35, 225, 255], [240, 217, 17, 255]];
const raw = Buffer.alloc(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw.set(pal[(x >= W / 2 ? 1 : 0) + (y >= H / 2 ? 2 : 0)], (y * W + x) * 4);
const css = (c) => "#" + c.slice(0, 3).map((n) => n.toString(16).padStart(2, "0")).join("");
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64" viewBox="0 0 96 64">' +
  pal.map((c, i) => '<rect x="' + (i % 2 ? 48 : 0) + '" y="' + (i > 1 ? 32 : 0) + '" width="48" height="32" fill="' + css(c) + '"/>').join("") +
  '</svg>');
// A second SVG is transparent outside a small center rectangle.
const alphaSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64"><rect x="24" y="16" width="48" height="32" fill="' + css(pal[0]) + '"/></svg>');
const srcWith = () => sharp(raw, { raw: { width: W, height: H, channels: 4 } });
const files = {
  "quadrants.png": { type: "image/png", bytes: await srcWith().png().toBuffer() },
  "quadrants.svg": { type: "image/svg+xml", bytes: svg },
  "transparent.svg": { type: "image/svg+xml", bytes: alphaSvg },
  "oriented.jpg": { type: "image/jpeg", bytes: await srcWith().jpeg({ quality: 100, chromaSubsampling: "4:4:4" }).withMetadata({ orientation: 6 }).toBuffer() },
};

async function read(bytes, w, h) {
  const png = sharp(bytes), meta = await png.metadata();
  must(meta.format === "png" && meta.width === w && meta.height === h, "expected PNG " + w + "×" + h + ", got " + meta.format + " " + meta.width + "×" + meta.height);
  const { data, info } = await png.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  must(info.channels === 4, "decoded pixels should have an alpha channel");
  return (x, y) => [...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
}
const eq = (got, want, tol = 0) => got.every((v, i) => Math.abs(v - want[i]) <= tol);
const checkAt = (get, coordinates, want, tol = 0) => {
  const got = get(...coordinates);
  must(eq(got, want, tol), "pixel at " + coordinates + ": " + got + ", wanted " + want);
};
const four = (get, w, h, indexes = [0, 1, 2, 3], tol = 0) => {
  [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]].forEach(([x, y], i) => checkAt(get, [Math.floor(w * x), Math.floor(h * y)], pal[indexes[i]], tol));
};
const exact = { mode: "exact", fmt: "png", method: "nearest" };
const cases = [
  ["contain allows real shrink with Don't enlarge", "quadrants.png", { ...exact, w: 120, h: 32, fit: "contain", noUp: true }, async (b) => {
    four(await read(b, 48, 32), 48, 32); return "48×32 despite a wide target box; all source quadrants remain";
  }],
  ["contain blocks real shrink with Don't shrink", "quadrants.png", { ...exact, w: 120, h: 32, fit: "contain", noDown: true }, async (b) => {
    four(await read(b, W, H), W, H); return "source 96×64 and corners unchanged";
  }],
  ...[["PNG", "quadrants.png"], ["SVG", "quadrants.svg"]].map(([kind, name]) => ["pad allows real shrink with Don't enlarge (" + kind + ")", name, { ...exact, w: 120, h: 32, fit: "pad", noUp: true, padc: "#114ca0" }, async (b) => {
    const get = await read(b, 120, 32);
    checkAt(get, [1, 2], [17, 76, 160, 255]); checkAt(get, [114, 2], [17, 76, 160, 255]);
    for (const [xy, k] of [[[47, 8], 0], [[72, 8], 1], [[47, 24], 2], [[72, 24], 3]]) checkAt(get, xy, pal[k]);
    return "120×32 canvas · a centred 48×32 " + kind + " image with coloured left/right pads";
  }]),
  ["cover allows real enlargement with Don't shrink", "quadrants.png", { ...exact, w: 32, h: 120, fit: "cover", noDown: true }, async (b) => {
    four(await read(b, 32, 120), 32, 120); return "32×120 central crop after scaling the image up; no padding";
  }],
  ["cover blocks real enlargement with Don't enlarge", "quadrants.png", { ...exact, w: 32, h: 120, fit: "cover", noUp: true }, async (b) => {
    four(await read(b, W, H), W, H); return "source pixels not enlarged";
  }],
  ["snapped dimensions honor Don't enlarge", "quadrants.png", { mode: "width", w: 95, mult: 40, noUp: true, fmt: "png", method: "nearest" }, async (b) => {
    four(await read(b, W, H), W, H); return "an 80px rounded height would exceed the 64px source, so source kept";
  }],
  ["fit preserves transparent SVG pixels", "transparent.svg", { ...exact, w: 120, h: 32, fit: "contain", noUp: true }, async (b) => {
    const get = await read(b, 48, 32);
    must(get(3, 3)[3] === 0 && get(43, 27)[3] === 0, "transparent SVG margins became opaque");
    checkAt(get, [24, 16], pal[0]);
    return "48×32 PNG with clear margins and a red center";
  }],
  ["EXIF orientation sets the displayed aspect before sizing", "oriented.jpg", { mode: "width", w: 32, noUp: true, fmt: "png", method: "nearest" }, async (b) => {
    four(await read(b, 32, 48), 32, 48, [2, 0, 3, 1], 18); return "orientation 6: 32×48 upright output, quadrants rotated once";
  }],
];

try {
  const code = await bundleKit();
  for (const engine of engines()) {
    const browser = await launch(engine);
    try {
      const cx = await browser.newContext({ bypassCSP: true });
      await cx.route("**/__qa/harness", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Resize Fit QA</title>" }));
      await cx.route("**/__qa/fx/*", (route) => {
        const f = files[new URL(route.request().url()).pathname.split("/").pop()];
        return f ? route.fulfill({ contentType: f.type, body: f.bytes }) : route.fulfill({ status: 404 });
      });
      const p = await cx.newPage(); await p.goto(base + "/__qa/harness");
      await p.addScriptTag({ content: code });
      await p.waitForFunction(() => !!window.QA?.blobs);
      for (const [caseName, file, values, check] of cases) {
        if (only && !only.test(caseName)) continue;
        await r.test(engine, caseName, async () => {
          const x = await p.evaluate(([slug, file, o]) => window.QA.blobs(slug, { files: [file], o }), [slug, file, values]);
          must(x.files?.length === 1, x.error ?? "single image expected");
          return { ok: true, scope: "engine-decoded-output", slug, optionKeys: Object.keys(values), optionValues: values,
            detail: await check(Buffer.from(x.files[0].b64, "base64")) };
        });
      }
      await cx.close();

      for (const [label, viewport] of [["desktop", { width: 1280, height: 900 }], ["phone", { width: 360, height: 740 }]]) {
        if (only && !only.test("ui " + label)) continue;
        await r.test(engine, "ui " + label + ": displayed EXIF size and PNG download", async () => {
          const c = await browser.newContext({ viewport, hasTouch: label === "phone", isMobile: label === "phone" && engine !== "firefox", acceptDownloads: true });
          try {
            const tab = await c.newPage(); await tab.goto(base + "/en/" + slug);
            const ws = tab.locator('[data-kit-tool="' + slug + '"]'); await ws.waitFor();
            await tab.waitForFunction(() => {
              const i = document.querySelector('[data-kit-tool="image-resizer"] #opt-mode');
              return i && Object.keys(i).some((key) => key.startsWith("__reactProps"));
            });
            const drawer = ws.locator(".kw-panel .tk-grab");
            if (await drawer.isVisible() && await drawer.getAttribute("aria-expanded") === "false") await drawer.click();
            await ws.locator("#opt-mode").selectOption("width");
            await ws.locator("#opt-w").fill("32");
            const fmt = ws.locator("#opt-fmt");
            if (!(await fmt.isVisible())) {
              const group = ws.locator("details").filter({ has: fmt }).last().locator("summary");
              if (await group.count()) await group.click();
            }
            await fmt.selectOption("png");
            if (await drawer.isVisible() && await drawer.getAttribute("aria-expanded") === "true") await drawer.click();
            const f = files["oriented.jpg"];
            await ws.locator('[data-tray] input[type=file]:not([webkitdirectory])').first().setInputFiles({ name: "oriented.jpg", mimeType: f.type, buffer: f.bytes });
            const action = ws.locator("section.kw-out").getByRole("button", { name: "Download", exact: true });
            const [d] = await Promise.all([tab.waitForEvent("download", { timeout: 25000 }), action.click({ timeout: 24000 })]);
            four(await read(readFileSync(await d.path()), 32, 48), 32, 48, [2, 0, 3, 1], 18);
            must(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "workspace scrolls sideways");
            return { ok: true, slug, scope: "browser-ui-decoded-download", viewport: label, optionKeys: ["mode", "w", "fmt"],
              optionValues: { mode: "width", w: 32, fmt: "png" }, detail: "upright EXIF PNG 32×48, correct quadrant order, no horizontal overflow" };
          } finally { await c.close(); }
        });
      }
    } finally { await browser.close(); }
  }
} finally { server?.kill(); }
process.exitCode = r.finish() ? 1 : 0;
