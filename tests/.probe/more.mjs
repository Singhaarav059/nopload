import { chromium } from "playwright-core";
import { open } from "../e2e/kit.mjs";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const page = await b.newPage({ viewport: { width: 390, height: 844 }, locale: "en-US" });
await open(page, "/en");
await page.locator('.app-tab[data-tab="tools"]').click();
await page.keyboard.press("Escape"); await page.waitForTimeout(500);
await page.locator('.app-tab[data-tab="search"]').click();
await page.waitForTimeout(500);
await page.keyboard.press("Escape"); await page.waitForTimeout(500);
try { await page.locator('.app-tab[data-tab="settings"]').click({ timeout: 4000 }); console.log("clicked"); }
catch (e) { console.log(e.message.split("\n").filter((l) => /intercept|waiting|visible|stable|enabled/.test(l)).slice(-6).join("\n")); }
console.log(await page.evaluate(() => { const t = document.querySelector('.app-tab[data-tab="settings"]'); const r = t?.getBoundingClientRect(); const el = r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { r: r && [r.x, r.y, r.width, r.height], top: el?.outerHTML.slice(0, 160), dialogs: [...document.querySelectorAll("[role=dialog]")].map((d) => d.getAttribute("aria-label") + ":" + (d.checkVisibility?.() ?? "")) }; }));
await b.close();
