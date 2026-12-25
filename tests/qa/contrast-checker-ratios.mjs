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
      await page.goto(base + "/en/contrast-checker", { waitUntil: "domcontentloaded", timeout: 40_000 });
      const text = page.locator("#opt-fg");
      await text.waitFor({ state: "attached", timeout: 45_000 });
      async function render(fg, bg, ratio, aa, aaa, extras = {}) {
        if (!await text.isVisible()) await page.locator(".tk-grab").tap();
        await text.fill(fg);
        await page.locator("#opt-bg").fill(bg);
        const generate = page.getByRole("button", { name: "Generate", exact: true }).first();
        if (width === 390) await generate.tap(); else await generate.press("Enter");
        await page.waitForFunction(({ ratio, aa, aaa, extras }) => {
          const lines = document.body.innerText.split("\n");
          const after = label => lines[lines.indexOf(label) + 1];
          if (after("Ratio") !== ratio || !after("AA normal").startsWith(aa) || !after("AAA normal").startsWith(aaa)) return false;
          if (extras.backdrop && after("On white") !== extras.backdrop) return false;
          if (extras.background) {
            const heading = [...document.querySelectorAll("[style]")].find(el => el.textContent === "Large heading text");
            if (!heading || getComputedStyle(heading.parentElement).backgroundColor !== extras.background) return false;
            if (!document.body.textContent.includes("background: " + extras.backdrop + ";")) return false;
          }
          return true;
        }, { ratio, aa, aaa, extras }, { timeout: 15_000 });
      }
      await render("#000", "#fff", "21:1", "Pass", "Pass");
      await render("#fff", "#000", "21:1", "Pass", "Pass");
      await render("#777", "#fff", "4.48:1", "Fail", "Fail");
      await render("#00000080", "#fff", "4:1", "Fail", "Fail");
      await render("#fff", "#00000080", "4:1", "Fail", "Fail", { backdrop: "#7f7f7f", background: "rgb(127, 127, 127)" });
      console.log(`PASS ${engine} ${width} Contrast Checker ratios, threshold, alpha and actual preview`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
