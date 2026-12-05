import pw from "playwright-core"; const { chromium } = pw;
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const b = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-US",
  userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" });
const p = await ctx.newPage(); p.setDefaultTimeout(60000);
await p.goto(`${BASE}/en/rotate-pdf`, { waitUntil: "networkidle" });
const s = p.locator("[data-try-sample]"); await s.waitFor();
const r = await s.boundingBox();
console.log("sample", JSON.stringify(r), "sw", await p.evaluate(() => document.documentElement.scrollWidth));
await s.scrollIntoViewIfNeeded(); await p.screenshot({ path: process.argv[2] + "/ph-empty.png", scale: "css" });
await s.click();
await p.getByLabel("Rotate all by", { exact: true }).selectOption("180").catch(async () => { console.log("no visible select on phone"); });
await p.waitForTimeout(500);
const line = p.locator("[data-saved-settings]");
console.log("saved lines", await line.count(), await line.evaluateAll((els) => els.map((e) => getComputedStyle(e).display + " " + Math.round(e.getBoundingClientRect().width))));
await b.close();
