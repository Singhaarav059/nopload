// Renders every tool's 3D object (src/components/three/models) to a still
// WebP in public/objects/, for tool cards and tool page heads: the same scene,
// lights and accumulation as the live object, at the finished pose, on a
// transparent background with its shadow.
//
//   CHROME_PATH=… node scripts/render-objects.mjs [--only merge,compress] [--spp 64]
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import pw from "playwright-core";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const only = arg("only") ? new Set(arg("only").split(",")) : null;
const spp = +arg("spp", 64);
const W = 720, H = 540;

const tmp = mkdtempSync(join(tmpdir(), "objects-"));
const bundle = join(tmp, "objects.js");
execFileSync("npx", ["--yes", "esbuild@0.25.12", join(root, "scripts/render-objects.entry.ts"), "--bundle", "--format=iife", "--platform=browser", `--outfile=${bundle}`, `--alias:@=${join(root, "src")}`, "--target=es2022", "--log-level=error", '--define:process.env.NODE_ENV="production"', '--banner:js=var process = { env: { NODE_ENV: "production" } };'], { stdio: "inherit" });

const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.route("https://objects.test/", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" }));
await page.route("https://objects.test/objects.js", (r) => r.fulfill({ contentType: "text/javascript", body: readFileSync(bundle) }));
page.on("pageerror", (e) => console.log("page error:", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console:", m.text()));
await page.goto("https://objects.test/");
await page.addScriptTag({ url: "https://objects.test/objects.js" });
const tools = (await page.evaluate(() => window.tools)).filter((t) => !only || only.has(t));
const out = arg("out") ?? join(root, "public/objects");
mkdirSync(out, { recursive: true });
let bytes = 0;
for (const tool of tools) {
  const t0 = Date.now();
  const url = await page.evaluate((o) => window.renderObject(o), { tool, w: W, h: H, spp, p: 1, t: 6 });
  const png = Buffer.from(url.split(",")[1], "base64");
  // The shadow catcher reaches the frame's edges under a tall object: fade the
  // last 12% at each edge, so no faint rectangle shows on a coloured card.
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const mx = info.width * 0.12, my = info.height * 0.12;
  const sm = (v) => v * v * (3 - 2 * v);
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const f = sm(Math.min(1, x / mx, (info.width - 1 - x) / mx, y / my, (info.height - 1 - y) / my));
    const i = (y * info.width + x) * 4 + 3;
    data[i] = data[i] * f < 3 ? 0 : Math.round(data[i] * f);
  }
  const webp = await sharp(data, { raw: info }).trim({ threshold: 1, background: { r: 0, g: 0, b: 0, alpha: 0 } }).webp({ quality: 86, alphaQuality: 90, effort: 6 }).toBuffer({ resolveWithObject: true });
  writeFileSync(join(out, `${tool}.webp`), webp.data);
  // a 200 px copy for icons and rows (src/lib/palette.ts stillSrc)
  mkdirSync(join(out, "sm"), { recursive: true });
  writeFileSync(join(out, "sm", `${tool}.webp`), await sharp(webp.data).resize({ width: 200, height: 160, fit: "inside" }).webp({ quality: 82, alphaQuality: 90 }).toBuffer());
  bytes += webp.data.length;
  console.log(`${tool.padEnd(16)} ${webp.info.width}×${webp.info.height} ${(webp.data.length / 1024).toFixed(1)} KB ${Date.now() - t0} ms`);
}
console.log(`${tools.length} objects, ${(bytes / 1024).toFixed(0)} KB`);
await browser.close();
