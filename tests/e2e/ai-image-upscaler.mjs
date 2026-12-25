import { open, suite } from "./kit.mjs";

await suite(async ({ browser, test }) => {
  await test("AI Image Upscaler runs its real worker and doubles a small photo", async () => {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("requestfailed", (request) => {
      if (request.resourceType() === "script" || /esrgan|ort-wasm/.test(request.url())) errors.push(`${request.url()}: ${request.failure()?.errorText}`);
    });
    try {
      await open(page, "/en/ai-image-upscaler");
      const png = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 32;
        canvas.height = 24;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#263a64";
        ctx.fillRect(0, 0, 32, 24);
        ctx.fillStyle = "#ec9041";
        ctx.fillRect(5, 5, 10, 13);
        return canvas.toDataURL().split(",")[1];
      });
      await page.locator("input[type=file]").first().setInputFiles({ name: "card.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
      await page.locator("[data-kit-run]").click();
      const out = page.locator(".kw-out");
      try {
        const result = await page.waitForFunction(() => {
          const el = document.querySelector(".kw-out");
          if (!el || el.getAttribute("aria-busy") === "true") return null;
          const alert = el.querySelector("[role=alert]");
          if (alert) return { error: alert.textContent.trim() };
          const img = el.querySelector("img[alt=Result]");
          return img?.naturalWidth ? [img.naturalWidth, img.naturalHeight] : null;
        }, null, { timeout: 90000 }).then((h) => h.jsonValue());
        if (JSON.stringify(result) !== "[64,48]") throw new Error(`unexpected result: ${JSON.stringify(result)}`);
      } catch (error) {
        const message = await out.innerText().catch(() => "");
        throw new Error(`${error.message.split("\n")[0]} ${message} ${errors.join("; ")}`);
      }
      return "64×48 from 32×24";
    } finally { await page.close(); }
  });
});
