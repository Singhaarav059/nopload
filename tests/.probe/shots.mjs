import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: "en-US", isMobile: true, hasTouch: true });
await c.addInitScript(() => localStorage.setItem("nopload:welcomed", "1"));
const p = await c.newPage();
for (const [n, u] of [["home", "/en"], ["merge", "/en/merge-pdf"], ["kit", "/en/image-resizer"], ["fam", "/en/image-tools"]]) {
  await p.goto("http://localhost:3000" + u); await p.waitForTimeout(6000);
  await p.screenshot({ path: "/private/tmp/claude-501/-Users-aarav-Claude-Projects-nopload-combined/a00a1028-3c71-4f48-89e2-702c097a8432/scratchpad/ph-" + n + ".png", fullPage: true });
  console.log(n, await p.evaluate(() => [document.documentElement.scrollHeight, document.documentElement.scrollWidth]));
}
await b.close();
