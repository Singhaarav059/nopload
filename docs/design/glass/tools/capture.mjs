// Stills, machines.mp4 and all.jpg for docs/design/glass.
// Run: node docs/design/glass/tools/capture.mjs   (Playwright from the main checkout's node_modules, system Chrome, ffmpeg on PATH)
import { createRequire } from "module";
import { execFileSync } from "child_process";
import { mkdirSync, rmSync, statSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const req = createRequire(process.env.PW_FROM || "/Users/aarav/Claude/Projects/nopload-combined/package.json");
const { chromium } = req("playwright-core");
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const out = path.join(here, "shots");
mkdirSync(out, { recursive: true });
const only = process.argv[2];

const browser = await chromium.launch({ executablePath: CHROME });
async function shot(page, theme, w, h, name, full = false) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: theme, isMobile: w < 500, hasTouch: w < 500 });
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(`file://${here}/${page}?theme=${theme}`);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(2600); // let the machines reach a telling moment
  await p.screenshot({ path: path.join(out, name), fullPage: full });
  if (errs.length) console.log(name, "ERRORS", errs);
  await ctx.close();
}
if (!only || only === "stills") {
  for (const pg of ["home-1", "home-2", "tool-1", "tool-2", "machines", "logo"])
    for (const t of ["light", "dark"]) await shot(`${pg}.html`, t, 1440, 900, `${pg}-${t}.png`);
  for (const pg of ["home-1", "home-2"]) for (const t of ["light", "dark"]) await shot(`${pg}.html`, t, 390, 844, `${pg}-phone-${t}.png`);
  for (const pg of ["home-1", "home-2", "tool-1", "tool-2"]) await shot(`${pg}.html`, "light", 1440, 900, `${pg}-full.png`, true);
  console.log("stills done");
}

if (!only || only === "video") {
  const fr = path.join(here, ".frames");
  rmSync(fr, { recursive: true, force: true });
  mkdirSync(fr);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 810 }, colorScheme: "light" });
  const p = await ctx.newPage();
  await p.goto(`file://${here}/machines.html?theme=light&rec`);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(600);
  const fps = 30, secs = 12;
  for (let i = 0; i < fps * secs; i++) {
    await p.evaluate((t) => { M.manual = t; M.tick(); }, (i * 1000) / fps);
    await p.screenshot({ path: path.join(fr, `f${String(i).padStart(4, "0")}.jpg`), type: "jpeg", quality: 92 });
  }
  await ctx.close();
  const mp4 = path.join(here, "machines.mp4");
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-framerate", String(fps), "-i", path.join(fr, "f%04d.jpg"), "-c:v", "libx264", "-preset", "slow", "-crf", "24", "-pix_fmt", "yuv420p", "-movflags", "+faststart", mp4]);
  rmSync(fr, { recursive: true, force: true });
  console.log("machines.mp4", (statSync(mp4).size / 1048576).toFixed(2), "MB");
}
await browser.close();
