import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const c = await b.newContext({ viewport: { width: 375, height: 812 } });
const p = await c.newPage();
const fails = [];
p.on("requestfailed", (r) => fails.push(r.url().slice(-40) + " " + r.failure()?.errorText));
for (const path of ["/en", "/en/merge-pdf", "/en", "/en/word-counter"]) {
  await p.goto("http://localhost:3202" + path, { waitUntil: "load" });
  await p.waitForTimeout(2500);
  const r = await p.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, sw: !!navigator.serviceWorker.controller, sheets: [...document.styleSheets].filter((s) => { try { return s.cssRules.length > 0; } catch { return false; } }).length }));
  console.log(path, JSON.stringify(r));
}
console.log("failed:", fails.slice(0, 6));
await b.close();
