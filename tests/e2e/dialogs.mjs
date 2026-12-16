// Keyboard and screen-reader basics at phone width: the tab bar at the bottom
// (Home, Tools, Search, Workflows, More), More a real modal (focus moves in,
// Tab stays inside, Escape closes it, focus comes back to its tab), the header
// keeps the logo and Buy me a coffee (with a name while its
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

  await test("phone tab bar: Home, Tools, Search, Workflows, More, in reach at the bottom", async () => {
    const bar = page.locator(".app-tabbar");
    await bar.waitFor();
    // Once it has slid in.
    await page.waitForFunction(() => document.querySelector(".app-tabbar").getAnimations().every((a) => a.playState !== "running"));
    const tabs = await bar.locator(".app-tab").evaluateAll((els) => els.map((e) => ({ id: e.dataset.tab, name: e.getAttribute("aria-label"), h: e.getBoundingClientRect().height })));
    const want = ["home", "tools", "search", "flows", "settings"];
    if (tabs.map((x) => x.id).join() !== want.join()) throw new Error(JSON.stringify(tabs));
    if (tabs.some((x) => !x.name || x.h < 44)) throw new Error(`a tab without a name or under 44 px: ${JSON.stringify(tabs)}`);
    const box = await bar.boundingBox();
    if (box.y + box.height > 844 || box.y < 700) throw new Error(`bar at ${JSON.stringify(box)}`);
    // The header no longer repeats them: no menu, search or theme buttons there.
    if (await page.locator("header").getByRole("button", { name: t["nav.menu"] }).isVisible()) throw new Error("the header still has Menu");
    return tabs.map((x) => x.name).join(" · ");
  });

  await test("More is a modal: focus in, Tab kept inside, Escape closes, focus back", async () => {
    const more = page.locator('.app-tab[data-tab="settings"]');
    await more.click();
    const dialog = page.getByRole("dialog", { name: t["nav.more"] });
    await dialog.waitFor();
    if (!(await inDialog())) throw new Error("focus didn't move into the sheet");
    await page.keyboard.press("Shift+Tab");
    if (!(await inDialog())) throw new Error("Shift+Tab left the sheet");
    for (let i = 0; i < 40; i++) await page.keyboard.press("Tab");
    if (!(await inDialog())) throw new Error("Tab left the sheet");
    // What the old menu had: theme, language, the guide and the coffee link.
    for (const sel of ["select", 'a[href$="/guide"]', '[data-coffee="more"]']) if (!(await dialog.locator(sel).count())) throw new Error(`no ${sel} in More`);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    const back = await page.evaluate(() => document.activeElement?.dataset.tab);
    if (back !== "settings") throw new Error(`focus went to ${back}`);
    return "modal, with theme, language, guide and coffee";
  });

  await test("Tools lists every family and the PDF tools; Search opens the command bar", async () => {
    await page.locator('.app-tab[data-tab="tools"]').click();
    const sheet = page.getByRole("dialog", { name: t["app.tools"] });
    await sheet.waitFor();
    const fams = await sheet.locator(".app-fam").count();
    const tools = await sheet.locator(".app-launch").count();
    if (fams < 8 || tools < 40) throw new Error(`${fams} families, ${tools} tools`);
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "hidden" });
    await page.locator('.app-tab[data-tab="search"]').click();
    const input = page.getByRole("dialog", { name: t["cmd.label"] }).locator("input");
    await input.waitFor();
    await page.keyboard.press("Escape");
    return `${fams} families, ${tools} PDF tools; search opens`;
  });

  await test("phone header: the coffee cup has a name; no Install in the header or More", async () => {
    const cup = page.locator('header [data-coffee="header"]');
    if (!(await cup.isVisible())) throw new Error("no coffee link in the header");
    const name = (await cup.textContent()).trim();
    if (!name.startsWith(t["support.coffee"])) throw new Error(`name "${name}"`);
    await page.locator('.app-tab[data-tab="settings"]').click();
    const more = page.getByRole("dialog", { name: t["nav.more"] });
    await more.waitFor();
    if (await page.locator("[data-install-button], [data-install], [data-android-app]").count()) throw new Error("an Install control is on the page");
    if (/install/i.test(await more.innerText())) throw new Error("More still says install");
    await page.keyboard.press("Escape");
    await more.waitFor({ state: "hidden" });
    return `cup "${name}"; nothing to install`;
  });

  await test("home file picker activates by keyboard and can replace a selection", async () => {
    const hero = page.locator(".hs").getByRole("button", { name: t["ws.selectOne"], exact: true });
    const desk = page.locator(".desk-file");
    await hero.focus();
    if (!(await hero.evaluate((b) => b === document.activeElement))) throw new Error("file picker cannot take keyboard focus");
    const choose = async (button, key, name) => {
      const [picker] = await Promise.all([page.waitForEvent("filechooser", { timeout: 8000 }), button.press(key)]);
      await picker.setFiles({ name, mimeType: "text/plain", buffer: Buffer.from(name) });
      await desk.getByText(name, { exact: true }).waitFor();
    };
    if (!(await desk.getByRole("button", { name: t["ws.selectOne"], exact: true }).isVisible())) throw new Error("the file card has no button");
    await choose(hero, "Enter", "first.txt");
    await choose(hero, "Space", "replacement.txt");
    if (await desk.getByText("first.txt", { exact: true }).count()) throw new Error("the previous file is still selected");
    await desk.getByRole("button", { name: t["res.startOver"], exact: true }).click();
    await choose(desk.getByRole("button", { name: t["ws.selectOne"], exact: true }), "Enter", "replacement.txt");
    await desk.getByRole("button", { name: t["res.startOver"], exact: true }).click();
    return "real picker events from both controls, replacement and reselection";
  });
  await test("the logo: home at the top from a tool; on the home page, back to the top", async () => {
    await open(page, "/en/merge-pdf");
    await page.evaluate(() => scrollTo(0, 600));
    await page.locator("header").getByRole("link", { name: t["nav.home"] }).first().click();
    await page.waitForURL(/\/en\/?$/);
    await page.waitForFunction(() => scrollY < 5);
    await page.evaluate(() => scrollTo(0, 900));
    await page.waitForFunction(() => scrollY > 500);
    await page.locator("header").getByRole("link", { name: t["nav.home"] }).first().click();
    await page.waitForFunction(() => scrollY < 5, null, { timeout: 5000 });
    // At the top already: the page loads afresh.
    const loaded = page.waitForEvent("load");
    await page.locator("header").getByRole("link", { name: t["nav.home"] }).first().click();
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
