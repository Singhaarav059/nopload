import pw from "playwright-core"; const { chromium } = pw;
const [out, file] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const p = await b.newPage({ viewport: { width: +(process.env.W || 1280), height: 900 } });
const errs = []; p.on("pageerror", (e) => errs.push("pageerror " + e.message));
await p.goto(`${process.env.BASE}/en/compress-pdf`); await p.waitForTimeout(2500);
await p.locator(`input[type=file]:not([webkitdirectory])`).first().setInputFiles(file); await p.waitForTimeout(2000);
// Extreme, so the difference shows.
await p.getByRole("radio", { name: /Extreme/ }).click();
await p.locator("aside button.btn-primary:visible, main button.btn-primary:visible").first().click();
await p.locator("[data-compare-quality]").click({ timeout: 120000 });
await p.waitForTimeout(3000);
const sec = p.locator("[data-compare-open]"); await sec.scrollIntoViewIfNeeded();
// Scroll the left box; the right should follow.
await p.locator("[data-compare-open] figure").first().locator("div").evaluate((d) => { d.scrollTop = 300; d.scrollLeft = 200; });
await p.waitForTimeout(400);
console.log("right follows:", await p.locator("[data-compare-open] figure").nth(1).locator("div").evaluate((d) => `${d.scrollTop},${d.scrollLeft}`));
console.log("overflow:", await p.evaluate(() => document.documentElement.scrollWidth > innerWidth));
await p.screenshot({ path: out });
console.log(errs.join("\n"));
await b.close();
