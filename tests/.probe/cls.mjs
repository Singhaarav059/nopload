import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
for (const [u, txt] of [["/en", "Merge PDF"], ["/en/image-tools", "JPG to PNG"], ["/en/merge-pdf", "Split PDF"]]) {
  await p.goto("http://localhost:3202" + u); await p.waitForTimeout(1200);
  console.log(u, await p.evaluate((txt) => { const a = [...document.querySelectorAll("main a")].filter((a) => a.textContent.includes(txt)); return a.map((el) => { const chain = []; let e = el; for (let i = 0; i < 5 && e; i++, e = e.parentElement) chain.push(e.tagName + "." + [...e.classList].slice(0, 3).join(".")); return chain.join(" < "); }); }, txt));
}
await b.close();
