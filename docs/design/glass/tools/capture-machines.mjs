// Stills and a short film of machines.html (all kinds, light and dark).
//   node docs/design/glass/tools/capture-machines.mjs stills
//   node docs/design/glass/tools/capture-machines.mjs video
//   node docs/design/glass/tools/capture-machines.mjs dev <out.png> [query] [theme] [selector]
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdirSync, rmSync, statSync, existsSync } from "node:fs";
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
    const { p, ctx } = await page(theme, 1440, 4200, "&p=0.62");
    await p.waitForTimeout(2600);
    await p.locator("#g").screenshot({ path: path.join(here, `shots/machines-all-${theme}.png`) });
    await ctx.close();
  }
}
if (mode === "video") {
  // about 20 s at 25 fps: the grid in auto mode, scrolled slowly top to bottom, light then dark
  const dir = path.join(here, ".video");
  rmSync(dir, { recursive: true, force: true });
  const parts = [];
  for (const theme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: theme, recordVideo: { dir, size: { width: 1280, height: 720 } } });
    const p = await ctx.newPage();
    await p.goto(`${base}?theme=${theme}`);
    await p.waitForFunction(() => window.__ready);
    await p.evaluate(() => document.fonts.ready);
    const t0 = Date.now();
    await p.evaluate(() => new Promise((done) => {
      const max = document.documentElement.scrollHeight - innerHeight, s = performance.now();
      const f = (now) => { const k = Math.min(1, (now - s) / 10000); scrollTo(0, max * (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2)); if (k < 1) requestAnimationFrame(f); else done(); };
      requestAnimationFrame(f);
    }));
    const skip = (Date.now() - t0) / 1000 - 10;
    await ctx.close();
    parts.push([await p.video().path(), Math.max(0, skip)]);
  }
  // trim the page load from the start of each part, then join them
  const list = path.join(dir, "list.txt");
  const cut = parts.map(([f], i) => {
    const o = path.join(dir, `p${i}.mp4`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-sseof", "-10", "-i", f, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "30", "-preset", "slow", "-r", "25", o]);
    return o;
  });
  writeFileSync(list, cut.map((f) => `file '${f}'`).join("\n"));
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", path.join(here, "machines-all.mp4")]);
  rmSync(dir, { recursive: true, force: true });
  console.log("video", (statSync(path.join(here, "machines-all.mp4")).size / 1e6).toFixed(2), "MB");
}
await browser.close();
server.close();
