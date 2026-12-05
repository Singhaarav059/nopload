import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await c.addInitScript(() => localStorage.setItem("nopload:welcomed", "1"));
for (const u of process.argv.slice(2)) {
  const p = await c.newPage(); const seen = [];
  p.on("requestfinished", async (r) => { if (r.resourceType() !== "script") return; const s = await r.sizes().catch(() => ({ responseBodySize: 0 })); seen.push([r.url().replace("http://localhost:3202", ""), s.responseBodySize]); });
  await p.goto("http://localhost:3202" + u, { waitUntil: "load" }); await p.waitForTimeout(3500);
  seen.sort((a, b) => b[1] - a[1]);
  console.log(u, Math.round(seen.reduce((a, x) => a + x[1], 0) / 1024) + " KB in " + seen.length);
  for (const [f, s] of seen.slice(0, 6)) { let hint = ""; try { const src = readFileSync("out" + f.split("?")[0], "utf8"); hint = [...new Set(src.match(/src\/(components|lib)\/[\w/.-]+/g) ?? [])].slice(0, 3).join(" ") || src.slice(0, 80).replace(/\s+/g, " "); } catch {} console.log("  ", Math.round(s / 1024) + "KB", f.slice(0, 50), hint.slice(0, 140)); }
  await p.close();
}
await b.close();
