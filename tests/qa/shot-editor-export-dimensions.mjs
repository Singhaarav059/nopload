import assert from "node:assert/strict";
import { chromium, webkit } from "playwright-core";
const engine = process.argv[2];
const browser = await ({ chromium, webkit })[engine].launch({ executablePath: process.env[engine === "chromium" ? "CHROME_PATH" : "WEBKIT_PATH"] });
try {
  for (const portrait of [false, true]) {
    const page = await browser.newPage({ viewport: { width: portrait ? 320 : 390, height: 850 }, isMobile: true, hasTouch: true });
    await page.goto((process.env.BASE_URL ?? "http://localhost:3202") + "/en/image-editor");
    const png = await page.evaluate((portrait) => {
      const c = document.createElement("canvas"); c.width = portrait ? 80 : 120; c.height = portrait ? 120 : 80;
      const g = c.getContext("2d"); g.fillStyle = "red"; g.fillRect(0, 0, c.width / 2, c.height / 2);
      return c.toDataURL().split(",")[1];
    }, portrait);
    await page.locator("input[type=file]").first().setInputFiles({ name: "fixture.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await page.locator("canvas.shot-canvas").waitFor();
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Export" });
    const button = dialog.getByRole("button", { name: "Save PNG" });
    await dialog.getByRole("button", { name: "Custom size" }).click();
    const geometry = await dialog.evaluate(e => {
      const r = e.getBoundingClientRect();
      return { left: r.left, right: r.right, width: innerWidth, excess: e.scrollWidth - e.clientWidth };
    });
    assert.ok(geometry.left >= -1 && geometry.right <= geometry.width + 1 && geometry.excess <= 1, JSON.stringify(geometry));
    for (const [label, value, width, height] of (portrait ? [["Width (px)", "31", 31, 47], ["Height (px)", "61", 41, 61]] : [["Width (px)", "61", 61, 41], ["Height (px)", "31", 47, 31]])) {
      await dialog.getByLabel(label, { exact: true }).fill(value);
      const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
      assert.equal(download.suggestedFilename(), "fixture-edited.png");
      const stream = await download.createReadStream();
      const chunks = []; for await (const chunk of stream) chunks.push(chunk);
      const bytes = Buffer.concat(chunks);
      assert.equal(bytes.subarray(12,16).toString(), "IHDR");
      assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [width, height]);
      const rgba = await page.evaluate(async (base64) => {
        const image = await createImageBitmap(await (await fetch("data:image/png;base64," + base64)).blob());
        const c = document.createElement("canvas"); c.width = image.width; c.height = image.height;
        const g = c.getContext("2d"); g.drawImage(image, 0, 0);
        return [[...g.getImageData(3, 3, 1, 1).data], g.getImageData(c.width - 2, c.height - 2, 1, 1).data[3]];
      }, bytes.toString("base64"));
      assert.deepEqual(rgba, [[255, 0, 0, 255], 0], "opaque paint and transparent corner must survive resizing");
    }
    await dialog.getByLabel("Height (px)", { exact: true }).fill("0");
    assert.equal(await button.isDisabled(), true);
    await page.close();
  }
  console.log(engine + " Shot native proportional PNG dimensions and alpha verified in both orientations; invalid height blocked");
} finally { await browser.close(); }
