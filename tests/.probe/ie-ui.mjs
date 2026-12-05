import { chromium } from "playwright-core";
const S = process.env.S;
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
for (const [w, h, tag] of [[1280, 900, "desk"], [390, 844, "phone"]]) {
  const page = await b.newPage({ viewport: { width: w, height: h } });
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  await page.setContent(`<div id=s style="width:700px;padding:24px;background:#fff;font:20px Arial;color:#111"><b style="font-size:28px">Settings</b><p>Notifications are on for 3 devices</p><p style="color:#2563eb">Manage devices</p></div>`);
  const shot = await page.locator("#s").screenshot();
  await page.goto("http://localhost:3000/en/image-editor");
  await page.locator("input[type=file]").first().setInputFiles({ name: "shot.png", mimeType: "image/png", buffer: shot });
  const cv = page.locator("canvas[aria-label='Picture being edited']");
  await cv.waitFor(); await page.waitForTimeout(300);
  const c = await cv.boundingBox();
  await page.keyboard.press("r");
  await page.mouse.move(c.x + c.width * 0.05, c.y + c.height * 0.45); await page.mouse.down(); await page.mouse.move(c.x + c.width * 0.75, c.y + c.height * 0.72, { steps: 4 }); await page.mouse.up();
  await page.waitForTimeout(300);
  const fits = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth }));
  console.log(tag, "canvas", Math.round(c.width), "x", Math.round(c.height), "page", fits, "handles", await page.locator(".ie-h").count());
  await page.screenshot({ path: `${S}/ie-${tag}.png`, fullPage: tag === "phone" });
  await page.close();
}
await b.close();
