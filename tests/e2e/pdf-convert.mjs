// One converter for the PDF family: every PDF converter page has From and To;
// another pair opens that converter, with the files when it takes them.
//
//   npm run build:static
//   node scripts/serve-static.mjs out 3202 &
//   node tests/e2e/pdf-convert.mjs [chromium]
//
// BASE_URL and CHROME_PATH work as in tests/e2e.mjs.
import pw from "playwright-core";

const base = process.env.BASE_URL ?? "http://localhost:3202";
const engines = process.argv.slice(2).length ? process.argv.slice(2) : ["chromium"];
const results = [];

for (const name of engines) {
  const browser = await pw[name].launch(name === "chromium" && process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  for (const phone of [false, true]) {
    const ctx = await browser.newContext(phone
      ? { locale: "en-US", viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" }
      : { locale: "en-US", viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(30000);
    const where = phone ? "phone" : "desktop";
    const test = async (label, fn) => {
      try { results.push({ browser: `${name} ${where}`, label, ok: true, detail: (await fn()) ?? "" }); }
      catch (e) { results.push({ browser: `${name} ${where}`, label, ok: false, detail: e.message.split("\n")[0].slice(0, 200) }); }
    };
    const must = (cond, msg) => { if (!cond) throw new Error(msg); };
    const open = async (path) => {
      await page.goto(base + path, { waitUntil: "load" });
      await page.waitForFunction(() => [...document.querySelectorAll("[data-pdf-convert] select")].some((el) => Object.keys(el).some((k) => k.startsWith("__reactProps"))), null, { timeout: 20000 });
    };
    const bar = () => page.locator("[data-pdf-convert]").first();
    const sel = (i) => bar().locator("select").nth(i);

    await test("To switches the converter and keeps the file", async () => {
      await open("/en/pdf-to-word");
      await page.locator("[data-try-sample]").click();
      await page.getByText("sample.pdf").first().waitFor();
      await sel(1).selectOption("excel");
      await page.waitForURL(/\/en\/pdf-to-excel/);
      await page.getByText("sample.pdf").first().waitFor();
      must((await sel(0).inputValue()) === "pdf" && (await sel(1).inputValue()) === "excel", "bar shows the wrong pair");
      return page.url().replace(base, "");
    });

    await test("Swap opens the way back", async () => {
      await open("/en/pdf-to-powerpoint");
      await bar().getByRole("button", { name: "Swap" }).click();
      await page.waitForURL(/\/en\/powerpoint-to-pdf/);
      must((await sel(0).inputValue()) === "powerpoint" && (await sel(1).inputValue()) === "pdf", "bar after swap");
      return page.url().replace(base, "");
    });

    await test("From picks the first pair it has", async () => {
      await open("/en/pdf-to-jpg");
      await sel(0).selectOption("html");
      await page.waitForURL(/\/en\/html-to-pdf/);
      must(await bar().getByRole("button", { name: "Swap" }).isDisabled(), "PDF to HTML doesn't exist: swap should be off");
      return page.url().replace(base, "");
    });

    await test("the bar fits the screen", async () => {
      await open("/en/pdf-to-word");
      const r = await bar().boundingBox();
      const sw = await page.evaluate(() => document.documentElement.scrollWidth);
      const vw = page.viewportSize().width;
      must(sw <= vw && r.x >= 0 && r.x + r.width <= vw, `bar ${Math.round(r.x)}+${Math.round(r.width)} in ${vw}, scroll ${sw}`);
      must(r.height < 110, `bar ${Math.round(r.height)}px tall`);
      return `${Math.round(r.width)}×${Math.round(r.height)}`;
    });
    await ctx.close();
  }
  await browser.close();
}

for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.browser.padEnd(17)} ${r.label.padEnd(44)} ${r.detail}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
