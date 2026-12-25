// Site-wide checks of the static build: languages and right-to-left layout,
// phone width, accessibility (axe-core, keyboard, focus), dark mode, SEO and
// the sitemap, the manifest (a website, not an app), offline use, the privacy chip,
// the contact page, 404s and first-load performance.
//
//   node tests/qa/site.mjs [--browsers chromium,webkit] [--only <regex>]
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { arg, base, engines, ensureServer, launch, recorder, must, root } from "./lib/common.mjs";
// WebKit reports a fetch cut short by the next navigation (a service-worker
// update check, a route prefetch) as an "access control" error; not a page bug.
const CANCELLED = /due to access control checks/;
import { dict } from "../e2e/kit.mjs";

const only = arg("only") ? new RegExp(arg("only")) : null;
const server = await ensureServer();
// Against the server build (BASE_URL=http://localhost:3300) the results are kept apart.
const R = recorder(process.env.BASE_URL && !/:3202\b/.test(process.env.BASE_URL) ? "site-server" : "site");
const LANGS = readdirSync(join(root, "src/lib/i18n/dict")).map((f) => f.replace(/\.ts$/, ""));
const RTL = ["ar", "fa", "ur"];
const axeSrc = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const KIT_SAMPLE = ["json-formatter", "image-resizer", "emi-calculator", "invoice-generator", "csv-studio", "stopwatch", "http-client", "photo-editor", "qr-generator", "audio-trimmer", "password-generator", "pdf-to-text", "case-converter", "contrast-checker", "zip-creator"];

