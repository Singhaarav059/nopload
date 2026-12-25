// Browser smoke test for the main PDF tools, in several languages.
// The separate Kit registry is covered by tests/qa/kit-ui.mjs.
//
//   npm run build:static
//   node scripts/serve-static.mjs out 3202 &
//   node tests/e2e/tools/run.mjs [--lang en,ar,ja] [--only <slug regex>] [--browser chromium] [--fixture-browser chromium] [--shard 1/4] [--report path.json]
//
// Each tool slug in src/lib/tools.ts has a spec here named <slug>.mjs. A spec
// runs the tool with its default options and meaningful alternate choices,
// then checks the file that comes back (type, page count, text) with
// pdf-lib, pdf.js and JSZip. A slug without a spec fails. Any request that
// leaves the site's origin is blocked and fails the case that made it.
//
// known-failures.json lists cases that fail because of a product bug, with
// the reason. They print as KNOWN and don't fail the run; a listed case that
// passes does fail, so the list can't go stale.
//
// BASE_URL and CHROME_PATH work as in tests/e2e.mjs.
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { base, fixtures, launch, open, root } from "../kit.mjs";
import { helpers, inspect, makeFixtures, outcome } from "./lib.mjs";
import { aiStandIn } from "../ai-standin.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const langs = arg("lang", "en,ar,ja").split(",");
const only = arg("only") ? new RegExp(arg("only")) : null;
const engine = arg("browser", "chromium");
const fixtureEngine = arg("fixture-browser", engine);
const shard = arg("shard", "1/1"), reportPath = arg("report");
const [part, total] = shard.split("/").map(Number);
if (!/^\d+\/\d+$/.test(shard) || part < 1 || total < 1 || part > total || total > 64) throw new Error("Use --shard <index>/<count>, starting at 1.");

