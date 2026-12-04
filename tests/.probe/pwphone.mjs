import pw from "playwright-core"; const { chromium } = pw;
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const p = await b.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
await p.goto(`${process.env.BASE}/${process.env.LANG2 || "en"}/protect-pdf`); await p.waitForTimeout(2500);
await p.locator(`input[type=file]:not([webkitdirectory]):not([data-from-file])`).first().setInputFiles(process.argv[3]); await p.waitForTimeout(1500);
await p.locator("button:has(svg.lucide-sparkles)").first().click();
const f = p.locator('input[id$="-password"]').first(); await f.scrollIntoViewIfNeeded(); await p.evaluate(() => scrollBy(0, -80));
const { matching } = await import("./rules.mjs"); await p.waitForTimeout(800); console.log(await p.evaluate(matching)); console.log("overflow:", await p.evaluate(() => [document.documentElement.scrollWidth > innerWidth, ...[...document.querySelectorAll("[data-show-password]")].map(e => getComputedStyle(e).backgroundColor + " " + e.getAttribute("aria-pressed") + " " + e.matches(":focus,:hover"))]));
await p.screenshot({ path: process.argv[2] }); await b.close();
