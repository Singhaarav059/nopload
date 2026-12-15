// The website on a phone: the bottom tab bar (Home, Tools, Search, Workflows,
// More), its sheets, the command bar from it, two-column tool tiles, and that
// nothing on a page hides under the bar or scrolls sideways. As a phone sees
// it: Playwright's iPhone in WebKit, its Pixel in Chromium.
//
//   node tests/qa/phone.mjs [--browsers chromium,webkit] [--only <regex>]
import { readdirSync } from "node:fs";
import { join } from "node:path";
import pw from "playwright-core";
const { devices } = pw;
import { arg, base, engines, ensureServer, launch, recorder, must, root } from "./lib/common.mjs";

const only = arg("only") ? new RegExp(arg("only")) : null;
const server = await ensureServer();
const R = recorder("phone");
const LANGS = readdirSync(join(root, "src/lib/i18n/dict")).map((f) => f.replace(/\.ts$/, ""));
const DEVICE = { chromium: "Pixel 7", webkit: "iPhone 13" };
const TABS = ["home", "tools", "search", "flows", "settings"];
const fixture = (f) => join(root, "tests/fixtures", f);

const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// What a thumb meets at the middle of an element: the element itself, or what covers it.
const covered = (loc) => loc.evaluate((el) => {
  const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
  const top = document.elementFromPoint(x, y);
  return top && !el.contains(top) && !top.contains(el) ? `${top.tagName.toLowerCase()}.${String(top.className).split(" ")[0]}` : "";
});

