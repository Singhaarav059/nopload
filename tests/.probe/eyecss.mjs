import pw from "playwright-core"; const { chromium } = pw;
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const p = await b.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await p.goto(`${process.env.BASE}/en/protect-pdf`); await p.waitForTimeout(2500);
await p.locator(`input[type=file]:not([webkitdirectory]):not([data-from-file])`).first().setInputFiles(process.argv[2]); await p.waitForTimeout(1500);
await p.locator("button:has(svg.lucide-sparkles)").first().click();
console.log(await p.evaluate(() => { const e = document.querySelector("[data-show-password]"); const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return [cs.backgroundColor, top?.outerHTML.slice(0, 200), [...document.styleSheets].some(s => { try { return [...s.cssRules].some(r => r.cssText.includes("data-show-password")); } catch { return false; } })]; }));
await b.close();
