import assert from "node:assert/strict";
import { chromium, webkit } from "playwright-core";
const base = process.env.BASE_URL ?? "http://localhost:3202";
for (const engine of process.argv.slice(2)) {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined;
  const browser = await ({ chromium, webkit })[engine].launch({ proxy, executablePath: process.env[engine === "chromium" ? "CHROME_PATH" : "WEBKIT_PATH"] });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 850 }, isMobile: width === 390, hasTouch: width === 390, ignoreHTTPSErrors: true });
      await page.goto(base + "/en/image-editor", { waitUntil: "domcontentloaded" });
      const png = await page.evaluate(() => {
        const c = document.createElement("canvas"); c.width = 120; c.height = 80;
        const g = c.getContext("2d"); g.fillStyle = "red"; g.fillRect(10, 10, 30, 25);
        return c.toDataURL().split(",")[1];
      });
      await page.locator("input[type=file]").first().setInputFiles({ name: "alpha.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
      await page.locator("canvas.shot-canvas").waitFor();
      const opt = page.getByRole("button", { name: "Options", exact: true });
      const turn = page.getByRole("button", { name: "Turn right", exact: true });
      if (width === 390) {
        await opt.focus();
        for (let i = 0; i < 14; i++) {
          await page.keyboard.press("Tab");
          assert.equal(await page.evaluate(() => !!document.activeElement?.closest(".shot-side")), false, "closed drawer received Tab");
        }
        await opt.focus();
        await page.keyboard.press("Enter");
        await turn.waitFor();
      } else await turn.waitFor();
      await turn.focus();
      await page.keyboard.press("Enter");
      await page.getByRole("button", { name: "Undo", exact: true }).isEnabled().then(v => assert.equal(v, true, "keyboard rotation must be undoable"));
      if (width === 390) {
        await page.getByRole("button", { name: "Close options" }).focus();
        await page.keyboard.press("Enter");
        await turn.waitFor({ state: "hidden" });
        assert.equal(await opt.getAttribute("aria-expanded"), "false");
        assert.equal(await opt.evaluate(e => e === document.activeElement), true, "closing must return focus");
      }
      console.log(engine, width, "editor options keyboard and visibility passed");
      await page.close();
    }
  } finally { await browser.close(); }
}
