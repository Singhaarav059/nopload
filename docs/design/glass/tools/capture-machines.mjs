// Stills and a short film of machines.html (all kinds, light and dark).
//   node docs/design/glass/tools/capture-machines.mjs stills
//   node docs/design/glass/tools/capture-machines.mjs video
//   node docs/design/glass/tools/capture-machines.mjs dev <out.png> [query] [theme] [selector]
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, mkdirSync, rmSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(path.join(here, "../../../package.json"));
const { chromium } = req("playwright-core");
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png" };
const server = createServer((q, s) => {
  const f = path.join(here, decodeURIComponent(new URL(q.url, "http://x").pathname));
  if (!f.startsWith(here) || !existsSync(f) || statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { "content-type": TYPES[path.extname(f)] ?? "application/octet-stream" });
  s.end(readFileSync(f));
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/machines.html`;
const browser = await chromium.launch({ executablePath: CHROME });
const [mode = "stills", ...rest] = process.argv.slice(2);

async function page(theme, w, h, query = "", dpr = 1) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, colorScheme: theme });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("ERROR", e.message));
  await p.goto(`${base}?theme=${theme}${query}`);
  await p.waitForFunction(() => window.__ready);
  await p.evaluate(() => document.fonts.ready);
  return { p, ctx };
}
if (mode === "dev") {
  const [out, query = "&p=0.55", theme = "light", sel, dpr = "1"] = rest;
  const { p, ctx } = await page(theme, 1440, 4200, query, +dpr);
  await p.waitForTimeout(2200);
  if (sel) await p.locator(sel).screenshot({ path: out }); else await p.screenshot({ path: out, fullPage: true });
  await ctx.close();
}
if (mode === "stills") {
  mkdirSync(path.join(here, "shots"), { recursive: true });
  for (const theme of ["light", "dark"]) {
    const { p, ctx } = await page(theme, 1440, 900, "&p=0.62");
    await p.waitForTimeout(2600);
    await p.locator("#g").screenshot({ path: path.join(here, `shots/machines-all-${theme}.png`) });
    await ctx.close();
  }
}
if (mode === "video") {
  // about 20 s: the grid in auto mode, light then dark, frames taken in real time
  const fr = path.join(here, ".frames");
  rmSync(fr, { recursive: true, force: true });
  mkdirSync(fr);
  let n = 0;
  for (const theme of ["light", "dark"]) {
    const { p, ctx } = await page(theme, 1440, 900, "");
    await p.waitForTimeout(400);
    const end = Date.now() + 10000;
    while (Date.now() < end) {
      await p.screenshot({ path: path.join(fr, `${String(n++).padStart(5, "0")}.jpg`), type: "jpeg", quality: 82, clip: { x: 0, y: 96, width: 1440, height: 804 } });
    }
    await ctx.close();
  }
  const fps = Math.max(1, Math.round(n / 20));
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(fps), "-i", path.join(fr, "%05d.jpg"), "-vf", "scale=1440:-2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "28", "-preset", "slow", "-movflags", "+faststart", path.join(here, "machines-all.mp4")]);
  rmSync(fr, { recursive: true, force: true });
  console.log("video", n, "frames at", fps, "fps,", (statSync(path.join(here, "machines-all.mp4")).size / 1e6).toFixed(2), "MB");
}
await browser.close();
server.close();
