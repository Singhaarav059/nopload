// Exact source tokens and downloaded bytes through the real workspace.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { base, engines, ensureServer, launch, recorder } from "./lib/common.mjs";

const server = await ensureServer();
const R = recorder("json-format");
const input = '{"z": -0,"10":9007199254740993,"2":1e+400,"id":1,"id":2,"s":"é \\u0061","a":[0.12345678901234567890,null],"n":null}';
const compact = '{"z":-0,"10":9007199254740993,"2":1e+400,"id":1,"id":2,"s":"é \\u0061","a":[0.12345678901234567890,null],"n":null}';
const sorted = '{"10":9007199254740993,"2":1e+400,"a":[0.12345678901234567890,null],"id":1,"id":2,"s":"\\u00e9 \\u0061","z":-0}';
const pretty = '{\n\t"10": 9007199254740993,\n\t"2": 1e+400,\n\t"a": [\n\t\t0.12345678901234567890,\n\t\tnull\n\t],\n\t"id": 1,\n\t"id": 2,\n\t"n": null,\n\t"s": "\\u00e9 \\u0061",\n\t"z": -0\n}';

try {
  for (const engine of engines()) {
    const browser = await launch(engine);
    try {
      for (const viewport of [{width: 1200, height: 850}, {width: 390, height: 844}]) {
        const ctx = await browser.newContext({ viewport, acceptDownloads: true, ...(viewport.width < 500 ? { isMobile: engine !== "firefox", hasTouch: true } : {}) });
        const page = await ctx.newPage();
        page.setDefaultTimeout(15000);
        const mobile = viewport.width < 500;
        const run = (slug, name, optionKeys, fn) => R.test(engine, viewport.width + ": " + name, async () =>
          ({ ok: true, slug, optionKeys, viewport: mobile ? "phone" : "desktop", detail: await fn() }));
        const open = async (slug, settings = true) => {
          const res = await page.goto(base + "/en/" + slug, { waitUntil: "domcontentloaded" });
          assert.equal(res.status(), 200);
          const ws = page.locator('[data-kit-tool="' + slug + '"]').first();
          await ws.waitFor();
          await page.waitForFunction((s) => {
            const input = document.querySelector('[data-kit-tool="' + s + '"] textarea:not([readonly])');
            return input && Object.keys(input).some((key) => key.startsWith("__reactProps"));
          }, slug);
          if (mobile && settings) {
            const handle = ws.locator("button.tk-grab");
            if (await handle.getAttribute("aria-expanded") !== "true") await handle.tap();
            await ws.locator('aside[data-sheet="open"]').waitFor();
          }
          return ws;
        };
        const checkOption = async (ws, name) => {
          const checkbox = ws.getByRole("checkbox", { name });
          if (mobile) { if (!(await checkbox.isChecked())) await checkbox.tap(); }
          else await checkbox.check();
          assert.equal(await checkbox.isChecked(), true);
        };
        const setInput = async (ws, text) => {
          if (mobile) {
            const handle = ws.locator("button.tk-grab");
            if (await handle.getAttribute("aria-expanded") === "true") await handle.tap();
          }
          await ws.locator("textarea:not([readonly])").first().fill(text);
        };
        const readOutput = async (slug, ws, text, name) => {
          await page.waitForFunction(([s, expected]) => {
            const panel = document.querySelector('[data-kit-tool="' + s + '"] section.kw-out');
            return panel?.getAttribute("aria-busy") !== "true" && panel?.querySelector("textarea[readonly]")?.value === expected;
          }, [slug, text]);
          const save = ws.locator("section.kw-out").getByRole("button", { name: "Save", exact: true });
          const [file] = await Promise.all([page.waitForEvent("download"), mobile ? save.tap() : save.click()]);
          assert.equal(file.suggestedFilename(), name);
          assert.equal(readFileSync(await file.path(), "utf8"), text);
          return name + " matches displayed output byte for byte";
        };
        await run("json-formatter", "format, sort and ASCII", ["ind","sort","ascii"], async () => {
          const ws = await open("json-formatter");
          await ws.locator("#opt-ind").selectOption("t");
          await checkOption(ws, "Sort keys A to Z");
          await checkOption(ws, /Escape non-English/);
          await setInput(ws, input);
          return readOutput("json-formatter", ws, pretty, "data.json");
        });
        await run("json-formatter", "strict invalid input has no downloadable output", [], async () => {
          const ws = await open("json-formatter", false);
          await setInput(ws, '{\n"x":1,\n}');
          const result = ws.locator("section.kw-out");
          await page.waitForFunction(() => {
            const out = document.querySelector('[data-kit-tool="json-formatter"] section.kw-out');
            return out?.getAttribute("aria-busy") !== "true" && /isn.t valid JSON|line 3|position|unexpected|expected/i.test(out?.textContent ?? "");
          });
          assert.equal(await result.getByRole("button", {name:"Save",exact:true}).count(), 0);
          return "syntax error shown, no Save button";
        });
        await run("json-studio", "minified studio", ["view"], async () => {
          const ws = await open("json-studio");
          await ws.locator("#opt-view").selectOption("min");
          await setInput(ws, input);
          return readOutput("json-studio", ws, compact, "data.json");
        });
        await run("json-minifier", "minify, sort, escape, and drop null members", ["sort","nulls","escape"], async () => {
          const ws = await open("json-minifier");
          for (const name of [/Sort keys A to Z/, /Drop null values/, /Escape non-ASCII/]) await checkOption(ws, name);
          await setInput(ws, input);
          return readOutput("json-minifier", ws, sorted, "data.min.json");
        });
        await run("json-formatter-dev", "beautify relaxed input", ["lenient","ind"], async () => {
          const ws = await open("json-formatter-dev");
          await ws.locator("#opt-ind").selectOption("2");
          await checkOption(ws, /Accept comments/);
          await setInput(ws, "{/*x*/ i:9007199254740993, z:-0, text:'it\\'s fine', x:\"',}'\",}");
          return readOutput("json-formatter-dev", ws, "{\n  \"i\": 9007199254740993,\n  \"z\": -0,\n  \"text\": \"it's fine\",\n  \"x\": \"',}'\"\n}", "data.json");
        });
        await ctx.close();
      }
    } finally { await browser.close(); }
  }
} finally { server?.kill(); }
process.exitCode = R.finish() ? 1 : 0;
