// "Buy me a coffee": the owner's support link, in the header (always in view,
// at every width), the footer, the sidebar and a quiet line once a tool has
// finished. Every copy goes to exactly the same
// address, opens a new tab with no opener and no referrer, and is a plain
// link (no script, frame or request of its own). The line never shows before
// a result, can be hidden for good, and reads right in Arabic, on a 360 px
// phone and in both themes.
//
//   node tests/e2e/coffee.mjs [chromium] [firefox] [webkit]   (see kit.mjs)
import { dict, open, pick, suite } from "./kit.mjs";

const URL = "https://buymeacoffee.com/Singhaarav059";

// Every coffee link on the page, as attributes.
const links = (page) => page.locator("[data-coffee]").evaluateAll((as) => as.map((a) => ({
  where: a.dataset.coffee, tag: a.tagName, href: a.getAttribute("href"), target: a.target, rel: a.rel,
  text: a.textContent.replace(/\s+/g, " ").trim(), visible: a.getBoundingClientRect().width > 0,
})));
const exact = (l) => {
  if (l.tag !== "A" || l.href !== URL || l.target !== "_blank") throw new Error(JSON.stringify(l));
  const rel = l.rel.split(/\s+/);
  if (!rel.includes("noopener") || !rel.includes("noreferrer")) throw new Error(`rel "${l.rel}" on ${l.where}`);
};

// Runs Rotate PDF on report.pdf and waits for the result.
async function finishTool(page, lang) {
  await open(page, `/${lang}/rotate-pdf`);
  await pick(page, ["report.pdf"]);
  if (await page.locator("[data-coffee-nudge]").count()) throw new Error("the line shows before the tool has run");
  await page.locator("aside button.btn-primary:visible, main button.btn-primary:visible").first().click();
  await page.locator("[data-result]").waitFor({ timeout: 60000 });
}