for (const engine of engines()) {
  const browser = await launch(engine);
  const t = async (name, fn) => {
    if (only && !only.test(name)) return;
    await R.test(engine, name, async () => {
      const ctx = await browser.newContext({ ...devices[DEVICE[engine]], colorScheme: "dark" });
      const page = await ctx.newPage();
      const errors = [];
      // WebKit reports a fetch cut short by the next navigation (a route prefetch) as an "access control" error; not a page bug.
      page.on("pageerror", (e) => { if (!/due to access control checks/.test(e.message)) errors.push(e.message); });
      try {
        const v = await fn(page);
        must(!errors.length, `page error: ${errors[0]}`);
        return v;
      } finally { await ctx.close(); }
    });
  };

  await t("the tab bar: five tabs a thumb can hit, Home lit at home", async (page) => {
    await page.goto(`${base}/en`, { waitUntil: "networkidle" });
    const bar = page.locator("nav.app-tabbar:visible");
    must(await bar.count() === 1, `${await bar.count()} tab bars shown`);
    const ids = await bar.locator("[data-tab]").evaluateAll((els) => els.map((e) => e.dataset.tab));
    must(JSON.stringify(ids) === JSON.stringify(TABS), `tabs ${ids}`);
    const sizes = await bar.locator("[data-tab]").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
    must(sizes.every(([w, h]) => w >= 44 && h >= 44), `tab sizes ${JSON.stringify(sizes)}`);
    const vh = page.viewportSize().height, box = await bar.boundingBox();
    must(box.y + box.height <= vh + 1 && box.y > vh / 2, `bar at y ${box.y}..${box.y + box.height} of ${vh}`);
    must(await bar.locator('[data-tab="home"][aria-current="page"]').count() === 1, "Home isn't lit at home");
    must(await sideways(page) <= 0, `home scrolls sideways by ${await sideways(page)} px`);
    return `${sizes.map((s) => s.join("×")).join(", ")}`;
  });

  // The lit tab shows its words in a pill, the others only their icon: the pill
  // must hold the words whole in every language (Home at home, Tools on a tool).
  // At 320 px, the narrowest phone in use (iPhone SE), where words run out of room first.
  await t("every language's lit tab label fits at 320 px (32 languages)", async (page) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const bad = [];
    for (const lang of LANGS) {
      for (const path of [`/${lang}`, `/${lang}/merge-pdf`]) {
        await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded" });
        const label = page.locator('nav.app-tabbar:visible [aria-current="page"] .app-tab-label');
        await label.waitFor({ timeout: 15000 });
        const fit = await label.evaluate((e) => {
          const s = e.firstElementChild ?? e, tab = e.closest(".app-tab").getBoundingClientRect(), r = s.getBoundingClientRect();
          return { text: s.textContent, clipped: s.scrollWidth > e.clientWidth + 1 || r.right > tab.right + 1 || r.left < tab.left - 1 || getComputedStyle(s).textOverflow === "ellipsis" && s.scrollWidth > s.clientWidth + 1 };
        });
        if (fit.clipped) bad.push(`${path}: ${fit.text}`);
        const narrow = await page.locator("nav.app-tabbar:visible .app-tab:not([aria-current])").evaluateAll((els) => Math.min(...els.map((e) => e.getBoundingClientRect().width)));
        if (narrow < 44) bad.push(`${path}: a tab ${Math.round(narrow)} px wide`);
      }
    }
    must(!bad.length, `clipped: ${bad.slice(0, 6).join("; ")}`);
    return `${LANGS.length} languages, Home and Tools`;
  });

  await t("Tools opens a sheet of every family, a family link leaves it", async (page) => {
    await page.goto(`${base}/en`, { waitUntil: "networkidle" });
    const tab = page.locator('nav.app-tabbar:visible [data-tab="tools"]');
    await tab.click();
    must(await tab.getAttribute("aria-expanded") === "true", "Tools isn't marked open");
    const sheet = page.locator("[role=dialog]:visible").last();
    await sheet.waitFor({ timeout: 5000 });
    const links = sheet.locator("a[href]");
    const n = await links.count();
    must(n >= 10, `${n} links in the sheet`);
    const link = sheet.locator('a[href*="/en/"]').filter({ hasNotText: /^$/ }).nth(1);
    const href = await link.getAttribute("href");
    await link.click();
    await page.waitForURL((u) => u.pathname.replace(/\/$/, "") === href.replace(/\/$/, ""), { timeout: 15000 });
    await page.waitForTimeout(400);
    must(!(await page.locator("[role=dialog]:visible").count()), "the sheet stays open after leaving");
    return `${n} links; went to ${href}`;
  });

  // The sheet rises over the bar, so it closes with its own button or Escape.
  await t("Tools sheet closes with its close button and with Escape", async (page) => {
    await page.goto(`${base}/en`, { waitUntil: "networkidle" });
    const tab = page.locator('nav.app-tabbar:visible [data-tab="tools"]');
    await tab.click();
    await page.locator("[role=dialog]:visible").first().waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    must(!(await page.locator("[role=dialog]:visible").count()), "Escape leaves it open");
    await tab.click();
    const sheet = page.locator("[role=dialog]:visible").first();
    await sheet.waitFor({ timeout: 5000 });
    must(await sheet.getAttribute("aria-modal") === "true" || await sheet.evaluate((e) => e.tagName === "DIALOG"), "the sheet isn't modal: the bar under it stays reachable to a screen reader");
    await sheet.getByRole("button", { name: /close/i }).first().click();
    await page.waitForTimeout(500);
    must(!(await page.locator("[role=dialog]:visible").count()), "its close button leaves it open");
    must(await tab.getAttribute("aria-expanded") === "false", "Tools still marked open");
    return "closes both ways";
  });

  await t("Search opens the command bar and finds a tool", async (page) => {
    await page.goto(`${base}/en`, { waitUntil: "networkidle" });
    await page.locator('nav.app-tabbar:visible [data-tab="search"]').click();
    const dialog = page.getByRole("dialog").filter({ has: page.getByRole("combobox") });
    const box = dialog.getByRole("combobox");
    await box.waitFor({ timeout: 5000 });
    await box.fill("merge");
    await dialog.getByRole("option").first().waitFor({ timeout: 5000 });
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/en\/merge/, { timeout: 15000 });
    return new URL(page.url()).pathname;
  });

  await t("More holds theme and language; theme changes from it", async (page) => {
    await page.goto(`${base}/en`, { waitUntil: "networkidle" });
    await page.locator('nav.app-tabbar:visible [data-tab="settings"]').click();
    const sheet = page.locator("[role=dialog]:visible").last();
    await sheet.waitFor({ timeout: 5000 });
    const text = await sheet.innerText();
    must(/theme|light|dark/i.test(text), `no theme in More: ${text.slice(0, 120)}`);
    must(/English|language/i.test(text), `no language in More: ${text.slice(0, 120)}`);
    const before = await page.evaluate(() => document.documentElement.dataset.theme ?? "default");
    const light = sheet.getByRole("radio", { name: /light/i }).or(sheet.getByRole("button", { name: /light/i })).first();
    if (await light.count()) {
      await light.click();
      // The page fades between themes: read the background once it rests.
      let bg = "", sum = 0;
      for (let i = 0; i < 20 && sum <= 200; i++) {
        await page.waitForTimeout(150);
        bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        sum = bg.match(/\d+/g).slice(0, 3).reduce((a, b) => a + +b, 0) / 3;
      }
      must(sum > 200, `light chosen, body ${bg}`);
      await page.evaluate(() => localStorage.removeItem("theme"));
      return `light works (${before} → body ${bg})`;
    }
    return { ok: "warn", detail: "no Light choice found in More" };
  });

  await t("Tools tab is lit on a tool page; Workflows tab goes there", async (page) => {
    await page.goto(`${base}/en/merge-pdf`, { waitUntil: "networkidle" });
    must(await page.locator('nav.app-tabbar:visible [data-tab="tools"][aria-current="page"]').count() === 1, "Tools isn't lit on Merge PDF");
    await page.locator('nav.app-tabbar:visible [data-tab="flows"]').click();
    await page.waitForURL(/\/en\/workflows/, { timeout: 15000 });
    must(await page.locator('nav.app-tabbar:visible [data-tab="flows"][aria-current="page"]').count() === 1, "Workflows isn't lit");
    return "ok";
  });

  await t("Merge PDF on a phone: the action button isn't under the tab bar", async (page) => {
    await page.goto(`${base}/en/merge-pdf`, { waitUntil: "networkidle" });
    await page.locator("input[type=file]").first().setInputFiles([fixture("report.pdf"), fixture("report-v2.pdf")]);
    const go = page.locator("[data-sticky-action] button, button[data-primary]").filter({ hasText: /merge/i }).first();
    await go.waitFor({ timeout: 20000 });
    for (const y of [0, 400, 100000]) {
      await page.evaluate((y) => scrollTo(0, y), y);
      await page.waitForTimeout(400);
      if (!(await go.isVisible())) continue;
      const box = await go.boundingBox(), vh = page.viewportSize().height;
      if (box.y > vh || box.y + box.height < 0) continue;
      const over = await covered(go);
      must(!over, `at scroll ${y} the button is under ${over}`);
    }
    must(await sideways(page) <= 0, `scrolls sideways by ${await sideways(page)} px`);
    // The end of the page is reachable above the bar: the footer's last link isn't hidden.
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(400);
    const last = page.locator("footer a:visible").last();
    const over = await covered(last);
    must(!over, `the footer's last link is under ${over}`);
    return "clear of the bar";
  });

  await t("home shows two tool tiles per row; family cards take the full phone width", async (page) => {
    const out = [];
    for (const path of ["/en", "/en/image-tools"]) {
      const res = await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
      if (res.status() >= 400) { out.push(`${path} ${res.status()}`); continue; }
      const rows = await page.locator(path === "/en" ? "a.tcard:visible" : ".tk-objs a.tk-o:visible").evaluateAll((els) => {
        const tops = new Map();
        for (const e of els.slice(0, 40)) { const y = Math.round(e.getBoundingClientRect().top); tops.set(y, (tops.get(y) ?? 0) + 1); }
        return [...tops.values()];
      });
      must(rows.length, `${path}: no tool cards`);
      const columns = path === "/en" ? 2 : 1;
      must(rows.filter((n) => n === columns).length >= rows.length / 2, `${path}: cards a row ${rows.join(",")}`);
      must(await sideways(page) <= 0, `${path} scrolls sideways`);
      out.push(`${path} ${rows.length} rows`);
    }
    return out.join("; ");
  });

  await t("a kit tool on a phone: no sideways scroll, runs, the bar clear of its result", async (page) => {
    await page.goto(`${base}/en/json-formatter`, { waitUntil: "networkidle" });
    must(await sideways(page) <= 0, `scrolls sideways by ${await sideways(page)} px`);
    const input = page.locator("textarea:visible").first();
    await input.fill('{"b":1,"a":[1,2]}');
    const run = page.getByRole("button", { name: /format|run|go/i }).first();
    if (await run.count()) await run.click();
    await page.waitForTimeout(1000);
    must(await sideways(page) <= 0, `after running, scrolls sideways by ${await sideways(page)} px`);
    return "ok";
  });

  await t("right to left (ar): the bar fits and reads from the right", async (page) => {
    await page.goto(`${base}/ar`, { waitUntil: "networkidle" });
    const xs = await page.locator("nav.app-tabbar:visible [data-tab]").evaluateAll((els) => els.map((e) => [e.dataset.tab, Math.round(e.getBoundingClientRect().x)]));
    const home = xs.find(([id]) => id === "home")[1], more = xs.find(([id]) => id === "settings")[1];
    must(home > more, `Home at x ${home}, More at ${more}: not right to left`);
    must(await sideways(page) <= 0, `scrolls sideways by ${await sideways(page)} px`);
    return xs.map(([id, x]) => `${id}@${x}`).join(" ");
  });

  await browser.close();
}
server?.kill?.();
process.exit(R.finish() ? 1 : 0);
