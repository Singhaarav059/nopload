// Exact source tokens and downloaded bytes through the real workspace.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { base, engines, ensureServer, launch, recorder } from "./lib/common.mjs";

const server = await ensureServer();
const R = recorder("json-sort-keys");
const input = '{"item2":{"b":-0,"a":1E+400},"item10":[9007199254740995,9007199254740993],"dupe":7,"\\u0064upe":8,"mixed":[{"item2":2,"item10":10},"item2","item10"]}';
const cases = [
  { order: "asc", nested: false, arrays: true, indent: "2", rows: [
    "{", '  "dupe": 7,', '  "\\u0064upe": 8,', '  "item10": [', '    9007199254740993,', '    9007199254740995', '  ],',
    '  "item2": {', '    "b": -0,', '    "a": 1E+400', '  },',
    '  "mixed": [', '    {', '      "item2": 2,', '      "item10": 10', '    },', '    "item2",', '    "item10"', '  ]', '}',
  ] },
  { order: "desc", nested: true, arrays: false, indent: "4", rows: [
    "{", '  "mixed": [', '    {', '      "item2": 2,', '      "item10": 10', '    },', '    "item2",', '    "item10"', '  ],',
    '  "item2": {', '    "b": -0,', '    "a": 1E+400', '  },',
    '  "item10": [', '    9007199254740995,', '    9007199254740993', '  ],', '  "dupe": 7,', '  "\\u0064upe": 8', '}',
  ] },
  { order: "natural", nested: true, arrays: true, indent: "tab", rows: [
    "{", '  "dupe": 7,', '  "\\u0064upe": 8,',
    '  "item2": {', '    "a": 1E+400,', '    "b": -0', '  },',
    '  "item10": [', '    9007199254740993,', '    9007199254740995', '  ],',
    '  "mixed": [', '    {', '      "item2": 2,', '      "item10": 10', '    },', '    "item2",', '    "item10"', '  ]', '}',
  ] },
];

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
        const checkOption = async (ws, name, target) => {
          const checkbox = ws.getByRole("checkbox", { name });
          if (mobile) { if ((await checkbox.isChecked()) !== target) await checkbox.tap(); }
          else await checkbox.setChecked(target);
          assert.equal(await checkbox.isChecked(), target);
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
        for (const sample of cases) {
          await run("json-sort-keys", "sort " + sample.order + " / indent " + sample.indent, ["order","deep","arrays","ind"], async () => {
            const ws = await open("json-sort-keys");
            await ws.locator("#opt-order").selectOption(sample.order);
            await checkOption(ws, "Nested objects too", sample.nested);
            await checkOption(ws, "Also sort arrays of plain values", sample.arrays);
            await ws.locator("#opt-ind").selectOption(sample.indent);
            await setInput(ws, input);
            const unit = sample.indent === "tab" ? "\t" : " ".repeat(Number(sample.indent));
            const expected = sample.rows.map((line) => line.replace(/^(?: {2})+/, (s) => unit.repeat(s.length / 2))).join("\n");
            return readOutput("json-sort-keys", ws, expected, "sorted.json");
          });
        }
        await ctx.close();
      }
    } finally { await browser.close(); }
  }
} finally { server?.kill(); }
process.exitCode = R.finish() ? 1 : 0;
