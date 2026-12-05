import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
for (const vp of [{ width: 390, height: 844 }]) {
const p = await (await b.newContext({ viewport: vp })).newPage();
p.on("console", (m) => m.type() === "error" && console.log("console:", m.text().slice(0, 150)));
await p.goto("http://localhost:3202/en/image-resizer"); await p.waitForTimeout(2500);
await p.locator('[data-kit-tool] input[type=file]:not([webkitdirectory]):not([data-from-file])').first().setInputFiles(["tests/fixtures/images/orient-1.jpg", "tests/fixtures/images/orient-6.jpg"]);
await p.waitForTimeout(5000);
await p.locator('[data-gallery-item]').first().scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
console.log(vp.width, await p.evaluate(() => { const cb = document.querySelector('[data-kit-tool] input[type=checkbox]'); let card = cb; for (let k = 0; k < 3 && card; k++) card = card.parentElement; return card?.outerHTML.replace(/class="[^"]{50,}"/g, (m) => m.slice(0, 60) + '…"').replace(/<path[^>]*>/g, "").slice(0, 1400); }));
}
await b.close();
