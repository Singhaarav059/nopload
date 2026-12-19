import assert from "node:assert/strict";
import { chromium, webkit } from "playwright-core";
const engine = process.argv[2];
const browser = await ({ chromium, webkit })[engine].launch({ executablePath: process.env[engine === "chromium" ? "CHROME_PATH" : "WEBKIT_PATH"] });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 850 }, isMobile: true, hasTouch: true });
  await page.goto((process.env.BASE_URL ?? "http://localhost:3202") + "/en/image-editor");
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas"); c.width = 120; c.height = 80;
    const g = c.getContext("2d"); g.fillStyle = "red"; g.fillRect(0, 0, 60, 40);
    return c.toDataURL().split(",")[1];
  });
  await page.locator("input[type=file]").first().setInputFiles({ name: "fixture.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await page.locator("canvas.shot-canvas").waitFor();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  const button = dialog.getByRole("button", { name: "Save PNG" });
  await dialog.getByRole("button", { name: "Custom size" }).click();
  for (const [label, value, width, height] of [["Width (px)", "61", 61, 41], ["Height (px)", "31", 47, 31]]) {
    await dialog.getByLabel(label, { exact: true }).fill(value);
    const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
    assert.equal(download.suggestedFilename(), "fixture-edited.png");
    const stream = await download.createReadStream();
    const chunks = []; for await (const chunk of stream) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    assert.equal(bytes.subarray(12,16).toString(), "IHDR");
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [width, height]);
  }
  await dialog.getByLabel("Height (px)", { exact: true }).fill("0");
  assert.equal(await button.isDisabled(), true);
  console.log(engine + " Shot custom width and height native PNG 61x41, 47x31; invalid height blocked");
} finally { await browser.close(); }
