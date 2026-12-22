// Run independent expected answers through real workspace controls.
// npm run build:static && node tests/qa/kit-option-workflows.mjs
// BASE_URL and --browsers/--only work as in the other QA suites.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extraCases, extraToggleKeys } from "./lib/kit-option-workflows-social.mjs";
import { base, engines, ensureServer, launch, recorder, arg } from "./lib/common.mjs";

const F = (key, value) => ["fill", key, value];
const S = (key, value) => ["select", key, value];
const C = (label, value) => ["check", label, value];
const T = (value) => ["text", "", value];
const test = (slug, name, actions, expected) => ({ slug, name, actions, expected });
const read = (value, stats = {}) => ({ read: value, stats });
const stats = (values) => ({ stats: values });
const table = (rows) => ({ rows });
const error = (message) => ({ error: message });

const toggleKeys = {
  ...extraToggleKeys,
  "Whole words only": "whole", "^Keep the case": "keepCase", "^Regular expression": "regex",
  "^Descending": "desc", Descending: "desc", "Remove duplicates": "dedupe",
  "Lower case": "lower", "^Spell other alphabets": "translit", "Drop numbers": "nums",
  "First row is a header": "header", "Trim spaces in cells": "trim", "^Turn line breaks": "flat",
  "Saturday is a working day": "sat", "Use colour 3": "use3", "Use colour 4": "use4",
};
const colorKeys = { "value:First": "a", "value:Second": "b" };

