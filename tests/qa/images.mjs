// Image tools end to end in a real browser, sizes checked by ffprobe: the crop
// area and shape land where asked, and the crop box on the page drags, keeps its
// shape, takes typed pixels and crops exactly what it shows, at desktop and
// phone width.
//
//   BASE_URL=http://localhost:3000 node tests/qa/images.mjs [--browsers chromium] [--only <case regex>]
//
// Pictures are made by ffmpeg in a temp folder of their own. Results:
// tests/qa/.results/images-<browser>.json.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { arg, base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";
import { bundleKit } from "./lib/bundle.mjs";

const only = arg("only") ? new RegExp(arg("only")) : null;
const server = await ensureServer();
const code = await bundleKit();
const R = recorder("images");
const FX = mkdtempSync(join(tmpdir(), "qa-images-"));
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
ff("-f", "lavfi", "-i", "testsrc2=size=1200x800:duration=1", "-frames:v", "1", join(FX, "wide.png"));
ff("-f", "lavfi", "-i", "testsrc2=size=600x900:duration=1", "-frames:v", "1", "-q:v", "3", join(FX, "tall.jpg"));
ff("-f", "lavfi", "-i", "testsrc2=size=320x200:duration=1", "-frames:v", "1", join(FX, "small.bmp"));

const size = (buf, name) => {
  const p = join(FX, `out-${Date.now()}-${name.replace(/[^\w.-]/g, "_")}`);
  writeFileSync(p, buf);
  try {
    const j = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height,codec_name", "-of", "json", p]).toString());
    return { w: j.streams[0].width, h: j.streams[0].height, codec: j.streams[0].codec_name };
  } finally { rmSync(p, { force: true }); }
};
const near = (x, want, tol, what) => must(Math.abs(x - want) <= tol, `${what} ${x}, wanted ${want} ± ${tol}`);
const dims = (p) => p.map((x) => `${x.w}×${x.h}`).join(", ");

const CASES = [
  ["crop 1:1 centred", "crop-image", ["wide.png"], { ratio: "1:1", anchor: "c" }, (r, p) => must(p[0].w === 800 && p[0].h === 800, dims(p))],
  ["crop free area", "crop-image", ["wide.png"], { ratio: "free", x: 10, y: 25, w: 50, h: 50 }, (r, p) => must(p[0].w === 600 && p[0].h === 400, dims(p))],
  ["crop 16:9 inside area", "crop-image", ["wide.png"], { ratio: "16:9", anchor: "t", x: 0, y: 0, w: 50, h: 100 }, (r, p) => { near(p[0].w, 600, 1, "width"); near(p[0].h, 338, 1, "height"); }],
  ["crop typed shape 3:2 on tall", "crop-image", ["tall.jpg"], { ratio: "3:2", anchor: "b" }, (r, p) => { near(p[0].w, 600, 1, "width"); near(p[0].h, 400, 1, "height"); }],
  ["crop batch keeps percent", "crop-image", ["wide.png", "tall.jpg"], { ratio: "free", x: 0, y: 0, w: 50, h: 50 }, (r, p) => { must(p.length === 2, `files ${p.length}`); must(p[0].w === 600 && p[0].h === 400 && p[1].w === 300 && p[1].h === 450, dims(p)); }],
  // Narrow converters: the page's pair by default, any other format on request.
  ["jpg-to-png default is PNG", "jpg-to-png", ["tall.jpg"], {}, (r, p) => must(p[0].codec === "png" && r.files[0].name.endsWith(".png"), `${p[0].codec} ${r.files[0].name}`)],
  ["jpg-to-png to WebP", "jpg-to-png", ["tall.jpg"], { to: "webp", q: 0.7 }, (r, p) => must(p[0].codec === "webp" && r.files[0].name.endsWith(".webp"), `${p[0].codec} ${r.files[0].name}`)],
  ["bmp-to-png to TIFF", "bmp-to-png", ["small.bmp"], { to: "tiff" }, (r, p) => must(p[0].codec === "tiff" && /\.tiff?$/.test(r.files[0].name), `${p[0].codec} ${r.files[0].name}`)],
  ["png-to-jpg to AVIF capped", "png-to-jpg", ["wide.png"], { to: "avif", max: "800" }, (r, p) => must(p[0].w === 800 && p[0].h === 533 && r.files[0].name.endsWith(".avif"), `${dims(p)} ${r.files[0].name}`)],
  ["png-to-ico default is ICO", "png-to-ico", ["wide.png"], {}, (r) => must(r.files[0].name.endsWith(".ico"), r.files[0].name)],
];

