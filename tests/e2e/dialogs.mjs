// Keyboard and screen-reader basics at phone width: the menu is a real modal
// (focus moves in, Tab stays inside, Escape closes it, focus comes back to the
// Menu button), the header keeps only Buy me a coffee (with a name while its
// words are hidden), and the home page's file card shows a button to tap. The
// logo goes home, at the top (and on the home page, back to the top). There is
// no Install anywhere (since 12-05 the site is a website on every system, not
// an app), on any system.
//
//   node tests/e2e/dialogs.mjs [chromium] [firefox] [webkit]   (see kit.mjs)
import { dict, open, suite } from "./kit.mjs";

const t = dict("en");

await suite(async ({ browser, test }) => {
  const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  await open(page, "/en");
  const inDialog = () => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));

  await test("the menu is a modal: focus in, Tab kept inside, Escape closes, focus back", async () => {
    const menu = page.getByRole("button", { name: t["nav.menu"] });
    await menu.click();
    const dialog = page.getByRole("dialog", { name: t["nav.menu"] });
    await dialog.waitFor();
    if (!(await inDialog())) throw new Error("focus didn't move into the menu");
    await page.keyboard.press("Shift+Tab");
    if (!(await inDialog())) throw new Error("Shift+Tab left the menu");
    for (let i = 0; i < 40; i++) await page.keyboard.press("Tab");
    if (!(await inDialog())) throw new Error("Tab left the menu");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    const back = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
    if (back !== "Menu" && back !== (await menu.getAttribute("aria-label"))) throw new Error(`focus went to ${back}`);
    return "modal";
  });

  await test("phone header: the coffee cup has a name; no Install in the header or the menu", async () => {
    const cup = page.locator('header [data-coffee="header"]');
    if (!(await cup.isVisible())) throw new Error("no coffee link in the header");
    const name = (await cup.textContent()).trim();
    if (!name.startsWith(t["support.coffee"])) throw new Error(`name "${name}"`);
    await page.getByRole("button", { name: t["nav.menu"] }).click();
    const menu = page.getByRole("dialog", { name: t["nav.menu"] });
    await menu.waitFor();
    if (await page.locator("[data-install-button], [data-install], [data-android-app]").count()) throw new Error("an Install control is on the page");
    if (/install/i.test(await menu.innerText())) throw new Error("the menu still says install");
    await page.keyboard.press("Escape");
    return `cup "${name}"; nothing to install`;
  });

  await test("the home page's file card shows a button to tap", async () => {
    // The hero's Select a file opens the same picker as the file card beside it.
    const button = page.locator(".home-hero .btn", { hasText: t["ws.selectOne"] }).first();
    if (!(await button.isVisible())) throw new Error("no visible Select a file");
    const picks = await button.evaluate((b) => document.getElementById(b.getAttribute("for"))?.type);
    if (picks !== "file") throw new Error(`Select a file opens ${picks}`);
    if (!(await page.locator(".desk-file label.btn").isVisible())) throw new Error("the file card has no button");
    return "visible, opens the file picker";
  });
  await test("the logo: home at the top from a tool; on the home page, back to the top", async () => {
    await open(page, "/en/merge-pdf");
    await page.evaluate(() => scrollTo(0, 600));
    await page.getByRole("link", { name: t["nav.home"] }).first().click();
    await page.waitForURL(/\/en\/?$/);
    await page.waitForFunction(() => scrollY < 5);
    await page.evaluate(() => scrollTo(0, 900));
    await page.waitForFunction(() => scrollY > 500);
    await page.getByRole("link", { name: t["nav.home"] }).first().click();
    await page.waitForFunction(() => scrollY < 5, null, { timeout: 5000 });
    // At the top already: the page loads afresh.
    const loaded = page.waitForEvent("load");
    await page.getByRole("link", { name: t["nav.home"] }).first().click();
    await loaded;
    return "home at the top; back to the top; reloaded";
  });

  // No system is offered an install: not the browser's own prompt, not steps, not the Android package.
  const UA = {
    android: "Mozilla/5.0 (Linux; Android 15; RMX3771) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36",
    iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36 Edg/141.0",
  };
  for (const [os, userAgent] of Object.entries(UA)) {
    await test(`${os}: nothing offers to install, on the home page, a tool or the footer`, async () => {
      const c = await browser.newContext({ locale: "en-US", viewport: { width: 390, height: 844 }, userAgent });
      const p = await c.newPage();
      try {
        const seen = [];
        for (const path of ["/en", "/en/merge-pdf"]) {
          await open(p, path);
          await p.waitForTimeout(1200);
          const found = await p.evaluate(() => ({
            controls: document.querySelectorAll("[data-install-button], [data-install], [data-android-app], a[href$='.apk']").length,
            words: [...document.querySelectorAll("button, a")].map((e) => e.textContent.trim()).filter((x) => /install/i.test(x)),
          }));
          if (found.controls || found.words.length) throw new Error(`${path}: ${JSON.stringify(found)}`);
          seen.push(path);
        }
        return `${seen.join(", ")}: none`;
      } finally {
        await c.close();
      }
    });
  }
  await test("the manifest names the site but doesn't make it an installable app", async () => {
    const m = await (await page.request.get((process.env.BASE_URL ?? "http://localhost:3202") + "/manifest.webmanifest")).json();
    if (m.display !== "browser") throw new Error(`display ${m.display}`);
    for (const k of ["display_override", "share_target", "file_handlers", "shortcuts"]) if (k in m) throw new Error(`still has ${k}`);
    if (!m.icons?.length || m.name !== "AllKit") throw new Error("lost its name or icons");
    return `display ${m.display}, ${m.icons.length} icons`;
  });
  await ctx.close();
});