const cases = [
  ...extraCases,
  test("find-replace", "Unicode whole words and matching case", [
    T("ÉTÉ été étéier Été"), F("find", "été"), F("replace", "hiver"), C("Whole words only", true),
  ], read("HIVER hiver étéier Hiver", { Replaced: "3" })),
  test("find-replace", "replace first match without retaining case", [
    T("Fox fox fox"), F("find", "fox"), F("replace", "cat"), C(/^Keep the case/, false), S("which", "first"),
  ], read("cat fox fox", { Replaced: "1" })),
  test("find-replace", "literal dollar syntax stays literal", [
    T("cat cat"), F("find", "cat"), F("replace", "$1 $$ $&"),
  ], read("$1 $$ $& $1 $$ $&", { Replaced: "2" })),
  test("find-replace", "capture ten and match/literal-dollar tokens", [
    T("abcdefghij"), F("find", "(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)"), F("replace", "$10-$1-$$-$&"), C(/^Regular expression/, true),
  ], read("j-a-$-abcdefghij", { Replaced: "1" })),
  test("find-replace", "named groups and literal captured dollars", [
    T("$&:2026"), F("find", "(?<key>..):(\\d+)"), F("replace", "$<key> ($2)"), C(/^Regular expression/, true),
  ], read("$& (2026)", { Replaced: "1" })),
  test("find-replace", "zero-width Unicode matches count code points", [
    T("A😀"), F("find", "(?=.)"), F("replace", "|"), C(/^Regular expression/, true),
  ], read("|A|😀", { Replaced: "2" })),
  test("find-replace", "ordered multiline pairs", [
    T("red green"), F("find", ""), F("pairs", "red => blue\nblue => amber"),
  ], read("amber green", { Replaced: "2" })),
  test("find-replace", "invalid regular expression gives a result error", [
    T("cat"), C(/^Regular expression/, true), F("find", "(cat"),
  ], error(/That pattern isn't valid/)),
  test("sort-lines", "natural descending by a nonfirst column, with dedupe", [
    T("Amy;2\nKai;10\n\nBo;1\nKai;10"), S("mode", "natural"), F("delim", ";"), F("col", "2"), C(/^Descending/, true), C("Remove duplicates", true),
  ], read("Kai;10\nAmy;2\nBo;1")),
  test("slug-generator", "keep Unicode and case with a prefix and custom separator", [
    T("Café News 2026\nПривет мир"), S("sep", "_"), C("Lower case", false), C(/^Spell other alphabets/, false), C("Drop numbers", true), F("prefix", "news/"),
  ], read("news/Café_News\nnews/Привет_мир")),
  test("slug-generator", "transliteration and dot separator", [
    T("Привет мир"), S("sep", "."),
  ], read("privet.mir")),
  test("correlation-calculator", "ignore text tokens beginning with numerals", [
    T("x,y\n1,2\n2,4\n3,6\n99px,0"), F("x", "x"), F("y", "y"),
  ], stats({ Pairs: "3", "Pearson r": "1", Slope: "2", Intercept: "0" })),
  test("correlation-calculator", "no header, semicolon delimiter and opposite trend", [
    C("First row is a header", false), S("delim", ";"), T("1;3\n2;2\n3;1"),
  ], stats({ Pairs: "3", "Pearson r": "-1", Slope: "-1", Intercept: "4" })),
  test("correlation-calculator", "unknown numeric column gives exact column error", [
    T("x,y\n1,2\n2,4"), F("y", "9"),
  ], error(/No column .9./)),
  test("correlation-calculator", "reject an all-constant column", [
    T("x,y\n1,2\n1,4\n1,6"),
  ], error(/same value in every row/)),
  test("csv-column-extractor", "reorder quoted columns from semicolon CSV", [
    T('name;id;city\nAda;0042;"Lyon; France"\nLin;0043;Oslo'), S("delim", ";"), F("cols", "city,id"),
  ], { rows: [["city", "id"], ["Lyon; France", "0042"], ["Oslo", "0043"]], download: { name: "columns.csv", body: 'city,id\nLyon; France,0042\nOslo,0043' } }),
  test("csv-column-extractor", "missing name leaves a readable failure", [
    T("name,city\nJo,Lyon"), F("cols", "zipcode,name"),
  ], error(/No column "zipcode"/)),
  test("csv-sort-filter", "numeric strict filter and descending numeric sort", [
    T("name,age,city\nA,2,Rome\nB,11,Rome\nC,4,Lyon\nD,21,Rome"), F("sort", "age"), C("Descending", true), F("fcol", "age"), S("op", "gt"), F("fval", "4"),
  ], { rows: [["name", "age", "city"], ["D", "21", "Rome"], ["B", "11", "Rome"]], stats: { "Rows kept": "2", Of: "4" } }),
  test("csv-sort-filter", "empty condition and blank sort field preserve order", [
    T("name,age,city\nC,15,\nA,2,Lyon\nB,7,\nD,23,Oslo"), F("sort", ""), S("op", "empty"),
  ], table([["name", "age", "city"], ["C", "15", ""], ["B", "7", ""]])),
  test("csv-to-tsv", "trim cells and preserve quoted breaks when flatten is off", [
    T('name,city\nAda," Oslo, Norway \n Central "'), C("Trim spaces in cells", true), C(/^Turn line breaks/, false),
  ], read('name\tcity\nAda\t"Oslo, Norway \n Central"')),
  test("csv-to-tsv", "flatten multiline CSV cells without splitting rows", [
    T('name,city\nAda,"Oslo, Norway\nCentral"'),
  ], read('name\tcity\nAda\tOslo, Norway Central')),
  test("number-base-converter", "hex input preserves more than 53 bits", [
    F("v", "20000000000001"), F("from", "16"),
  ], stats({ Decimal: "9007199254740993", Hex: "20000000000001" })),
  test("number-base-converter", "negative base-36 input", [
    F("v", "-z"), F("from", "36"),
  ], stats({ Binary: "-100011", Decimal: "-35", Hex: "-23" })),
  test("number-base-converter", "reject digit outside selected base", [
    F("v", "102"), F("from", "2"),
  ], error(/"2" isn't a digit in base 2/)),
  test("fraction-calculator", "fraction, mixed, and decimal answer with blueprinted precision", [
    T("3/4 + 5/6\n-1 1/2 × 2/3\n2^-3"), F("dp", "3"),
  ], table([["Sum", "Fraction", "Mixed number", "Decimal"], ["3/4 + 5/6", "19/12", "1 7/12", "1.583"], ["-1 1/2 × 2/3", "-1", "-1", "-1"], ["2^-3", "1/8", "1/8", "0.125"]])),
  test("fraction-calculator", "mixed-number-only answer", [
    T("5/3"), S("as", "mixed"),
  ], table([["Sum", "Mixed number"], ["5/3", "1 2/3"]])),
  test("fraction-calculator", "decimal-only answer respects decimal precision", [
    T("2/3"), S("as", "dec"), F("dp", "2"),
  ], table([["Sum", "Decimal"], ["2/3", "0.67"]])),
  test("fraction-calculator", "division by zero gives clear error", [
    T("3/0"), S("as", "frac"),
  ], error(/can't divide by 0/)),
  test("working-days", "weekday holiday and duplicated weekend holiday", [
    F("a", "2026-12-14"), F("b", "2026-12-21"), F("hol", "2026-12-17\n2026-12-19\n2026-12-19"),
  ], stats({ "Working days": "5", "Calendar days": "8", "Holidays skipped": "1" })),
  test("working-days", "Saturday option includes an unlisted Saturday", [
    F("a", "2026-12-14"), F("b", "2026-12-21"), F("hol", "2026-12-17"), C("Saturday is a working day", true),
  ], stats({ "Working days": "6", "Calendar days": "8", "Holidays skipped": "1" })),
  test("working-days", "invalid holiday date is not rolled forward", [
    F("a", "2026-02-27"), F("b", "2026-03-02"), F("hol", "2026-02-30"),
  ], error(/2026-02-30 is not a valid/)),
  test("color-mixer", "sRGB averages black and white in five steps", [
    F("value:First", "#000000"), F("value:Second", "#ffffff"), F("steps", "5"), S("space", "srgb"),
  ], { contains: ["color-mix(in srgb,", "#000000", "#404040", "#808080", "#bfbfbf", "#ffffff"] }),
  test("color-mixer", "linear-light midpoint differs from sRGB", [
    F("value:First", "#000000"), F("value:Second", "#ffffff"), F("steps", "3"), S("space", "linear"),
  ], { contains: ["color-mix(in srgb-linear,", "#bcbcbc"] }),
  test("color-mixer", "OKLab neutral midpoint differs from linear light", [
    F("value:First", "#000000"), F("value:Second", "#ffffff"), F("steps", "3"), S("space", "oklab"),
  ], { contains: ["color-mix(in oklab,", "#636363"] }),
  test("gradient-generator", "radial ellipse at a corner with a valid extra stop", [
    S("type", "radial"), S("shape", "ellipse"), S("at", "bottom right"), F("more", "#123456 75%"),
  ], { css: ["radial-gradient(ellipse at bottom right", "#123456 75%"] }),
  test("gradient-generator", "conic corner and OKLCH render a genuine CSS gradient", [
    S("type", "conic"), S("at", "top left"), S("interp", "in oklch"), C("Use colour 3", true), C("Use colour 4", true),
  ], { css: ["conic-gradient(from 135deg at top left in oklch", "#feffb7", "#58e2c2", "/* fallback */"] }),
  test("commission-calculator", "flat commission and base pay", [
    F("sale", "1000"), F("base", "100"), F("rate", "8"), S("c", "$"),
  ], stats({ Commission: "$80", "Total pay": "$180" })),
  test("commission-calculator", "marginal tier amounts and total", [
    F("sale", "1000"), F("base", "100"), S("method", "marginal"), F("tiers", "0 | 5\n500 | 10"), S("c", "$"),
  ], { stats: { Commission: "$75", "Total pay": "$175" }, rows: [["Tier starts at", "Amount at this rate", "Rate", "Commission"], ["$0", "$500", "5%", "$25"], ["$500", "$500", "10%", "$50"]] }),
  test("commission-calculator", "highest rate applies to the whole sale", [
    F("sale", "1000"), F("base", "100"), S("method", "highest"), F("tiers", "0 | 5\n500 | 10"), S("c", "$"),
  ], stats({ Commission: "$100", "Total pay": "$200" })),
  test("commission-calculator", "reject ambiguous duplicate tier thresholds", [
    S("method", "marginal"), F("tiers", "0 | 5\n500 | 8\n500 | 10"),
  ], error(/in increasing order/)),
  test("invoice-discount-late-fee", "simple late fees and annualized early discount", [
    F("amt", "1000"), F("disc", "2"), F("discountDay", "10"), F("dueDay", "30"), F("year", "360"), F("late", "1.5"), F("months", "2.5"),
  ], stats({ "Paid early": "980", "Paid late": "1,037.5", "Late fee amount": "37.5", "Days between deadlines": "20", "Annualized discount value": "36.73%" })),
  test("invoice-discount-late-fee", "same deadline is valid but annualization is inapplicable", [
    F("discountDay", "15"), F("dueDay", "15"),
  ], stats({ "Days between deadlines": "0", "Annualized discount value": "Not applicable: both deadlines are the same day." })),
  test("invoice-discount-late-fee", "reject discount deadline after net due date", [
    F("discountDay", "31"), F("dueDay", "30"),
  ], error(/discount deadline cannot be after/)),
];

const only = arg("only") ? new RegExp(arg("only")) : null;
const widths = (arg("widths", "1280,390")).split(",").map(Number);
const active = cases.filter(({ slug, name }) => !only || only.test(slug + " " + name));
assert(active.length, "No option cases matched");
const R = recorder("kit-option-workflows");
const server = await ensureServer();

async function atStage(label, run) {
  try { return await run(); }
  catch (error) { throw new Error(label + ": " + String(error?.message ?? error).split("\n")[0], { cause: error }); }
}

async function setPhoneSettings(page, ws, slug, open, initialResultRace = false) {
  const handle = ws.locator("button.tk-grab");
  await atStage("Settings handler did not hydrate", () => page.waitForFunction((slug) => {
    const root = document.querySelector('[data-kit-tool="' + slug + '"]');
    const button = root?.querySelector("button.tk-grab");
    if (!button) return false;
    const props = Object.keys(button).find((key) => key.startsWith("__reactProps"));
    return props && typeof button[props]?.onClick === "function";
  }, slug));
  const wanted = open ? "true" : "false";
  if (await handle.getAttribute("aria-expanded") !== wanted) {
    if (initialResultRace) {
      // Hold the existing initial live debounce, then let the real result
      // render between trusted pointerdown and pointerup on Settings.
      await handle.click({ trial: true });
      const { x, y, width, height } = await handle.boundingBox();
      const point = { x: x + width / 2, y: y + height / 2 };
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
      try {
        await page.evaluate(() => window.__releaseKitLiveResult());
        await ws.locator(".kw-out textarea[readonly]").first().waitFor();
        assert(await handle.evaluate((button, p) => button.contains(document.elementFromPoint(p.x, p.y)), point),
          "initial live result displaced Settings while pressed");
      } finally { await page.mouse.up(); }
    } else {
      await atStage("Settings button pointer click failed", () => handle.click());
    }
  }
  const state = open ? "open" : "shut";
  try {
    await ws.locator('aside[data-sheet="' + state + '"]').waitFor();
    assert.equal(await handle.getAttribute("aria-expanded"), wanted);
  } catch (error) {
    const aria = await handle.getAttribute("aria-expanded", { timeout: 1000 }).catch(() => null);
    const sheet = await ws.locator("aside.kw-panel").getAttribute("data-sheet", { timeout: 1000 }).catch(() => null);
    throw new Error("Settings did not reach " + state + " (aria-expanded=" + aria + ", data-sheet=" + sheet + "): " + String(error?.message ?? error).split("\n")[0], { cause: error });
  }
}

async function apply(ws, [kind, key, value]) {
  let control;
  if (kind === "text") control = ws.locator('textarea[id^="area-"]').first();
  else if (kind === "check") control = ws.getByRole("checkbox", { name: key, exact: typeof key === "string" }).first();
  else if (key.startsWith("value:")) control = ws.getByRole("textbox", { name: new RegExp(key.slice(6) + ".*value|value.*" + key.slice(6), "i") }).first();
  else control = ws.locator('#opt-' + key);
  if (!await control.isVisible() && await control.count()) {
    const details = control.locator("xpath=ancestor::details[not(@open)][1]");
    if (await details.count()) await details.locator(":scope > summary").click();
  }
  if (kind === "select") await control.selectOption(value);
  else if (kind === "check") await control.setChecked(value);
  else await control.fill(value);
}

async function observe(output) {
  return output.evaluate((el) => ({
    read: el.querySelector("textarea[readonly]")?.value,
    stats: Object.fromEntries([...el.querySelectorAll("dt")].map((term) => [term.textContent.trim(), term.nextElementSibling?.textContent.trim()])),
    rows: [...el.querySelectorAll("table tr")].map((tr) => [...tr.cells].map((td) => td.textContent.trim())),
    error: el.querySelector('[role="alert"]')?.textContent.trim(),
    pre: el.querySelector("pre")?.textContent,
    contents: [...el.querySelectorAll("textarea[readonly]")].map((tx) => tx.value).concat(el.textContent).join("\n"),
    background: el.querySelector(".checker > [style]")?.style.backgroundImage,
    previewStyle: el.querySelector(".checker > [style]")?.style.cssText,
  }));
}

function verify(actual, expected) {
  if ("read" in expected) assert.equal(actual.read, expected.read, "result text");
  if (expected.stats) for (const [label, value] of Object.entries(expected.stats)) assert.equal(actual.stats[label], value, label);
  for (const label of expected.absentStats ?? []) assert(!Object.hasOwn(actual.stats, label), label + " should not be displayed");
  if (expected.rows) assert.deepEqual(actual.rows, expected.rows, "rendered table rows");
  if (expected.error) assert.match(actual.error ?? "", expected.error, "visible tool error");
  if (expected.contains) for (const phrase of expected.contains) assert(actual.contents.includes(phrase), "output omitted " + phrase);
  if (expected.css) {
    for (const phrase of expected.css) assert(actual.pre?.includes(phrase), "copied CSS omitted " + phrase);
    if (expected.previewCss) assert(actual.previewStyle?.includes(expected.previewCss), "browser rejected generated preview CSS");
    else assert(actual.background?.includes("-gradient("), "browser rejected generated preview CSS");
  }
}

try {
  for (const engine of engines()) {
    const browser = await launch(engine);
    try {
      for (const width of widths) {
        const ctx = await browser.newContext({ viewport: { width, height: 850 }, locale: "en-US", ...(width < 768 && engine !== "firefox" ? { isMobile: true, hasTouch: true } : {}) });
        try {
          const page = await ctx.newPage();
          page.setDefaultTimeout(12000);
          if (engine === "webkit" && width < 768) await page.addInitScript(() => {
            if (!new URL(location.href).searchParams.has("qa-live-settings")) return;
            const native = window.setTimeout;
            let pending = new Set();
            window.setTimeout = function (fn, delay, ...args) {
              if (!pending || delay !== 120 || typeof fn !== "function") return native.call(this, fn, delay, ...args);
              const id = native.call(this, () => {}, 0);
              pending.add({ id, call: () => fn(...args) });
              return id;
            };
            const clear = window.clearTimeout;
            window.clearTimeout = function (id) {
              for (const item of pending ?? []) if (item.id === id) pending.delete(item);
              return clear.call(this, id);
            };
            window.__releaseKitLiveResult = () => {
              const jobs = pending;
              pending = null;
              for (const job of jobs ?? []) job.call();
            };
          });
          const errors = [];
          let previousCase = null, currentCase = null;
          page.on("pageerror", (e) => {
            errors.push(e.message);
            console.error("KIT_PAGEERROR", JSON.stringify({ engine, width, previousCase, currentCase, url: page.url(), message: e.message, stack: e.stack }));
          });
          page.on("requestfailed", (request) => {
            if (request.isNavigationRequest()) console.error("KIT_NAVFAIL", JSON.stringify({ engine, width, previousCase, currentCase, pageUrl: page.url(), requestUrl: request.url(), failure: request.failure() }));
          });
          for (const { slug, name, actions, expected } of active) await R.test(engine, width + ": " + slug + " " + name, async () => {
            previousCase = currentCase;
            currentCase = { slug, name };
            errors.length = 0;
            // Keep the browser cache, but do not leak a prior witness’s settings.
            await page.evaluate(() => { try { localStorage.clear(); } catch {} });
            const initialResultRace = engine === "webkit" && width < 768 && slug === "find-replace" && name.startsWith("named groups");
            const nav = await page.goto(base + "/en/" + slug + (initialResultRace ? "?qa-live-settings" : ""), { waitUntil: "domcontentloaded", timeout: 45000 });
            assert.equal(nav.status(), 200);
            const ws = page.locator('[data-kit-tool="' + slug + '"]').first();
            // The exported markup is visible before React attaches change/click
            // handlers. Wait for a real workspace control before acting on it.
            await atStage("Workspace did not become visible", () => ws.waitFor());
            if (width < 768) await setPhoneSettings(page, ws, slug, true, initialResultRace);
            else await atStage("Workspace controls did not hydrate", () => page.waitForFunction((slug) => {
              const root = document.querySelector('[data-kit-tool="' + slug + '"]');
              return [...(root?.querySelectorAll("input,select,textarea,button") ?? [])].some(
                (el) => Object.keys(el).some((key) => key.startsWith("__reactProps")),
              );
            }, slug));
            // Each field change uses the real control and triggers the production tool.
            for (const action of actions) await apply(ws, action);
            const generate = ws.locator("[data-kit-run]");
            if (await generate.count()) await generate.click();
            const output = ws.locator("section.kw-out");
            let mismatch;
            for (let attempt = 0; attempt < 24; attempt++) {
              try { verify(await observe(output), expected); mismatch = null; break; }
              catch (e) { mismatch = e; await new Promise((r) => setTimeout(r, 200)); }
            }
            if (mismatch) throw mismatch;
            if (expected.download) {
              if (width < 768) await setPhoneSettings(page, ws, slug, false);
              const downloadButton = output.getByRole("button", { name: "Save", exact: true }).last();
              await downloadButton.scrollIntoViewIfNeeded();
              const [download] = await Promise.all([page.waitForEvent("download", { timeout: 12000 }), downloadButton.click()]);
              assert.equal(download.suggestedFilename(), expected.download.name);
              assert.equal(readFileSync(await download.path(), "utf8").replace(/\r\n/g, "\n"), expected.download.body);
            }
            assert.deepEqual(errors, []);
            const optionKeys = actions.filter(([kind]) => kind !== "text")
              .map(([kind, key]) => kind === "check" ? toggleKeys[key.source ?? key] : colorKeys[key] ?? key);
            assert(optionKeys.every(Boolean), "missing option key in coverage record");
            return { ok: true, slug, viewport: width < 768 ? "phone" : "desktop", optionKeys: [...new Set(optionKeys)], detail: "independent expected output matched" };
          });
        } finally { await ctx.close(); }
      }
    } finally { await browser.close(); }
  }
} finally { server?.kill(); }
process.exitCode = R.finish() ? 1 : 0;
