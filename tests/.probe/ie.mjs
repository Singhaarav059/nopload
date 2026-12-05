import { chromium } from "playwright-core";
const S = process.env.S;
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const page = await b.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
page.on("console", (m) => (m.type() === "error" || m.text().startsWith("ie-bold")) && console.log("console:", m.text().slice(0, 200)));
page.on("pageerror", (e) => console.log("pageerror:", e.message));
// A made-up screenshot: a light card and a dark bar with text.
await page.setContent(`<div id=s style="width:760px;padding:28px;background:linear-gradient(90deg,#f8fafc,#e2e8f0);font:22px Arial">
<div style="font-weight:700;font-size:30px;color:#0f172a">Invoice total: $1,250.00</div>
<div style="color:#475569;margin-top:10px">Due on 12 December 2026</div>
<div style="background:#1e293b;color:#f1f5f9;padding:14px;margin-top:18px;border-radius:8px">Pay now with card ending 4242</div></div>`);
const shot = await page.locator("#s").screenshot();
await page.goto((process.env.BASE_URL || "http://localhost:3000") + "/en/image-editor");
await page.locator("input[type=file]").first().setInputFiles({ name: "shot.png", mimeType: "image/png", buffer: shot });
await page.locator("canvas[aria-label='Picture being edited']").waitFor();
await page.getByRole("button", { name: "Edit text in picture" }).click();
await page.locator(".ie-found").first().waitFor({ timeout: 90000 });
const n = await page.locator(".ie-found").count();
console.log("found", n, await page.locator("p[aria-live]").first().textContent());
// Click the first line and retype it.
await page.locator(".ie-found").first().evaluate((el) => { const r = el.getBoundingClientRect(); window.__pt = [r.x + r.width / 2, r.y + r.height / 2]; });
const pt = await page.evaluate(() => window.__pt);
await page.mouse.click(pt[0], pt[1]);
const ta = page.locator("textarea.ie-type");
await ta.waitFor();
await page.waitForTimeout(200);
console.log("editing:", await ta.inputValue(), "focus:", await page.evaluate(() => document.activeElement?.tagName + "." + document.activeElement?.className));
await page.keyboard.type("Invoice total: $980.00");
console.log("typed:", await ta.inputValue().catch(() => "gone"));
await page.keyboard.press("Escape");
await page.waitForTimeout(300);
await page.locator(".ie-found").last().evaluate((el) => { const r = el.getBoundingClientRect(); window.__pt = [r.x + r.width / 2, r.y + r.height / 2]; });
const pt2 = await page.evaluate(() => window.__pt);
await page.mouse.click(pt2[0], pt2[1]);
await ta.waitFor(); await page.waitForTimeout(150);
await page.keyboard.type("Paid with card ending 1881");
await page.keyboard.press("Escape"); await page.waitForTimeout(300);
console.log("layers:", await page.locator("ol[aria-label^=Layers] li").allTextContents());
// Arrow + blur.
await page.keyboard.press("a");
const c = await page.locator("canvas[aria-label='Picture being edited']").boundingBox();
await page.mouse.move(c.x + 600, c.y + 40); await page.mouse.down(); await page.mouse.move(c.x + 450, c.y + 60, { steps: 5 }); await page.mouse.up();
await page.keyboard.press("b");
await page.mouse.move(c.x + 300, c.y + 140); await page.mouse.down(); await page.mouse.move(c.x + 420, c.y + 175, { steps: 5 }); await page.mouse.up();
await page.keyboard.press("n"); await page.mouse.click(c.x + 40, c.y + 30);
await page.waitForTimeout(400);
await page.locator(".ie-canvas").screenshot({ path: `${S}/ie-1.png` });
await page.getByRole("button", { name: "Save picture" }).click();
await page.locator("section[aria-live] img, section[aria-live] a[download]").first().waitFor({ timeout: 20000 });
const href = await page.locator("section[aria-live] img").first().getAttribute("src");
const bytes = await page.evaluate(async (u) => Array.from(new Uint8Array(await (await fetch(u)).arrayBuffer())), href);
(await import("node:fs")).writeFileSync(`${S}/ie-out.png`, Buffer.from(bytes));
console.log("saved:", (await page.locator("section[aria-live]").textContent()).slice(0, 160));
await b.close();
