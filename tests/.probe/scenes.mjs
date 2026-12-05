import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const p = await (await b.newContext({ viewport: { width: 1260, height: 820 } })).newPage();
p.on("console", (m) => m.type() === "error" && console.log("err", m.text().slice(0, 200)));
await p.goto("http://localhost:3000/en/zz-scenes"); await p.waitForTimeout(8000);
for (const t of [700, 1300, 2000]) {
  await p.evaluate((t) => document.getAnimations().forEach((a) => { a.pause(); a.currentTime = t; }), t);
  await p.waitForTimeout(200);
  await p.locator("main").screenshot({ path: "/private/tmp/claude-501/-Users-aarav-Claude-Projects-nopload-combined/a00a1028-3c71-4f48-89e2-702c097a8432/scratchpad/sc-" + t + ".png", scale: "css" }).catch(async () => p.screenshot({ path: "/private/tmp/claude-501/-Users-aarav-Claude-Projects-nopload-combined/a00a1028-3c71-4f48-89e2-702c097a8432/scratchpad/sc-" + t + ".png" }));
}
console.log(await p.evaluate(() => document.getAnimations().length));
await b.close();
