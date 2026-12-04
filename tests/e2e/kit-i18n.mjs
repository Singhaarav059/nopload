// Kit tools in the site's languages: the page, its options, choices and the
// workspace buttons show the language, the tool still works, and nothing
// scrolls sideways at phone width. Expected words come from the strings files
// (src/lib/kit/strings/<locale>.{meta,opts}.json), so a re-worded translation
// doesn't break the test.
//
// Needs the server build (the static build keeps kit pages under /en only):
//   BASE_URL=http://localhost:3011 node tests/e2e/kit-i18n.mjs chromium
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { base, open, pick, root, suite } from "./kit.mjs";

const strings = (loc) => {
  const read = (part) => JSON.parse(readFileSync(join(root, `src/lib/kit/strings/${loc}.${part}.json`), "utf8"));
  const meta = read("meta"), opts = read("opts");
  return (en) => meta[en] ?? opts[en] ?? meta[`@${en}`] ?? en;
};
const de = strings("de"), ja = strings("ja");

const probe = await fetch(`${base}/ja/case-converter`).catch(() => null);
if (!probe?.ok) {
  console.log(`SKIP: ${base}/ja/case-converter is ${probe?.status ?? "unreachable"} (the static build serves kit pages under /en only; run against the server build)`);
  process.exit(0);
}

const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

await suite(async ({ browser, test }) => {
  for (const [label, viewport] of [["desktop", { width: 1280, height: 900 }], ["phone", { width: 375, height: 812 }]]) {
    const ctx = await browser.newContext({ viewport, locale: "en-US" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(30000);

    await test(`${label}: /ja/case-converter in Japanese, and it converts`, async () => {
      await open(page, "/ja/case-converter");
      const h1 = (await page.locator("h1").first().innerText()).trim();
      if (h1 !== ja("Case Converter")) throw new Error(`h1 "${h1}"`);
      await page.getByRole("heading", { name: ja("ws.settings") }).first().waitFor();
      if (!(await page.locator("option", { hasText: ja("ws.noPresets") }).count())) throw new Error("presets menu not in Japanese");
      const kind = page.locator("select").filter({ has: page.locator('option[value="lower"]') }).first();
      const lower = (await kind.locator('option[value="lower"]').innerText()).trim();
      if (lower !== ja("lower case")) throw new Error(`choice "${lower}"`);
      if (!(await page.getByText(ja("Case"), { exact: true }).count())) throw new Error(`no label "${ja("Case")}"`);
      // Empty the box, then the Sample button (in Japanese) fills it again.
      // Its accessible name says what it clears, in Japanese too ("入力をクリア").
      await page.getByRole("button", { name: new RegExp(ja("ws.clear")) }).first().click();
      await page.getByRole("button", { name: ja("ws.sample"), exact: true }).click();
      await kind.selectOption("upper");
      await page.getByText("THE QUICK BROWN FOX").first().waitFor();
      if (!(await page.getByRole("button", { name: new RegExp(ja("ws.reset")) }).count())) throw new Error("no Reset button in Japanese");
      if (!(await noSideScroll(page))) throw new Error("scrolls sideways");
      return `${h1}; ${lower}; upper case out`;
    });

    await test(`${label}: /de/image-resizer in German, and it resizes`, async () => {
      await open(page, "/de/image-resizer");
      const h1 = (await page.locator("h1").first().innerText()).trim();
      if (h1 !== de("Image Resizer")) throw new Error(`h1 "${h1}"`);
      await page.waitForFunction((t) => document.querySelector("main")?.innerText.includes(t), de("ws.chooseFiles"));
      await pick(page, ["images/motion.jpg"]);
      await page.getByRole("heading", { name: de("ws.settings") }).first().waitFor();
      const mode = page.locator("select").filter({ has: page.locator('option[value="exact"]') }).first();
      const exact = (await mode.locator('option[value="exact"]').innerText()).trim();
      if (exact !== de("Exact size")) throw new Error(`choice "${exact}"`);
      if (!(await page.getByText(de("Resize by"), { exact: true }).count())) throw new Error(`no label "${de("Resize by")}"`);
      await mode.selectOption("width");
      await page.getByRole("button", { name: new RegExp(de("ws.reset")) }).first().waitFor();
      const go = page.locator("[data-kit-run]");
      if (await go.isVisible().catch(() => false)) await go.click();
      await page.getByRole("button", { name: new RegExp(de("ws.download")) }).first().waitFor();
      if (!(await noSideScroll(page))) throw new Error("scrolls sideways");
      return `${h1}; ${exact}; result ready`;
    });

    await ctx.close();
  }
});
