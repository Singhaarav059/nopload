// Run against a local dev server or static build with BASE_URL.
import { base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";

const server = process.env.BASE_URL ? null : await ensureServer();
const results = recorder("catalog-desk");
try {
  for (const browser of engines()) {
    const instance = await launch(browser);
    try {
      for (const width of [390, 1280]) {
        await results.test(browser, `directory groups, synonyms and compact layout at ${width}px`, async () => {
          const page = await instance.newPage({ viewport: { width, height: 880 } });
          try {
            const response = await page.goto(`${base}/en/pdf-extras`, { waitUntil: "networkidle", timeout: 180_000 });
            must(response?.ok(), `HTTP ${response?.status()}`);
            const desk = page.locator(".tk-desk");
            const filter = desk.getByRole("searchbox", { name: "Filter these tools" });
            const merge = desk.locator('a[data-kit="merge-pdf"]');
            await filter.fill("combine pdfs");
            await merge.waitFor({ state: "visible" });
            must((await desk.locator(".tk-desk-n").innerText()).includes(" of "), "visible result count");
            await desk.getByRole("button", { name: "Convert", exact: false }).first().click();
            await merge.waitFor({ state: "hidden" });
            await desk.getByRole("button", { name: "Everything", exact: false }).first().click();
            await merge.waitFor({ state: "visible" });
            await desk.getByRole("button", { name: "List", exact: true }).click();
            must(await desk.getAttribute("data-compact") === "", "compact mode enabled");
            must(await merge.evaluate((el) => getComputedStyle(el.closest("ul")).display) === "block", "compact mode shows rows");
            await filter.press("Escape");
            must(await filter.inputValue() === "", "Escape clears filter");
            must(await filter.evaluate((el) => el === document.activeElement), "focus stays in filter");
            must(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "page has no horizontal overflow");
            const href = await merge.getAttribute("href");
            must(href?.endsWith("/merge-pdf"), `wrong tool link: ${href}`);
            return "synonyms, filtered counts, keyboard reset, layout and tool link";
          } finally { await page.close(); }
        });
      }
    } finally { await instance.close(); }
  }
} finally { server?.kill(); }
process.exitCode = results.finish() ? 1 : 0;