const here = join(root, "tests/e2e/tools");
const catalogSlugs = [...new Set([...readFileSync(join(root, "src/lib/tools.ts"), "utf8").matchAll(/\bslug: "([^"]+)"/g)].map((m) => m[1]))];
const slugs = catalogSlugs.filter((s) => !only || only.test(s));
const specFiles = new Set(readdirSync(here).filter((f) => f.endsWith(".mjs")).map((f) => f.slice(0, -4)));
const specs = {};
for (const slug of slugs) if (specFiles.has(slug)) specs[slug] = (await import(pathToFileURL(join(here, `${slug}.mjs`)).href)).default;
// Keep dependent specs on the same shard (Unlock takes Protect's output).
const selected = new Set(slugs);
const groupOf = (slug, seen = new Set()) => {
  if (seen.has(slug)) return slug;
  seen.add(slug);
  const dependency = specs[slug]?.after;
  return dependency && selected.has(dependency) ? groupOf(dependency, seen) : slug;
};
const shardGroups = [...new Set(slugs.map((slug) => groupOf(slug)))];
for (let i = slugs.length - 1; i >= 0; i--) if (shardGroups.indexOf(groupOf(slugs[i])) % total !== part - 1) slugs.splice(i, 1);
if (!slugs.length) throw new Error("No main tools match this selection and shard");
// A spec that needs another's output (unlock needs protect's file) runs after it.
for (const slug of [...slugs]) {
  const after = slugs.indexOf(specs[slug]?.after);
  if (after > slugs.indexOf(slug)) slugs.splice(after, 0, ...slugs.splice(slugs.indexOf(slug), 1));
}
const known = JSON.parse(readFileSync(join(here, "known-failures.json"), "utf8"));
const knownFor = (lang, slug, variant) => known.find((k) => k.slug === slug && k.variant === variant && (!k.langs || k.langs.includes(lang)));

const tmp = mkdtempSync(join(tmpdir(), "e2e-tools-"));
const fxDir = join(tmp, "fixtures");
const fx = (n) => (n.startsWith("/") ? n : n.startsWith("organize-") || [ "photo.jpg", "logo.png", "form.pdf", "truncated.pdf", "missing-xref.pdf", "page.html", "with-blank.pdf", "photo-page.pdf" ].includes(n) ? join(fxDir, n) : join(fixtures, n));

if (fixtureEngine !== engine) {
  // The fixtures are ordinary file bytes. They can be kept identical across
  // browser runs even when a test host cannot take a screenshot in one engine.
  const fixtureBrowser = await launch(fixtureEngine);
  try { await makeFixtures(fixtureBrowser, fxDir); } finally { await fixtureBrowser.close(); }
}
const browser = await launch(engine);
if (fixtureEngine === engine) await makeFixtures(browser, fxDir);
const results = [];
const record = (result) => {
  results.push(result);
  if (reportPath) writeFileSync(reportPath, JSON.stringify({ engine, langs, shard, tools: slugs, results }, null, 1));
};
const state = {}; // files one spec leaves for a later one (protect → unlock)

for (const lang of langs) {
  let foreign = [];
  const context = async (serviceWorkers) => {
    const c = await browser.newContext({ acceptDownloads: true, locale: lang, ...(process.argv.includes("--phone")?{viewport:{width:390,height:844},hasTouch:true,isMobile:true}:{viewport:{width:1440,height:900}}), serviceWorkers });
    await c.route((u) => u.origin !== new URL(base).origin && !/^(blob|data):$/.test(u.protocol), (r) => {
      foreign.push(new URL(r.request().url()).host);
      return r.abort();
    });
    // The AI tools' server AI, stood in for (the static build has none).
    await aiStandIn(c);
    return c;
  };
  const ctx = await context("allow");
  // WebKit doesn't route a request that went through a service worker, even
  // one the worker lets pass (sw.js leaves /api/ alone), so the stand-in
  // never hears it: the specs that call the server AI (`serverAI`) get a
  // context of their own without the worker there.
  const noWorker = engine === "webkit" ? await context("block") : ctx;
  // A returning visitor: the service worker is installed before the tools run.
  {
    const p = await ctx.newPage();
    // The landing page's decorative assets are not prerequisites for the
    // worker. An unrelated slow asset must not abort the whole locale run.
    const res = await p.goto(`${base}/${lang}`, { waitUntil: "domcontentloaded" });
    if (!res?.ok()) throw new Error(`Could not warm ${lang}: HTTP ${res?.status() ?? "no response"}`);
    await p.evaluate(() => Promise.race([navigator.serviceWorker?.ready, new Promise((r) => setTimeout(r, 10000))]));
    await p.close();
  }

  for (const slug of slugs) {
    const spec = specs[slug];
    if (!spec) {
      record({ lang, slug, variant: "-", ok: false, untested: true, detail: `no spec: add tests/e2e/tools/${slug}.mjs` });
      continue;
    }
    for (const [variant, v] of Object.entries(spec.variants)) {
      const t0 = Date.now();
      const rec = { lang, slug, variant, ok: false, detail: "" };
      foreign = [];
      const page = await (spec.serverAI ? noWorker : ctx).newPage();
      // Each variant starts from the defaults: the remembered settings of the last one (allkit:settings:*) must not leak in.
      await page.addInitScript(() => { try { for (const k of Object.keys(localStorage)) if (k.startsWith("allkit:settings")) localStorage.removeItem(k); } catch { /* storage blocked */ } });
      const downloads = [];
      const errors = [];
      page.on("download", (d) => downloads.push(d));
      page.on("pageerror", (e) => errors.push(e.message.split("\n")[0].slice(0, 120)));
      const h = helpers(page, fx);
      h.state = state;
      h.lang = lang;
      let r, stage = "load and hydrate";
      try {
        if (v.viewport) await page.setViewportSize(v.viewport);
        // open() still requires the tool's React controls to hydrate. Waiting
        // first for window.load would also wait for unrelated images and prefetches.
        await open(page, `/${lang}/${slug}`, { waitUntil: "domcontentloaded" });
        stage = "choose input files";
        const files = (v.files ?? spec.files).map((f) => (f.startsWith("@") ? state[f.slice(1)] : f));
        if (files.some((f) => !f)) throw new Error("missing input from an earlier spec");
        await h.pick(files);
        if (v.run ?? spec.run) {
          stage = "custom tool interaction";
          r = await (v.run ?? spec.run)(h);
        } else {
          if (v.viewport && v.viewport.width < 860) {
            const sheet = page.locator('main button[aria-controls="ws-opts"]');
            await sheet.waitFor({ state: "visible", timeout: 30000 });
            if (await sheet.getAttribute("aria-expanded") === "false") await sheet.click();
          }
          await page.waitForSelector("main aside.card", { timeout: 30000 });
          stage = "prepare options";
          if (spec.prepare) await spec.prepare(h, variant);
          if (v.set) await v.set(h);
          stage = "start operation";
          await h.action().click({ timeout: 10000 });
          stage = "wait for tool result";
          // Office files ask once before LibreOffice downloads: agree.
          page.locator("section[aria-labelledby=office-consent] button.btn-primary").click({ timeout: 30000 }).catch(() => {});
          const res = await outcome(page, v.timeout ?? spec.timeout ?? 90000);
          if (res.kind === "error") r = res;
          else if (res.kind === "print") {
            const frame = page.frameLocator("main iframe[sandbox]");
            await frame.locator("body").waitFor({ timeout: 15000 });
            await page.waitForFunction(() => (document.querySelector("main iframe[sandbox]")?.contentDocument?.body?.innerText ?? "x").length > 10, null, { timeout: 15000 }).catch(() => {});
            r = { kind: "print", text: (await frame.locator("body").innerText()).replace(/\s+/g, " "), scriptRan: (await frame.locator("#ran").count()) > 0 };
          } else {
            stage = "download and inspect";
            // A single result downloads by itself; else press the (zip) download button.
            const until = Date.now() + 5000;
            while (!downloads.length && Date.now() < until) await page.waitForTimeout(100);
            if (!downloads.length) {
              const [d] = await Promise.all([
                page.waitForEvent("download", { timeout: 30000 }),
                (res.kind === "multi" ? h.icon("file-archive") : page.locator("main button.btn-primary.btn-lg").first()).click(),
              ]);
              if (!downloads.includes(d)) downloads.push(d);
            }
            const d = downloads.at(-1);
            const path = join(tmp, `${lang}-${slug}-${variant.replace(/\W+/g, "_")}-${d.suggestedFilename()}`);
            await d.saveAs(path);
            r = { ...(await inspect(path)), kind: res.kind, path };
          }
        }
        stage = "verify output";
        if (v.keep) state[v.keep] = r.path;
        const said = await v.check(r, h);
        if (foreign.length) throw new Error(`requests left the origin: ${[...new Set(foreign)].join(", ")}`);
        rec.ok = true;
        rec.detail = said ?? summary(r);
      } catch (e) {
        rec.detail = `${stage}: ` + e.message.split("\n")[0].slice(0, 160) + (r?.kind === "error" ? ` [tool message: ${r.text}]` : "") + (errors.length ? ` [page error: ${errors[0]}]` : "");
      }
      rec.ms = Date.now() - t0;
      const k = knownFor(lang, slug, variant);
      if (k && rec.ok) {
        rec.ok = false;
        rec.staleKnown = true;
        rec.detail = `listed in known-failures.json but passes now; remove it (${k.reason})`;
      } else if (k) {
        rec.known = k.reason;
      }
      record(rec);
      console.log(line(rec));
      await page.close();
    }
  }
  if (noWorker !== ctx) await noWorker.close();
  await ctx.close();
}
await browser.close();

function summary(r) {
  if (!r || typeof r !== "object") return "";
  const bits = [r.kind, r.type, r.pages && `${r.pages}p`, r.entries && `${r.entries.length} files`, r.slides && `${r.slides} slides`, r.sheets && `${r.sheets} sheets`];
  return bits.filter(Boolean).join(" ");
}
function line(r) {
  const tag = r.ok ? "PASS" : r.known ? "KNOWN" : "FAIL";
  return `${tag.padEnd(5)} ${r.lang.padEnd(3)} ${r.slug.padEnd(18)} ${r.variant.padEnd(22)} ${`${r.ms ?? 0}ms`.padStart(8)}  ${r.known && !r.ok ? `${r.detail} — known: ${r.known}` : r.detail}`;
}

console.log("\nReport");
for (const r of results) console.log(line(r));
const cases = { attempted: 0, pass: 0, fail: 0, known: 0, untested: 0, staleKnown: 0 };
const tools = { inRegistry: catalogSlugs.length, selected: slugs.length, attempted: 0, pass: 0, fail: 0, known: 0, untested: 0, filteredOut: catalogSlugs.length - slugs.length };
const verdicts = new Map();
const severity = { pass: 0, known: 1, fail: 2 };
for (const r of results) {
  if (r.untested) { cases.untested++; continue; }
  cases.attempted++;
  const verdict = r.ok ? "pass" : r.known ? "known" : "fail";
  cases[verdict]++;
  if (r.staleKnown) cases.staleKnown++;
  const previous = verdicts.get(r.slug);
  if (previous === undefined || severity[verdict] > severity[previous]) verdicts.set(r.slug, verdict);
}
for (const verdict of verdicts.values()) tools[verdict]++;
tools.attempted = verdicts.size;
tools.untested = tools.inRegistry - tools.attempted;
console.log(`\n${cases.pass}/${cases.attempted} cases passed; ${cases.known} known failures, ${cases.fail} failures, ${cases.untested} missing specs (${langs.join(", ")})`);
console.log("QA_SUMMARY " + JSON.stringify({ schema: 1, scope: "src/lib/tools.ts", browser: engine, languages: langs, shard, tools, cases }));
process.exit(cases.fail || cases.untested ? 1 : 0);
