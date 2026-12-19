import { chromium, webkit } from "playwright-core";

const engine = process.argv[2];
const base = process.env.BASE_URL ?? "http://localhost:3202";
const browser = await { chromium, webkit }[engine].launch({
  ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } } : {}),
  executablePath: process.env[engine === "chromium" ? "CHROME_PATH" : "WEBKIT_PATH"],
});
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, hasTouch: width === 390, isMobile: width === 390, ignoreHTTPSErrors: true });
    try {
      await page.goto(base + "/en/aspect-ratio-calculator", { waitUntil: "domcontentloaded", timeout: 40_000 });
      const visibleResultText = value => page.getByText(value, { exact: true }).and(page.locator(":visible:not(svg *)")).first();
      const field = key => page.locator("#opt-" + key), activate = el => width === 390 ? el.tap() : el.click();
      await field("w").waitFor({ state: "attached", timeout: 45_000 });
      const run = async ({ w, h, nw, nh }) => {
        if (!await field("w").isVisible()) await activate(page.locator(".tk-grab"));
        for (const [key, value] of Object.entries({ w, h, nw, nh })) await field(key).fill(String(value));
        await activate(page.getByRole("button", { name: "Generate", exact: true }).first());
      };
      for (const [w, h, nw, nh, ratio, side] of [
        [1920, 1080, 1280, 0, "16:9", "720"],
        [1080, 1920, 0, 2400, "9:16", "1,350"],
        [2.5, 1.5, 1280, 0, "5:3", "768"],
        [1.001, 1.002, 2, 0, "1001:1002", "2"],
      ]) {
        await run({ w, h, nw, nh });
        const pair = ratio.replace(":", " / ");
        await visibleResultText("aspect-ratio: " + pair + ";").waitFor({ timeout: 12_000 });
        await visibleResultText(ratio).waitFor();
        await visibleResultText(side).waitFor();
      }
      // Extremely large inputs are rejected by the scoped ratio runtime. Native
      // browser minimum validation may prevent a zero submission before runtime.
      await run({ w: "1000000000000000000000", h: 1, nw: 1, nh: 0 });
      await visibleResultText("Enter width and height in pixels, like 1920 × 1080.").waitFor({ timeout: 12_000 });
      if (!await field("w").isVisible()) await activate(page.locator(".tk-grab"));
      await field("w").fill("0");
      await page.waitForFunction(() => {
        const field = document.querySelector("#opt-w");
        return field.value === "0" && field.validity.rangeUnderflow;
      });
      console.log("PASS", engine, width, "aspect-ratio exact CSS, resized side, and invalid dimensions");
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
