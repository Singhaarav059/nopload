import { open, pick, suite } from "./kit.mjs";

await suite(async ({ browser, test }) => {
  await test("clearing the GIF Maker tray clears its output and disables processing", async () => {
    const page = await browser.newPage();
    try {
      await open(page, "/en/gif-maker");
      await pick(page, ["images/orient-1.jpg", "images/orient-6.jpg"]);
      const run = page.locator("[data-kit-run]");
      await run.click();
      const result = page.locator(".kw-out [data-gallery-bar]").first();
      await result.waitFor();
      await page.getByRole("button", { name: "Remove all", exact: true }).click();
      await page.locator(".kw-empty").waitFor({ state: "attached", timeout: 3000 });
      if (await result.count() || await page.locator("[data-tray-item]").count() || !(await run.isDisabled())) {
        throw new Error("a cleared batch still has inputs, results, or an enabled Run button");
      }
    } finally { await page.close(); }
  });
});
