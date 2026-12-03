// Every kit tool page of the static build, through its real UI.
//
//   node tests/qa/kit-ui.mjs [--browsers chromium,webkit] [--only <slug regex>]
//
// Opens /en/<slug>, waits for hydration, gives file tools their default
// fixture through the file input, presses Run/Generate where the tool has
// one, and waits for the result area. Checks: the page has the tool's h1 and
// title, a result (or an alert with a message) appears, no uncaught page
// errors, no console errors, no CSP violations and no request leaves the
// origin. Custom screens are only checked for rendering here (kit-custom.mjs
// drives them). Results: tests/qa/.results/kit-ui-<browser>.json.
import { join } from "node:path";
import { arg, base, engines, ensureServer, launch, recorder } from "./lib/common.mjs";
import { makeFixtures, FX } from "./fixtures.mjs";
import { defaultFiles } from "./lib/kitplan.mjs";
import { kitForNode } from "./lib/bundle.mjs";

const only = arg("only") ? new RegExp(arg("only")) : null;
await makeFixtures();
const server = await ensureServer();
const KIT = await kitForNode();
const R = recorder("kit-ui");

for (const engine of engines()) {
  const browser = await launch(engine);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const foreign = [];
  await ctx.route((u) => u.origin !== new URL(base).origin && !/^(blob|data):$/.test(u.protocol), (r) => { foreign.push(r.request().url()); return r.abort(); });
  for (const t of KIT.filter((t) => !only || only.test(t.slug))) {
    await R.test(engine, t.slug, async () => {
      const page = await ctx.newPage();
      const errors = [], consoleErr = [];
      page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
      page.on("console", (m) => { if (m.type() === "error" && !/favicon|Failed to load resource: the server responded with a status of 404/.test(m.text())) consoleErr.push(m.text().slice(0, 160)); });
      foreign.length = 0;
      try {
        await page.goto(`${base}/en/${t.slug}`, { waitUntil: "load" });
        await page.addInitScript(() => {});
        await page.evaluate(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.blockedURI + " " + e.violatedDirective)); });
        await page.waitForSelector(`[data-kit-tool="${t.slug}"]`, { timeout: 20000 });
        const h1 = (await page.locator("h1").first().innerText()).replace(/\s+/g, " ").trim();
        const title = await page.title();
        if (h1.replace(/\s/g, "") !== t.name.replace(/\s/g, "")) throw new Error(`h1 "${h1}" ≠ "${t.name}"`);
        if (!title.includes(t.name)) throw new Error(`title "${title}"`);
        if (t.custom) {
          await page.waitForTimeout(800);
          const n = await page.locator(`[data-kit-tool="${t.slug}"] button, [data-kit-tool="${t.slug}"] input, [data-kit-tool="${t.slug}"] textarea`).count();
          if (!n) { const al = await page.locator(`[data-kit-tool="${t.slug}"] [role=alert]`).allInnerTexts(); if (al.length) return { ok: "warn", detail: `custom screen shows only a message: ${al[0].slice(0, 140)}` }; throw new Error("custom screen has no controls"); }
          if (errors.length) throw new Error("page error: " + errors[0]);
          return `custom screen renders (${n} controls)`;
        }
        // Wait for hydration of the workspace.
        await page.waitForFunction((s) => { const el = document.querySelector(`[data-kit-tool="${s}"]`); return el && Object.keys(el.querySelector("textarea,input,button,select") ?? {}).some((k) => k.startsWith("__react")); }, t.slug, { timeout: 20000 }).catch(() => {});
        if (t.input === "file" || t.input === "files") {
          const files = defaultFiles(t);
          if (!files.length) return { ok: "skip", detail: "needs a file another tool makes (covered in kit-custom chain)" };
          await page.locator(`[data-kit-tool="${t.slug}"] input[type=file]`).setInputFiles(files.map((f) => join(FX, f)));
        }
        const btn = page.locator(`[data-kit-tool="${t.slug}"] > div > button.btn-primary`);
        if (await btn.count()) await btn.first().click();
        const media = /audio|video/.test(t.accept ?? "");
        const res = await page.waitForFunction((s) => {
          const sec = document.querySelector(`[data-kit-tool="${s}"] section[aria-live]`);
          if (!sec || sec.getAttribute("aria-busy") === "true" || !sec.children.length) return null;
          const alert = sec.querySelector("[role=alert]");
          if (alert) return { kind: "alert", text: alert.textContent.trim().slice(0, 200) };
          const kinds = [];
          for (const [sel, k] of [["textarea", "text"], ["table", "table"], ["img", "image"], ["audio", "audio"], ["video", "video"], ["iframe", "frame"], ["dl", "stats"], ["pre", "css"], ["ul", "list"]]) if (sec.querySelector(sel)) kinds.push(k);
          const imgs = [...sec.querySelectorAll("img")];
          if (imgs.length && !imgs.every((i) => i.complete)) return null;
          const broken = imgs.filter((i) => i.naturalWidth === 0).length;
          const txt = sec.querySelector("textarea")?.value ?? sec.innerText;
          return { kind: kinds.join("+") || "other", broken, len: txt.length, head: txt.slice(0, 120) };
        }, t.slug, { timeout: media ? 60000 : 25000, polling: 250 }).then((h) => h.jsonValue());
        const csp = (await page.evaluate(() => window.__csp ?? [])).filter((x) => !/^(chrome|chrome-extension):/.test(x));
        if (errors.length) throw new Error("page error: " + errors[0]);
        if (foreign.length || csp.length) throw new Error("egress/CSP: " + [...foreign, ...csp].slice(0, 2).join(" "));
        if (res.kind === "alert") return { ok: "warn", detail: `alert: ${res.text}` };
        if (res.broken) throw new Error(`${res.broken} broken image(s) in result`);
        if (consoleErr.length) return { ok: "warn", detail: `${res.kind}; console error: ${consoleErr[0]}` };
        return `${res.kind} ${res.len ? res.len + " chars" : ""}`;
      } finally {
        await page.close();
      }
    });
  }
  await browser.close();
}
if (server) server.kill();
process.exit(R.finish() ? 1 : 0);
