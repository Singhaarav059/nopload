import { chromium, webkit } from "playwright-core";

const engine = process.argv[2];
const base = process.env.BASE_URL ?? "http://localhost:3202";
const browser = await { chromium, webkit }[engine].launch({
  ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } } : {}),
  executablePath: process.env[engine === "chromium" ? "CHROME_PATH" : "WEBKIT_PATH"],
});

try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({
      viewport: { width, height: 850 }, hasTouch: width === 390, isMobile: width === 390, ignoreHTTPSErrors: true,
    });
    try {
      await page.goto(base + "/en/gradient-generator", { waitUntil: "domcontentloaded", timeout: 40_000 });
      const stops = page.locator("#opt-more");
      await stops.waitFor({ state: "attached", timeout: 45_000 });
      const activate = control => width === 390 ? control.tap() : control.click();
      async function render(mode, position) {
        if (!await stops.isVisible()) await activate(page.locator(".tk-grab"));
        await page.locator("#opt-type").selectOption(mode);
        await stops.fill("#ffd166 " + position);
        await activate(page.getByRole("button", { name: "Generate", exact: true }).first());
      }
      await render("conic", "25px");
      await page.getByText(/isn.t a colour with an optional position/).first().waitFor({ timeout: 15_000 });
      for (const [mode, position] of [
        ["conic", "25%"], ["conic", "60deg"], ["conic", "1rad"], ["conic", "0.5turn"],
        ["radial", "25px"], ["linear", "25px"],
      ]) {
        await render(mode, position);
        await page.getByText("#ffd166 " + position).last().waitFor({ timeout: 10_000 });
        await page.waitForFunction(kind => [...document.querySelectorAll("[style]")].some(el => {
          const value = getComputedStyle(el).backgroundImage;
          return value.startsWith(kind + "-gradient(") && value.includes("rgb(255, 209, 102)");
        }), mode, { timeout: 10_000 });
      }
      console.log(`PASS ${engine} ${width} Gradient stop units and actual preview`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