for (const engine of engines()) {
  const browser = await launch(engine);
  const ctx = await browser.newContext({ bypassCSP: true });
  await ctx.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/__qa/harness") return r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset=utf-8><title>qa</title><body></body>" });
    if (u.pathname.startsWith("/__qa/fx/")) { const p = join(FX, decodeURIComponent(u.pathname.slice(9))); return existsSync(p) ? r.fulfill({ body: readFileSync(p) }) : r.fulfill({ status: 404, body: "missing" }); }
    return r.continue();
  });
  const page = await ctx.newPage();
  await page.goto(base + "/__qa/harness");
  await page.addScriptTag({ content: code });
  await page.waitForFunction(() => !!window.QA);
  for (const [name, slug, files, o, check] of CASES) {
    if (only && !only.test(name)) continue;
    await R.test(engine, name, async () => {
      const r = await page.evaluate(([s, spec]) => window.QA.blobs(s, spec), [slug, { files, o }]);
      must(!r.error, r.error);
      const p = (r.files ?? []).map((f) => size(Buffer.from(f.b64, "base64"), f.name));
      check(r, p);
      return dims(p);
    });
  }
  // The crop box through the real page: drag a corner, move it, type a width, crop.
  for (const [label, vp] of [["desktop", { width: 1280, height: 900 }], ["phone", { width: 360, height: 740 }]]) {
    if (only && !only.test(`ui ${label}`)) continue;
    await R.test(engine, `ui crop box ${label}`, async () => {
      const c2 = await browser.newContext({ viewport: vp, hasTouch: label === "phone" });
      const pg = await c2.newPage();
      try {
        await pg.goto(`${base}/en/crop-image`, { waitUntil: "load" });
        await pg.waitForSelector('[data-kit-tool="crop-image"]', { timeout: 30000 });
        await pg.locator("[data-tray] input[type=file]").first().setInputFiles({ name: "wide.png", mimeType: "image/png", buffer: readFileSync(join(FX, "wide.png")) });
        await pg.waitForSelector("[data-crop-box]", { timeout: 20000 });
        const nums = () => pg.$$eval("[data-crop-num]", (els) => els.map((e) => +e.value));
        must(JSON.stringify(await nums()) === "[200,0,800,800]", `start ${await nums()}`);
        // Drag the bottom-right corner up and left: the box stays square.
        await pg.locator('[data-crop-handle="se"]').evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
        await pg.waitForTimeout(300);
        const h = await pg.locator('[data-crop-handle="se"]').boundingBox();
        const cx = h.x + h.width / 2, cy = h.y + h.height / 2, stage = await pg.locator("[data-cropbox] [data-grab=new]").boundingBox(), d = stage.width * 0.2;
        if (process.env.QA_DEBUG) console.log(label, h, await pg.evaluate(([a, b]) => { const e = document.elementFromPoint(a, b); return e?.outerHTML.slice(0, 120) + " | " + innerHeight + " " + scrollY; }, [cx, cy]));
        await pg.mouse.move(cx, cy); await pg.mouse.down();
        await pg.mouse.move(cx - d / 2, cy - d / 2, { steps: 4 }); await pg.mouse.move(cx - d, cy - d * 0.6, { steps: 4 });
        await pg.mouse.up();
        const [x, y, w, hh] = await nums();
        must(Math.abs(w - hh) <= 1 && w < 760 && w > 400 && Math.abs(x - 200) <= 1 && y === 0, `after corner drag ${[x, y, w, hh]}`);
        // Move by keyboard, then free shape with a typed width.
        await pg.locator("[data-crop-box]").focus();
        await pg.keyboard.press("Shift+ArrowDown");
        must((await nums())[1] === 10, `after Shift+↓ ${await nums()}`);
        await pg.locator("label", { hasText: /^Aspect/ }).locator("select").first().selectOption("free");
        await pg.locator("[data-crop-num=w]").fill("300");
        await pg.waitForFunction(() => document.querySelector("[data-crop-num=w]")?.value === "300");
        const want = await nums();
        // Run and read the result picture's size.
        const run = pg.locator("[data-kit-run]").first();
        if (await run.isEnabled().catch(() => false)) await run.click();
        const got = await pg.evaluate(() => new Promise((res) => { const t0 = Date.now(); const f = () => { const i = document.querySelector(".kw-out img"); if (i?.naturalWidth) res([i.naturalWidth, i.naturalHeight]); else if (Date.now() - t0 > 20000) res(null); else setTimeout(f, 200); }; f(); }));
        must(got && Math.abs(got[0] - want[2]) <= 1 && Math.abs(got[1] - want[3]) <= 1, `result ${got} vs box ${want}`);
        const wide = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        must(wide <= 0, `page scrolls sideways by ${wide}px`);
        return `box ${want.join(",")} → ${got.join("×")}`;
      } finally { await c2.close(); }
    });
  }
  await browser.close();
}
rmSync(FX, { recursive: true, force: true });
process.exitCode = R.finish() ? 1 : 0;
server?.kill();