// The localized address of a main tool: the English slug redirects to it.
async function toolHref(page, lang, id = "merge-pdf") {
  await page.goto(`${base}/${lang}/${id}`, { waitUntil: "domcontentloaded" });
  const p = new URL(page.url()).pathname.replace(/\/$/, "");
  return p.startsWith(`/${lang}/`) && (await page.locator("[data-privacy-chip]").count()) ? p : null;
}
const overflow = (page) => page.evaluate(() => {
  const w = document.documentElement.clientWidth;
  const wide = [...document.querySelectorAll("body *")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > w + 2 || r.left < -2) && getComputedStyle(el).position !== "fixed" && !el.closest("[aria-hidden=true],.overflow-x-auto,.overflow-auto,.overflow-hidden,pre,table,.sr-only"); });
  return { scroll: document.documentElement.scrollWidth, client: w, offenders: wide.slice(0, 3).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).split(" ").slice(0, 2).join(".")} ${Math.round(e.getBoundingClientRect().right)}`) };
});
async function axe(page, tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]) {
  // With motion on, as most visitors see it: scroll-driven reveals must not
  // leave text faded where it rests.
  await page.addScriptTag({ content: axeSrc });
  return page.evaluate(async (tags) => {
    // Scroll-driven reveal animations leave text half-faded until it has been on screen.
    for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); }
    window.scrollTo(0, 0);
    // Entrance animations (the install banner fades in after 0.9 s) run to
    // their end first: contrast is measured as it rests, not half-faded.
    // The banner itself mounts a frame after hydration, so its fade can start
    // after a first look: check again until nothing finite is left running.
    const until = Date.now() + 4000;
    while (Date.now() < until) {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const running = document.getAnimations().filter((a) => a.playState !== "finished" && a.effect?.getComputedTiming?.().endTime !== Infinity);
      if (!running.length) break;
      await Promise.race([Promise.all(running.map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, until - Date.now()))]);
    }
    // The contrast checker's preview shows the colours being checked, failing ones included, on purpose.
    const r = await window.axe.run({ exclude: [[".checker"]] }, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes[0]?.target?.join(" ") }));
  }, tags);
}

for (const engine of engines()) {
  const browser = await launch(engine);
  const t = async (name, fn, ctxOpts = {}) => {
    if (only && !only.test(name)) return;
    await R.test(engine, name, async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...ctxOpts });
      const foreign = [];
      await ctx.route((u) => /^https?:$/.test(u.protocol) && u.origin !== new URL(base).origin, (r) => { foreign.push(r.request().url()); return r.abort(); });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => !CANCELLED.test(e.message) && errors.push(e.message.slice(0, 160)));
      try {
        const v = await fn(page, ctx);
        if (foreign.length) return { ok: false, detail: `request left the site: ${foreign[0]}` };
        if (errors.length) return { ok: "warn", detail: `${typeof v === "string" ? v + "; " : ""}page error: ${errors[0]}` };
        return v;
      } finally { await ctx.close(); }
    });
  };

  // ---- languages
  for (const [accept, want] of [["de-DE,de;q=0.9", "/de"], ["ar", "/ar"], ["zh-TW", "/zh-tw"], ["pt-BR", "/pt"], ["xx-YY", "/en"]]) {
    await t(`language redirect: ${accept} → ${want}`, async (page) => {
      await page.goto(base + "/", { waitUntil: "load" });
      await page.waitForURL((u) => u.pathname !== "/", { timeout: 8000 }).catch(() => {});
      const path = new URL(page.url()).pathname.replace(/\/$/, "");
      must(path === want, `went to ${path}`);
      return path;
    }, { locale: accept.split(",")[0], extraHTTPHeaders: { "Accept-Language": accept } });
  }

  const missing = [];
  const en = dict("en");
  for (const lang of LANGS) {
    const d = readFileSync(join(root, "src/lib/i18n/dict", `${lang}.ts`), "utf8");
    const keys = new Set([...d.matchAll(/^\s*"([^"]+)":/gm)].map((m) => m[1]));
    const miss = Object.keys(en).filter((k) => !keys.has(k));
    if (miss.length && lang !== "en") missing.push(`${lang}: ${miss.length}`);
  }
  if (!only || only.test("dictionaries")) R.rec({ browser: engine, test: "dictionaries: every English key translated", ok: missing.length ? "warn" : true, detail: missing.length ? `missing keys: ${missing.join(", ")}` : `${LANGS.length} languages complete` });

  for (const lang of LANGS) {
    await t(`${lang}: home + merge tool at 375 px and 1280 px`, async (page) => {
      const notes = [];
      await page.goto(`${base}/${lang}`, { waitUntil: "load" });
      const attrs = await page.evaluate(() => ({ lang: document.documentElement.lang, dir: document.documentElement.dir || getComputedStyle(document.documentElement).direction, title: document.title, h1: document.querySelector("h1")?.innerText.trim() }));
      must(attrs.lang.toLowerCase().startsWith(lang.split("-")[0]), `html lang="${attrs.lang}"`);
      must(RTL.includes(lang) ? attrs.dir === "rtl" : attrs.dir !== "rtl", `dir=${attrs.dir}`);
      must(attrs.title && attrs.h1, "no title or h1");
      // English left on a non-English homepage (the kit section is English by design).
      if (lang !== "en") {
        // English text outside an element marked lang="en" is a finding (WCAG 3.1.2).
        const english = await page.evaluate(() => {
          const kit = document.getElementById("kit");
          const marked = kit?.closest("[lang]")?.getAttribute("lang") === "en";
          const text = document.body.innerText.replace(marked ? kit.innerText : "", "");
          return /Drop anything|Search \d+ tools|Everything else|Recently opened|more tools, same promise/.test(text);
        });
        if (english) notes.push("English text on this homepage not marked lang=en");
      }
      const href = await toolHref(page, lang);
      must(href, "no merge tool link on the homepage");
      for (const width of [1280, 375]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(base + href, { waitUntil: "load" });
        const o = await overflow(page);
        if (o.scroll > o.client + 1) throw new Error(`${width}px: page scrolls sideways (${o.scroll} > ${o.client}): ${o.offenders.join(", ")}`);
      }
      const chip = await page.locator("[data-privacy-chip]").first().innerText().catch(() => "");
      // "byte" is written in Latin letters in several languages (Greek among them).
      if (!/\d/.test(chip) || /[A-Za-z]{4}/.test(chip.replace(/\bbytes?\b/gi, "")) && !["en", "ca", "de", "es", "fr", "id", "it", "ms", "nl", "pl", "pt", "sv", "sw", "tr", "vi"].includes(lang)) notes.push(`privacy chip "${chip}"`);
      return notes.length ? { ok: "warn", detail: `${href}; ${notes.join("; ")}` } : `${href} ok, ${attrs.dir}`;
    });
  }

  // ---- phone layout of kit pages
  await t("kit pages at 375 px don't scroll sideways", async (page) => {
    await page.setViewportSize({ width: 375, height: 760 });
    const bad = [];
    for (const s of [...KIT_SAMPLE, "world-clock", "html-playground", "redact-image", "developer-tools", "image-tools"]) {
      await page.goto(`${base}/en/${s}`, { waitUntil: "load" });
      await page.waitForTimeout(500);
      const o = await overflow(page);
      if (o.scroll > o.client + 1) bad.push(`${s} (${o.scroll}px: ${o.offenders[0] ?? ""})`);
    }
    must(!bad.length, bad.join("; "));
    return `${KIT_SAMPLE.length + 5} pages fit`;
  });

  // ---- accessibility
  const axePages = ["/en", "/ar", "/en/contact", "/en/developer-tools", ...KIT_SAMPLE.map((s) => `/en/${s}`)];
  for (const scheme of ["light", "dark"]) {
    await t(`axe WCAG 2.1 AA (${scheme}): ${axePages.length} pages`, async (page) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.addInitScript((theme) => { if (window === window.top) localStorage.setItem("theme", theme); }, scheme);
      const found = {};
      for (const p of axePages) {
        await page.goto(base + p, { waitUntil: "load" });
        await page.waitForTimeout(700);
        for (const v of await axe(page)) (found[v.id] ??= []).push(`${p} (${v.n}× ${v.impact}: ${v.sample})`);
      }
      const ids = Object.keys(found);
      if (!ids.length) return "0 violations";
      return { ok: ids.some((id) => found[id].some((x) => /critical|serious/.test(x))) ? false : "warn", detail: ids.map((id) => `${id}: ${found[id].length} page(s), e.g. ${found[id][0]}`).join(" | ").slice(0, 900) };
    });
  }

  // Light unless dark, or the device's setting, was chosen (src/lib/theme.ts,
  // since the redesign): "dark" turns a page dark, "system" follows the device,
  // and nothing chosen stays light whatever the device says.
  await t("dark mode: page and cards turn dark", async (page) => {
    const look = () => page.evaluate(() => { const lum = (s) => { const m = s.match(/\d+(\.\d+)?/g)?.map(Number) ?? [255, 255, 255]; return (m[0] + m[1] + m[2]) / 3; }; return { body: lum(getComputedStyle(document.body).backgroundColor), text: lum(getComputedStyle(document.body).color), field: lum(getComputedStyle(document.querySelector("textarea")).backgroundColor) }; });
    const open = async (theme) => {
      await page.goto(base + "/en/json-formatter", { waitUntil: "load" });
      await page.evaluate((v) => (v ? localStorage.setItem("theme", v) : localStorage.removeItem("theme")), theme);
      await page.reload({ waitUntil: "load" });
      await page.waitForSelector("[data-kit-tool] textarea");
      return look();
    };
    await page.emulateMedia({ colorScheme: "dark" });
    const dark = await open("dark");
    must(dark.body < 80 && dark.text > 150, `dark: body bg ${dark.body}, text ${dark.text}`);
    must(dark.field < 90, `dark: textarea background ${dark.field} stays light`);
    const system = await open("system");
    must(system.body < 80 && system.text > 150, `system on a dark device: body bg ${system.body}`);
    const unset = await open(null);
    must(unset.body > 200, `nothing chosen on a dark device: body bg ${unset.body} (light is the default, src/lib/theme.ts)`);
    await page.emulateMedia({ colorScheme: "light" });
    const unsetLight = await open(null);
    must(unsetLight.body > 200, `nothing chosen on a light device: body bg ${unsetLight.body} (light is the default)`);
    const light = await open("light");
    must(light.body > 200 && light.text < 100, `light chosen: body bg ${light.body}, text ${light.text}`);
    const sysLight = await open("system");
    must(sysLight.body > 200, `system on a light device: body bg ${sysLight.body}`);
    await page.evaluate(() => localStorage.removeItem("theme"));
    return `dark ${JSON.stringify(dark)}; light when chosen; system follows the device; default light`;
  });

  // As a keyboard user does: Tab, and Enter on each skip link met (the page's,
  // then the sidebar's, past its list of every tool in the family).
  await t("keyboard only: kit tool from skip link to result", async (page) => {
    await page.goto(base + "/en/base64", { waitUntil: "load" });
    await page.waitForTimeout(800);
    const seen = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const f = await page.evaluate(() => { const a = document.activeElement; const cs = getComputedStyle(a); return { tag: a.tagName, label: (a.getAttribute("aria-label") || a.innerText || a.placeholder || "").trim().slice(0, 30), ring: cs.outlineStyle !== "none" || cs.boxShadow !== "none", inTool: !!a.closest("[data-kit-tool]"), skip: a.tagName === "A" && (a.getAttribute("href") ?? "").startsWith("#") && /skip/i.test(a.innerText) }; });
      seen.push(f);
      if (f.tag === "TEXTAREA" && f.inTool) break;
      if (f.skip) await page.keyboard.press("Enter");
    }
    const first = seen[0];
    const reached = seen.find((f) => f.tag === "TEXTAREA" && f.inTool);
    const noRing = seen.filter((f) => !f.ring).map((f) => `${f.tag}:${f.label}`);
    must(reached, `tool input not reached in 40 tabs`);
    const skip = /skip|content/i.test(first.label);
    const detail = `${seen.length} tabs to the input; first stop "${first.label}"${skip ? " (skip link)" : " (no skip link)"}${noRing.length ? `; no visible focus on ${noRing.slice(0, 4).join(", ")}` : ""}`;
    return noRing.length || !skip ? { ok: "warn", detail } : detail;
  });

  await t("keyboard tester doesn't trap Tab", async (page) => {
    await page.goto(base + "/en/keyboard-tester", { waitUntil: "load" });
    await page.waitForTimeout(1000);
    const before = await page.evaluate(() => document.activeElement?.tagName);
    // Safari moves only between fields on Tab; Option+Tab reaches buttons too.
    const key = page.context().browser().browserType().name() === "webkit" ? "Alt+Tab" : "Tab";
    for (let i = 0; i < 3; i++) await page.keyboard.press(key);
    const after = await page.evaluate(() => `${document.activeElement?.tagName}:${(document.activeElement?.innerText || "").slice(0, 20)}`);
    must(!/^BODY/.test(after), `focus stayed on ${after} after 3× Tab (was ${before})`);
    return `focus moved to ${after}`;
  });

  await t("screen-reader names: icon buttons and inputs on kit pages", async (page) => {
    const bad = [];
    for (const s of KIT_SAMPLE) {
      await page.goto(`${base}/en/${s}`, { waitUntil: "load" });
      await page.waitForTimeout(600);
      const unnamed = await page.evaluate(() => [...document.querySelectorAll("main button, main input:not([type=hidden]), main select, main textarea, main a[href]")].filter((el) => {
        // A collapsed details panel has no rendered label text until opened.
        if (el.closest("[aria-hidden=true]") || (!el.checkVisibility() && !el.classList.contains("sr-only"))) return false;
        const name = el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.innerText?.trim() || el.title || el.labels?.[0]?.innerText?.trim() || el.closest("label")?.innerText?.trim() || el.getAttribute("placeholder");
        return !name;
      }).map((el) => `${el.tagName.toLowerCase()}${el.type ? "[" + el.type + "]" : ""}`));
      if (unnamed.length) bad.push(`${s}: ${unnamed.slice(0, 3).join(", ")}`);
    }
    return bad.length ? { ok: "warn", detail: bad.join("; ") } : `${KIT_SAMPLE.length} pages: every control named`;
  });

  // ---- SEO
  await t("SEO: titles, descriptions, canonicals, hreflang", async (page) => {
    const notes = [];
    const pages = ["/en", "/de", "/ar", "/en/developer-tools", ...KIT_SAMPLE.slice(0, 8).map((s) => `/en/${s}`)];
    const merge = await toolHref(page, "fr");
    pages.push(merge);
    for (const p of pages) {
      await page.goto(base + p, { waitUntil: "domcontentloaded" });
      const m = await page.evaluate(() => ({
        title: document.title, desc: document.querySelector('meta[name=description]')?.content ?? "",
        canonical: document.querySelector('link[rel=canonical]')?.href ?? "", hreflang: document.querySelectorAll('link[rel=alternate][hreflang]').length,
        og: document.querySelector('meta[property="og:title"]')?.content ?? "", ogImage: document.querySelector('meta[property="og:image"]')?.content ?? "",
        h1: document.querySelectorAll("h1").length, robots: document.querySelector('meta[name=robots]')?.content ?? "",
      }));
      if (!m.title || m.title.length > 70) notes.push(`${p}: title ${m.title.length} chars`);
      if (!m.desc || m.desc.length < 50 || m.desc.length > 170) notes.push(`${p}: description ${m.desc.length} chars`);
      if (!m.canonical) notes.push(`${p}: no canonical`);
      if (m.h1 !== 1) notes.push(`${p}: ${m.h1} h1`);
      if (!m.og) notes.push(`${p}: no og:title`);
      if (!m.ogImage) notes.push(`${p}: no og:image`);
      if (/noindex/.test(m.robots)) notes.push(`${p}: noindex`);
      if (!p.startsWith("/en/") || p === merge) { if (m.hreflang < LANGS.length) notes.push(`${p}: ${m.hreflang} hreflang`); }
    }
    return notes.length ? { ok: "warn", detail: notes.join("; ").slice(0, 900) } : `${pages.length} pages ok`;
  });

  await t("sitemap and robots", async (page) => {
    const xml = await (await page.request.get(base + "/sitemap.xml")).text();
    const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    const robots = await (await page.request.get(base + "/robots.txt")).text();
    must(urls.length > 1000, `${urls.length} URLs`);
    must(/Sitemap:/.test(robots), "robots.txt has no Sitemap line");
    const kit = urls.filter((u) => /\/en\/(json-formatter|stopwatch|invoice-generator)$/.test(u)).length;
    // A sample of sitemap URLs must exist in the build.
    const sample = urls.filter((_, i) => i % Math.ceil(urls.length / 60) === 0);
    const dead = [];
    for (const u of sample) { const p = new URL(u).pathname; const r = await page.request.get(base + p, { maxRedirects: 0 }); if (r.status() !== 200) dead.push(`${p} ${r.status()}`); }
    const host = new URL(urls[0]).host;
    must(!dead.length, `dead: ${dead.slice(0, 5).join(", ")}`);
    return { ok: kit === 3 ? true : "warn", detail: `${urls.length} URLs (host ${host}); kit tools listed: ${kit}/3; ${sample.length} sampled all 200` };
  });

  // ---- a website, not an installable app (since 12-05)
  await t("manifest: name and icons, nothing to install", async (page) => {
    const m = await (await page.request.get(base + "/manifest.webmanifest")).json();
    must(m.display === "browser" && !m.share_target && !m.file_handlers && !m.display_override, `installable: ${JSON.stringify(m).slice(0, 160)}`);
    const bad = [];
    for (const i of m.icons ?? []) { const r = await page.request.get(new URL(i.src, base).href); if (r.status() !== 200) bad.push(i.src); }
    must(!bad.length, `missing icons: ${bad}`);
    return `display ${m.display}, ${m.icons.length} icons, no share target or Open with`;
  });

  await t("offline: visited and unvisited pages after going offline", async (page, ctx) => {
    if (engine === "webkit") {
      // Playwright's offline mode in WebKit doesn't route through the service worker reliably.
    }
    await page.goto(base + "/en", { waitUntil: "load" });
    await page.evaluate(() => navigator.serviceWorker?.ready);
    await page.waitForTimeout(3000);
    await page.goto(base + "/en/json-formatter", { waitUntil: "load" });
    // The warm-up (src/lib/offline.ts) marks the page once the tool's files are
    // kept; going offline sooner left its own chunk unfetched (WebKit "Load failed").
    await page.waitForFunction(() => document.documentElement.dataset.warmed, null, { timeout: 60000 }).catch(() => {});
    await ctx.setOffline(true);
    const res = {};
    for (const p of ["/en/json-formatter", "/en/merge-pdf", "/en/word-counter"]) {
      try {
        await page.goto(base + p, { waitUntil: "load", timeout: 15000 });
        res[p] = (await page.locator("h1").first().innerText({ timeout: 5000 })).replace(/\s+/g, " ").slice(0, 30) + (new URL(page.url()).pathname !== p ? ` (at ${new URL(page.url()).pathname})` : "");
      } catch (e) { res[p] = "FAILED " + e.message.split("\n")[0].slice(0, 60); }
    }
    // A tool still works offline.
    let works = "n/a";
    if (!/FAILED/.test(res["/en/json-formatter"])) {
      await page.goto(base + "/en/json-formatter", { waitUntil: "load" });
      await page.locator('[data-kit-tool="json-formatter"] textarea').first().fill('{"a":1}', { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(1500);
      works = await page.locator('[data-kit-tool="json-formatter"] section textarea').inputValue({ timeout: 5000 }).then((v) => (/"a": 1/.test(v) ? "formats offline" : `output ${v.slice(0, 30)}`), () => "no result offline");
    }
    await ctx.setOffline(false);
    const failed = Object.entries(res).filter(([, v]) => /FAILED/.test(v));
    const home = Object.entries(res).filter(([, v]) => / \(at \/en\)$/.test(v)).map(([p]) => p);
    if (!failed.length && home.length) return { ok: true, detail: `${JSON.stringify(res)}; ${works}; unvisited ${home.join(", ")} go to the home page offline (by design: a page is kept once visited; one never opened redirects home)` };
    if (failed.length === 3) return { ok: false, detail: JSON.stringify(res) };
    return { ok: failed.length ? "warn" : true, detail: `${JSON.stringify(res)}; ${works}` };
  });

  // ---- privacy, contact, 404
  await t("privacy chip: 0 bytes after a PDF tool run", async (page) => {
    const href = await toolHref(page, "en");
    await page.goto(base + href, { waitUntil: "load" });
    const chip = page.locator("[data-privacy-chip]").first();
    await page.waitForTimeout(1500);
    const before = { text: (await chip.innerText()).replace(/\s+/g, " "), sent: await chip.getAttribute("data-sent"), off: await chip.getAttribute("data-offsite") };
    must(before.sent === "0" && before.off === "0", `chip ${JSON.stringify(before)}`);
    await page.locator("input[type=file]").first().setInputFiles([join(root, "tests/fixtures/report.pdf"), join(root, "tests/fixtures/report-v2.pdf")]);
    await page.waitForTimeout(1500);
    const go = page.locator("main button.btn-primary").first();
    if (await go.isEnabled().catch(() => false)) await go.click();
    await page.waitForTimeout(4000);
    const after = { sent: await chip.getAttribute("data-sent"), off: await chip.getAttribute("data-offsite") };
    must(after.sent === "0" && after.off === "0", `after merging: ${JSON.stringify(after)}`);
    return `chip "${before.text}" before and after merging (sent 0, offsite 0)`;
  });

  await t("contact page (static build): message goes to the visitor's email app", async (page) => {
    await page.goto(base + "/en/contact", { waitUntil: "load" });
    const forms = await page.locator("main form").count();
    if (!forms) {
      const link = await page.locator("main a.btn-primary").getAttribute("href").catch(() => null);
      must(link, "no form and no contact link");
      return `no address configured: links to ${link}`;
    }
    if (await page.locator("main input[type=email]").count()) {
      // Server build: the message is stored by /api/contact.
      await page.locator("main input[type=email]").fill("qa@example.com");
      await page.locator("main textarea").fill("Hello from QA — ünïcödé ✓\nSecond line");
      const [res] = await Promise.all([page.waitForResponse((r) => r.url().includes("/api/contact"), { timeout: 15000 }), page.locator("main form button").click()]);
      must(res.ok(), `/api/contact answered ${res.status()}`);
      const sent = await page.locator("main p.card").innerText({ timeout: 5000 });
      return `server build: message stored (${res.status()}), page says "${sent.slice(0, 60)}"`;
    }
    await page.locator("main textarea").fill("Hello from QA — ünïcödé ✓\nSecond line");
    await page.locator("main form button").click();
    const status = await page.locator("main [role=status]").innerText({ timeout: 5000 });
    must(/@/.test(status), `status "${status}"`);
    const copy = page.locator("main button").filter({ hasText: /^Copy$/ });
    const draft = page.locator("main textarea");
    const message = "Edited draft — ✓\nSecond line";
    await draft.fill(message);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("Clipboard denied for test")) } });
    });
    await copy.click();
    await page.locator("main [role=alert]").waitFor();
    must(await copy.isVisible(), "denied clipboard reported a successful copy");
    const selected = await draft.evaluate((el) => document.activeElement === el && el.value.slice(el.selectionStart, el.selectionEnd));
    must(selected === message, "failed copy did not select the original draft");
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (text) => new Promise((resolve) => { window.contactCopy = { text, resolve }; }) } });
    });
    await copy.click();
    await page.waitForFunction(() => Boolean(window.contactCopy));
    must(await copy.isDisabled(), "copy should stay pending until the clipboard resolves");
    const written = await page.evaluate(() => { const result = window.contactCopy.text; window.contactCopy.resolve(); return result; });
    must(written === message, "clipboard received outdated or corrupted draft");
    await page.locator("main button").filter({ hasText: /^Copied/ }).waitFor();
    return "mailto fallback: denied clipboard selects the draft; success waits for the real result";
  });

  await t("404 pages per language", async (page) => {
    const notes = [];
    for (const l of ["en", "de", "ar", "ja"]) {
      const r = await page.goto(`${base}/${l}/no-such-tool-xyz`, { waitUntil: "load" });
      // The server build's 404 is Next's not-found shell: the page sets its language as it starts.
      await page.waitForFunction(() => document.documentElement.lang, null, { timeout: 5000 }).catch(() => {});
      const lang = await page.evaluate(() => document.documentElement.lang);
      const robots = await page.evaluate(() => document.querySelector("meta[name=robots]")?.content ?? "");
      if (r.status() !== 404) notes.push(`${l}: status ${r.status()}`);
      if (!lang.startsWith(l)) notes.push(`${l}: lang ${lang}`);
      if (!/noindex/.test(robots)) notes.push(`${l}: indexable`);
    }
    return notes.length ? { ok: "warn", detail: notes.join("; ") } : "404 status, right language, noindex";
  });

  // ---- performance (first visit, cold cache)
  await t("first load: bytes and timings", async (page) => {
    const rows = [];
    for (const p of ["/en", "/en/merge-pdf", "/en/json-formatter", "/en/image-resizer"]) {
      const cdp = engine === "chromium" ? await page.context().newCDPSession(page) : null;
      if (cdp) await cdp.send("Network.clearBrowserCache");
      await page.goto(base + p, { waitUntil: "load" });
      await page.waitForTimeout(1500);
      const m = await page.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0];
        const res = performance.getEntriesByType("resource");
        const js = res.filter((r) => r.initiatorType === "script" || /\.js(\?|$)/.test(r.name));
        const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime;
        return { html: nav.encodedBodySize || nav.transferSize, htmlRaw: nav.decodedBodySize, js: js.reduce((a, r) => a + (r.encodedBodySize || r.transferSize || 0), 0), jsN: js.length, all: res.reduce((a, r) => a + (r.encodedBodySize || 0), 0), dcl: Math.round(nav.domContentLoadedEventEnd), load: Math.round(nav.loadEventEnd), fcp: fcp && Math.round(fcp) };
      });
      rows.push(`${p}: HTML ${(m.htmlRaw / 1024).toFixed(0)} KiB, JS ${(m.js / 1024).toFixed(0)} KiB in ${m.jsN} files, all ${(m.all / 1024).toFixed(0)} KiB, FCP ${m.fcp} ms, DCL ${m.dcl} ms`);
    }
    return rows.join(" | ");
  });

  await browser.close();
}
if (server) server.kill();
process.exit(R.finish() ? 1 : 0);