// WCAG contrast of an element's text against the page behind it.
const contrast = (loc) => loc.evaluate((el) => {
  const rgb = (c) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  let bg = el, back = "rgba(0, 0, 0, 0)";
  while (bg && /rgba\(.*, 0\)|transparent/.test(back = getComputedStyle(bg).backgroundColor)) bg = bg.parentElement;
  const lum = (c) => { const [r, g, b] = rgb(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [a, b] = [lum(getComputedStyle(el).color), lum(back)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
});

await suite(async ({ browser, test }) => {
  const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 900 } });
  // Nothing here may reach the real site: the new tab is answered locally.
  await ctx.route("https://buymeacoffee.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>stub</title><p>stub</p>" }));
  const page = await ctx.newPage();
  const t = dict("en");

  await test("header, footer and sidebar: the exact address, a new tab, no opener, no referrer", async () => {
    await open(page, "/en");
    const all = await links(page);
    for (const where of ["header", "footer", "sidebar"]) {
      const l = all.find((x) => x.where === where);
      if (!l) throw new Error(`no ${where} link`);
      exact(l);
      if (!l.visible || !l.text.startsWith(t["support.coffee"]) || !l.text.includes(t["support.newTab"])) throw new Error(JSON.stringify(l));
    }
    if (all.some((l) => l.where === "result")) throw new Error("the after-a-tool line shows on the home page");
    // A plain link: no Buy Me a Coffee script, frame or image on the page.
    const third = await page.evaluate(() => [...document.querySelectorAll("script[src], iframe, img, link[href]")].map((e) => e.src || e.href).filter((u) => /buymeacoffee|bmc/i.test(u)));
    if (third.length) throw new Error(third.join(", "));
    return all.map((l) => l.where).join(", ");
  });

  await test("the footer link is on every page through the shared footer (404 and info pages too)", async () => {
    const seen = [];
    for (const path of ["/en/privacy", "/en/about", "/en/no-such-page"]) {
      await page.goto((process.env.BASE_URL ?? "http://localhost:3202") + path);
      const l = (await links(page)).find((x) => x.where === "footer");
      if (!l) throw new Error(`no footer link on ${path}`);
      exact(l);
      seen.push(path);
    }
    return seen.join(", ");
  });

  await test("after a tool finishes: one quiet line with the same link, opening a clean new tab", async () => {
    await page.evaluate(() => localStorage.removeItem("nopload:coffee-hidden"));
    await finishTool(page, "en");
    const line = page.locator("[data-coffee-nudge]");
    await line.waitFor({ timeout: 10000 });
    const text = (await line.innerText()).replace(/\s+/g, " ").trim();
    if (!text.startsWith(t["support.enjoying"].replace("{brand}", "AllKit"))) throw new Error(text);
    const l = (await links(page)).find((x) => x.where === "result");
    exact(l);
    const [tab] = await Promise.all([page.waitForEvent("popup"), line.locator("a[data-coffee]").click()]);
    await tab.waitForLoadState();
    const seen = await tab.evaluate(() => ({ url: location.href, opener: window.opener === null, referrer: document.referrer }));
    if (seen.url !== URL || !seen.opener || seen.referrer !== "") throw new Error(JSON.stringify(seen));
    await tab.close();
    if (!page.url().endsWith("/en/rotate-pdf")) throw new Error(`the tool page moved to ${page.url()}`);
    return `"${text}", new tab ${seen.url}`;
  });

  await test("hidden for good: closing the line keeps it closed after the next run and a reload", async () => {
    const line = page.locator("[data-coffee-nudge]");
    await line.locator("[data-coffee-hide]").click();
    if (await line.count()) throw new Error("still shown after closing");
    if ((await page.evaluate(() => localStorage.getItem("nopload:coffee-hidden"))) !== "1") throw new Error("not remembered");
    await finishTool(page, "en");
    await page.waitForTimeout(800);
    if (await line.count()) throw new Error("back after the next run");
    // The footer and sidebar links stay: only the line is hidden.
    const left = (await links(page)).map((l) => l.where).sort().join(",");
    if (left !== "footer,header,sidebar") throw new Error(left);
    await page.evaluate(() => localStorage.removeItem("nopload:coffee-hidden"));
    return "closed, remembered, links kept";
  });

  await test("kit tools: shown after a file is processed, not under live previews", async () => {
    await open(page, "/en/word-counter");
    await page.waitForTimeout(1500);
    if (await page.locator("[data-coffee-nudge]").count()) throw new Error("shown under Word Counter's live preview");
    await open(page, "/en/image-to-base64");
    await page.locator('[data-kit-tool="image-to-base64"] input[type=file]:not([webkitdirectory]):not([data-from-file])').first().setInputFiles("tests/fixtures/images/orient-1.jpg");
    const go = page.locator('[data-kit-tool="image-to-base64"] button.kw-go');
    if (await go.count()) await go.click();
    await page.locator("[data-coffee-nudge]").waitFor({ timeout: 30000 });
    exact((await links(page)).find((x) => x.where === "result"));
    return "word-counter: none; image-to-base64: shown";
  });

  await test("Arabic: right to left, Arabic words, the same address", async () => {
    const ar = dict("ar");
    await finishTool(page, "ar");
    await page.locator("[data-coffee-nudge]").waitFor({ timeout: 10000 });
    if ((await page.evaluate(() => document.documentElement.dir)) !== "rtl") throw new Error("not rtl");
    const all = await links(page);
    for (const where of ["header", "footer", "sidebar", "result"]) {
      const l = all.find((x) => x.where === where);
      exact(l);
      if (!l.text.startsWith(ar["support.coffee"])) throw new Error(`${where}: ${l.text}`);
    }
    // The line runs from the right: the question first, then the link, then the close button.
    const xs = await page.locator("[data-coffee-nudge] > *").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().left));
    if (!(xs[0] > xs[1] && xs[1] > xs[2])) throw new Error(`order ${xs.map(Math.round)}`);
    return all.map((l) => `${l.where}: ${l.text.split(" (")[0]}`).join("; ");
  });

  await test("a 360 x 700 phone: footer link and the line fit, the page doesn't widen", async () => {
    await page.setViewportSize({ width: 360, height: 700 });
    await finishTool(page, "en");
    const line = page.locator("[data-coffee-nudge]");
    await line.waitFor({ timeout: 10000 });
    await line.scrollIntoViewIfNeeded();
    const r = await page.evaluate(() => {
      const box = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; };
      const cup = document.querySelector('[data-coffee="header"]').getBoundingClientRect();
      return { line: box("[data-coffee-nudge]"), foot: box('[data-coffee="footer"]'), head: [Math.round(cup.left), Math.round(cup.right), Math.round(cup.top)], close: document.querySelector("[data-coffee-hide]").getBoundingClientRect().height, wide: document.documentElement.scrollWidth, vw: innerWidth };
    });
    if (r.wide > r.vw || r.line[0] < 0 || r.line[1] > r.vw || r.foot[0] < 0 || r.foot[1] > r.vw || r.close < 24) throw new Error(JSON.stringify(r));
    // The header stays on screen while scrolled: the cup is still in view down by the result.
    if (r.head[0] < 0 || r.head[1] > r.vw || r.head[2] < 0 || r.head[2] > 60 || r.head[1] - r.head[0] < 24) throw new Error(`header cup ${JSON.stringify(r)}`);
    await page.setViewportSize({ width: 1280, height: 900 });
    return JSON.stringify(r);
  });

  for (const theme of ["light", "dark"]) {
    await test(`${theme} theme: the links are readable`, async () => {
      const c = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await c.route("https://buymeacoffee.com/**", (r) => r.fulfill({ status: 200, body: "stub" }));
      await c.addInitScript((th) => localStorage.setItem("theme", th), theme);
      const p = await c.newPage();
      await finishTool(p, "en");
      await p.locator("[data-coffee-nudge]").waitFor({ timeout: 10000 });
      if ((await p.evaluate(() => document.documentElement.dataset.theme)) !== theme) throw new Error("theme not applied");
      const out = [];
      for (const where of ["header", "footer", "sidebar", "result"]) {
        const ratio = await contrast(p.locator(`[data-coffee="${where}"]`));
        if (ratio < 4.5) throw new Error(`${where} contrast ${ratio.toFixed(2)}`);
        out.push(`${where} ${ratio.toFixed(1)}:1`);
      }
      await c.close();
      return out.join(", ");
    });
  }

  await ctx.close();
});
