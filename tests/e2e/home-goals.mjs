// The home page's "What do you want to do?" row: eight plain-words goals,
// each going straight to the tool that does it, in the page's language,
// two to a row on a phone without widening the page.
//
//   node tests/e2e/home-goals.mjs [chromium] [firefox] [webkit]   (see kit.mjs)
import { dict, open, suite } from "./kit.mjs";

const GOALS = { smaller: "compress", join: "merge", photos: "jpgToPdf", sign: "sign", editText: "edit", toWord: "pdfToWord", fill: "forms", exam: "examKit" };

await suite(async ({ browser, test }) => {
  const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();

  for (const lang of ["en", "ar", "hi"]) {
    const t = dict(lang);
    await test(`${lang}: eight goals, in the page's language, each to its tool`, async () => {
      await open(page, `/${lang}`);
      const row = page.locator("nav.home-goals");
      if ((await row.locator("h2").innerText()).trim() !== t["home.goalsTitle"]) throw new Error(await row.locator("h2").innerText());
      const goals = await row.locator("[data-goal]").evaluateAll((as) => as.map((a) => ({ goal: a.dataset.goal, text: a.textContent.trim(), href: a.getAttribute("href") })));
      if (goals.length !== 8) throw new Error(`${goals.length} goals`);
      for (const g of goals) if (g.text !== t[`goal.${g.goal}`] || !g.href.startsWith(`/${lang}/`)) throw new Error(JSON.stringify(g));
      // Each goes where its tool's own link in the directory goes.
      for (const g of goals) {
        const name = t[`tool.${GOALS[g.goal]}.name`];
        const listed = await page.locator("[data-home-tools] a").filter({ hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }).first().getAttribute("href").catch(() => null);
        if (listed && listed !== g.href) throw new Error(`${g.goal}: ${g.href}, the directory says ${listed}`);
      }
      return goals.map((g) => g.href.split("/").pop()).join(", ");
    });
  }

  await test("a goal opens its tool", async () => {
    await open(page, "/en");
    await page.locator('[data-goal="smaller"]').click();
    await page.waitForURL(/\/en\/compress-pdf$/, { timeout: 30000 });
    const h1 = (await page.locator("h1").first().innerText()).trim();
    if (!h1.includes(dict("en")["tool.compress.name"])) throw new Error(h1);
    return h1;
  });

  await test("two to a row on a phone, and the page doesn't widen", async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await open(page, "/en");
    const r = await page.evaluate(() => {
      const items = [...document.querySelectorAll(".home-goals [data-goal]")].map((a) => a.getBoundingClientRect());
      return { tops: new Set(items.map((b) => Math.round(b.top))).size, wide: document.documentElement.scrollWidth, vw: innerWidth, right: Math.max(...items.map((b) => b.right)) };
    });
    if (r.tops !== 4 || r.wide > r.vw || r.right > r.vw) throw new Error(JSON.stringify(r));
    return `4 rows of 2, ${r.wide}px wide`;
  });
  await ctx.close();
});
