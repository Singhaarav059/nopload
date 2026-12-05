import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await c.addInitScript(() => localStorage.setItem("nopload:welcomed", "1"));
const p = await c.newPage(); p.setDefaultTimeout(60000);
const B = process.env.B || "http://localhost:3000";
// kit image tool with a result
await p.goto(B + "/en/image-resizer"); await p.waitForTimeout(5000);
await p.locator('[data-kit-tool] input[type=file]:not([webkitdirectory]):not([data-from-file])').first().setInputFiles(["tests/fixtures/images/orient-1.jpg", "tests/fixtures/images/orient-6.jpg"]);
await p.waitForTimeout(1500);
await p.screenshot({ path: "/private/tmp/claude-501/-Users-aarav-Claude-Projects-nopload-combined/a00a1028-3c71-4f48-89e2-702c097a8432/scratchpad/w-kit-files.png" });
const go = p.locator('[data-kit-tool] button.kw-go'); if (await go.count()) await go.click();
await p.waitForTimeout(4000);
await p.screenshot({ path: "/private/tmp/claude-501/-Users-aarav-Claude-Projects-nopload-combined/a00a1028-3c71-4f48-89e2-702c097a8432/scratchpad/w-kit-result.png", fullPage: true });
// PDF tool with files then result
await p.goto(B + "/en/merge-pdf"); await p.waitForTimeout(5000);
await p.locator("input[type=file]:not([webkitdirectory])").first().setInputFiles(["tests/fixtures/report.pdf", "tests/fixtures/statement.pdf"].filter(Boolean));
await p.waitForTimeout(2500);
await p.screenshot({ path: "/private/tmp/claude-501/-Users-aarav-Claude-Projects-nopload-combined/a00a1028-3c71-4f48-89e2-702c097a8432/scratchpad/w-pdf-files.png", fullPage: true });
console.log(await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]));
await b.close();
