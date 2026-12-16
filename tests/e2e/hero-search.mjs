import { dict, open, suite } from "./kit.mjs";

await suite(async ({ browser, test }) => {
  const search = (page) => page.locator(".hs");
  const field = (page) => search(page).getByRole("combobox");
  await test("synonyms, no-hit arrows, Escape, and keyboard navigation", async () => {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    try {
      await open(page, "/en");
      const t = dict("en"), input = field(page);
      await input.fill("zzzunmatchedzzzzzz");
      await search(page).getByText(t["home.noResults"], { exact: true }).waitFor();
      await input.press("ArrowDown");
      if (await input.getAttribute("aria-activedescendant")) throw new Error("no-hit search pointed at a nonexistent option");
      await input.fill("combine pdf");
      const merge = search(page).getByRole("option").first();
      await merge.waitFor();
      if (await merge.getAttribute("href") !== "/en/merge-pdf") throw new Error("Merge PDF was not the first match");
      await input.press("Escape");
      if (await input.getAttribute("aria-expanded") !== "false") throw new Error("Escape did not close options");
      await input.press("ArrowDown");
      await input.press("Enter");
      await page.waitForURL(/\/en\/merge-pdf$/);
    } finally { await page.close(); }
  });

  await test("index failure can be retried, then a tap opens the exact converter", async () => {
    const ctx = await browser.newContext({ hasTouch: true, viewport: { width: 320, height: 760 }, serviceWorkers: "block" });
    const page = await ctx.newPage();
    try {
      let hits = 0;
      await page.route("**/kit-index/en.json", (route) => ++hits === 1 ? route.fulfill({ status: 503 }) : route.continue());
      await open(page, "/en");
      const t = dict("en");
      await field(page).fill("markdown to html");
      await search(page).getByText(t["res.error"], { exact: true }).waitFor();
      await search(page).getByRole("button", { name: t["res.retry"] }).tap();
      const found = search(page).getByRole("option").first();
      await found.waitFor();
      if (await found.getAttribute("href") !== "/en/text-format-converter") throw new Error(`wrong first result: ${await found.getAttribute("href")}`);
      if (!(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))) throw new Error("overflow at 320px");
      await found.tap();
      await page.waitForURL(/\/en\/text-format-converter$/);
    } finally { await ctx.close(); }
  });
  await test("global command search opens a non-PDF kit tool from another page", async () => {
    const page = await browser.newPage();
    try {
      await open(page, "/en/merge-pdf");
      await page.keyboard.press("ControlOrMeta+k");
      const dialog = page.locator(".cmd");
      const input = dialog.getByRole("combobox");
      await input.fill("video contact sheet");
      const match = dialog.locator("#cmd-kit-video-contact-sheet[role=option]");
      await match.waitFor();
      if (await match.getAttribute("aria-selected") !== "true") throw new Error("the contact sheet was not ranked first");
      await input.press("Enter");
      await page.waitForURL(/\/en\/video-contact-sheet$/);
    } finally { await page.close(); }
  });
  await test("global search traps keyboard focus and restores it on Escape", async () => {
    const page = await browser.newPage();
    try {
      await open(page, "/en");
      await field(page).focus();
      await page.keyboard.press("ControlOrMeta+k");
      await page.waitForFunction(() => document.activeElement?.matches(".cmd [role=combobox]"));
      for (const key of ["Shift+Tab", "Tab", "Tab", "Tab", "Tab"]) {
        await page.keyboard.press(key);
        if (!(await page.evaluate(() => !!document.activeElement?.closest(".cmd")))) throw new Error(`focus escaped the command dialog on ${key}`);
      }
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.activeElement?.matches(".hs [role=combobox]"));
    } finally { await page.close(); }
  });

  await test("directory family filters narrow results and can be cleared", async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
      await open(page, "/en");
      const dir = page.locator("#tools");
      await dir.locator('input[type="search"]').fill("converter");
      const images = dir.locator('button[data-fam="images"]');
      const media = dir.locator('button[data-fam="media"]');
      await images.waitFor();
      await media.waitFor();
      await images.click();
      if (await images.getAttribute("aria-pressed") !== "true" || await page.locator("#family-media").isVisible()) throw new Error("image filter did not hide media");
      await dir.getByRole("button", { name: dict("en")["nav.allTools"], exact: true }).click();
      await page.locator("#family-media").waitFor();
    } finally { await page.close(); }
  });
  await test("Arabic mobile search keeps RTL layout and the static Kit route", async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true });
    const page = await ctx.newPage();
    try {
      await open(page, "/ar");
      if (await page.locator("html").getAttribute("dir") !== "rtl") throw new Error("Arabic page is not RTL");
      await field(page).fill("video contact sheet");
      const tool = search(page).getByRole("option").first();
      await tool.waitFor();
      if (await tool.getAttribute("href") !== "/en/video-contact-sheet") throw new Error("wrong static Kit destination");
      const withinViewport = await search(page).locator(".hs-list").evaluate((el) => {
        const { left, right } = el.getBoundingClientRect();
        return left >= 0 && right <= innerWidth + 1;
      });
      if (!withinViewport) throw new Error("RTL mobile results extend outside the viewport");
      await tool.tap();
      await page.waitForURL(/\/en\/video-contact-sheet$/);
    } finally { await ctx.close(); }
  });
});
