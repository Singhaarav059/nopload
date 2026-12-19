import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, webkit } from "playwright-core";

const engine = process.argv[2];
const browser = await { chromium, webkit }[engine].launch({
  executablePath: process.env[engine === "chromium" ? "CHROME_PATH" : "WEBKIT_PATH"],
});
const base = process.env.BASE_URL ?? "http://localhost:3202";
const updated = ".card { background-color: rgb(19, 30, 41); border-radius: 13px; }";
const manual = ".card { background-color: rgb(28, 42, 56); border-radius: 9px; }";
const expected = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + manual + '</style></head><body><div class="card">\n  <h2>Card title</h2>\n  <p>Style me.</p>\n</div><script>\n</script></body></html>';

try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, isMobile: width === 390, hasTouch: width === 390, acceptDownloads: true });
    try {
      await page.goto(base + "/en/css-playground");
      const edit = page.getByRole("textbox", { name: "CSS code", exact: true });
      const preview = page.locator('iframe[title="Preview"]');
      const card = page.frameLocator('iframe[title="Preview"]').locator(".card");
      const layout = () => card.evaluate(el => {
        const css = getComputedStyle(el);
        return [css.backgroundColor, css.borderTopLeftRadius];
      });
      const waitCSS = async css => {
        await page.waitForFunction(css => document.querySelector('iframe[title="Preview"]')?.getAttribute("srcdoc")?.includes(css), css);
      };
      await card.waitFor();
      const starter = await edit.inputValue();
      await edit.fill(updated);
      await waitCSS(updated);
      assert.deepEqual(await layout(), ["rgb(19, 30, 41)", "13px"]);
      const auto = page.getByRole("checkbox", { name: "Update as I type" });
      await auto.uncheck();
      const before = await preview.getAttribute("srcdoc");
      // Detect unintended auto updates beyond the full 400 ms debounce.
      await edit.fill(manual);
      await page.waitForTimeout(550);
      assert.equal(await preview.getAttribute("srcdoc"), before);
      await edit.press("Control+Enter");
      await waitCSS(manual);
      assert.deepEqual(await layout(), ["rgb(28, 42, 56)", "9px"]);

      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Save as .html", exact: true }).click(),
      ]);
      assert.equal(download.suggestedFilename(), "playground.html");
      assert.equal(await readFile(await download.path(), "utf8"), expected);
      await page.reload();
      await waitCSS(manual);
      assert.equal(await edit.inputValue(), manual);
      assert.deepEqual(await layout(), ["rgb(28, 42, 56)", "9px"]);
      await page.getByRole("button", { name: "Start over", exact: true }).click();
      await waitCSS(starter);
      await page.reload();
      await waitCSS(starter);
      assert.equal(await edit.inputValue(), starter);
      assert.deepEqual(await layout(), ["rgb(255, 255, 255)", "24px"]);
      console.log(`PASS ${engine} ${width} CSS Playground computed styles, manual preview, exact native HTML and reload/reset`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
