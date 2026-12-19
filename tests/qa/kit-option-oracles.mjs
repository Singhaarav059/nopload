// User-facing option changes, asserted against independent known answers.
// BASE_URL=... node tests/qa/kit-option-oracles.mjs --browsers chromium,webkit
// These assertions demonstrate the named cases, never the whole option plan.
import assert from "node:assert/strict";
import pw from "playwright-core";
import { base, engines, ensureServer, launch, recorder, arg } from "./lib/common.mjs";

const R = recorder("kit-option-oracles");
const only = arg("only") ? new RegExp(arg("only")) : null;
const server = await ensureServer();
const caseModes = [
  ["upper", "CAFÉ AND NASA"], ["lower", "café and nasa"], ["title", "Café and NASA"],
  ["sentence", "Café and nasa"], ["camel", "cafeAndNASA"], ["pascal", "CafeAndNASA"],
  ["snake", "cafe_and_nasa"], ["kebab", "cafe-and-nasa"], ["constant", "CAFE_AND_NASA"],
  ["dot", "cafe.and.nasa"], ["path", "cafe/and/nasa"], ["train", "Cafe-And-NASA"],
  ["alternating", "cAfÉ AnD NaSa"], ["inverse", "CAFÉ AND nasa"],
];
// Units/known values selected to exercise each conditional group, including
// conversions which multiply, change offset or use a non-decimal ratio.
const unitModes = [
  ["length", "cm", "in", 2.54, 1], ["weight", "kg", "g", 2.5, 2500],
  ["temp", "c", "f", 100, 212], ["speed", "m/s", "km/h", 10, 36],
  ["area", "m2", "cm2", 1, 10000], ["volume", "l", "ml", 2, 2000],
  ["data", "GiB", "MiB", 2, 2048], ["time", "h", "min", 2, 120],
  ["pressure", "bar", "kpa", 2, 200], ["energy", "kcal", "kj", 10, 41.84],
  ["power", "kw", "w", 2, 2000], ["fuel", "mpg", "kml", 10, 4.251437],
  ["angle", "turn", "deg", 0.5, 180],
];

try {
  for (const engine of engines()) {
    const browser = process.env.QA_PROXY && engine === "chromium"
      ? await pw.chromium.launch({ executablePath: process.env.CHROME_PATH, proxy: { server: process.env.QA_PROXY } })
      : await launch(engine);
    try {
      for (const viewport of [{ width: 1280, height: 850 }, { width: 390, height: 844 }]) {
        const ctx = await browser.newContext({
          viewport,
          ...(process.env.QA_PROXY ? { ignoreHTTPSErrors: true } : {}),
        });
        const page = await ctx.newPage();
        page.setDefaultTimeout(12000);
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        const run = async (slug, name, fn) => {
          if (!only || only.test(name)) await R.test(engine, `${viewport.width}: ${name}`, async () => ({ ok: true, slug, viewport: viewport.width < 768 ? "phone" : "desktop", detail: await fn() }));
        };
        async function open(slug) {
          errors.length = 0;
          const nav = await page.goto(`${base}/en/${slug}`, { waitUntil: "domcontentloaded", timeout: 45000 });
          assert.equal(nav.status(), 200);
          const ws = page.locator(`[data-kit-tool="${slug}"]`).first();
          await ws.waitFor();
          if (viewport.width < 768) {
            const sheet = ws.locator("button.tk-grab");
            await sheet.waitFor();
            if (await sheet.getAttribute("aria-expanded") !== "true") await sheet.click();
            await ws.locator('aside[data-sheet="open"]').waitFor();
          }
          return ws;
        }
        async function outputIs(slug, expected) {
          const section = page.locator(`[data-kit-tool="${slug}"] section.kw-out`);
          try {
            await page.waitForFunction(([slug, output]) => {
              const panel = document.querySelector(`[data-kit-tool="${slug}"] section.kw-out`);
              return panel?.getAttribute("aria-busy") !== "true" && panel?.querySelector("textarea")?.value === output;
            }, [slug, expected], { timeout: 6000 });
          } catch {
            const actual = await section.locator("textarea").first().inputValue({ timeout: 1000 }).catch(() => null);
            assert.fail(`expected ${JSON.stringify(expected)}; got ${JSON.stringify(actual)}`);
          }
        }
        let ws;
        // One actual UI run per mode and nested choice. Check each separately so a
        // regression in the first mode doesn't hide all the others.
        if (!only || caseModes.some(([mode]) => only.test(`case converter ${mode}`)) || only.test("case converter accent toggle") || only.test("case converter title styles and acronym toggle")) {
          ws = await open("case-converter");
          await ws.locator("textarea:not([readonly])").first().fill("café and NASA");
          for (const [mode, result] of caseModes) {
            await run("case-converter", `case converter ${mode}`, async () => {
              await ws.locator("#opt-kind").selectOption(mode);
              await outputIs("case-converter", result);
              assert.deepEqual(errors, []);
              return JSON.stringify(result);
            });
          }
          await run("case-converter", "case converter accent toggle", async () => {
            await ws.locator("#opt-kind").selectOption("snake");
            await ws.getByRole("checkbox", { name: /Remove accents/ }).uncheck();
            await outputIs("case-converter", "café_and_nasa");
            await ws.getByRole("checkbox", { name: /Remove accents/ }).check();
            await outputIs("case-converter", "cafe_and_nasa");
            return "accent toggle changes code output, not prose";
          });
          await run("case-converter", "case converter title styles and acronym toggle", async () => {
            await ws.locator("#opt-kind").selectOption("title");
            const check = ws.getByRole("checkbox", { name: /Keep acronyms/ });
            await check.uncheck();
            for (const [style, wanted] of [["smart", "Café and Nasa"], ["all", "Café And Nasa"], ["first", "Café and nasa"]]) {
              await ws.locator("#opt-title").selectOption(style);
              await outputIs("case-converter", wanted);
            }
            await check.check();
            await outputIs("case-converter", "Café and NASA");
            return "smart/all/first and acronym toggle all change output";
          });
        }
        if (!only || unitModes.some(([mode]) => only.test(`unit converter ${mode}`))) {
          ws = await open("unit-converter");
          for (const [mode, from, to, input, result] of unitModes) {
            await run("unit-converter", `unit converter ${mode}`, async () => {
              await ws.locator("#opt-kind").selectOption(mode);
              await ws.locator(`#opt-f_${mode}`).selectOption(from);
              await ws.locator(`#opt-t_${mode}`).selectOption(to);
              await ws.locator("#opt-v").fill(String(input));
              await page.waitForFunction(([value, target]) => {
                const d = document.querySelector('[data-kit-tool="unit-converter"] section.kw-out dl dd');
                const t = d?.textContent?.trim().replace(/,/g, "") ?? "";
                return t.endsWith(target) && Math.abs(parseFloat(t) - value) < Math.max(0.00001, Math.abs(value) * 0.000001);
              }, [result, to === "f" ? "°F" : ` ${to}`], { timeout: 6000 });
              assert.deepEqual(errors, []);
              return `${input} ${from} = ${result} ${to}`;
            });
          }
        }
        await run("timezone-converter", "timezone converter default", async () => {
          ws = await open("timezone-converter");
          const tz = await ws.locator("#opt-tz").inputValue();
          assert.equal(tz, "Asia/Kolkata", `dropdown uses ${JSON.stringify(tz)}, while results use Asia/Kolkata`);
          await ws.locator("#opt-at").fill("2026-12-15T15:30");
          await page.waitForFunction(() => [...document.querySelectorAll('[data-kit-tool="timezone-converter"] section.kw-out tbody tr')].some((r) => r.cells[0]?.textContent === "UTC" && /10:00/.test(r.cells[1]?.textContent ?? "")), undefined, { timeout: 6000 });
          assert.deepEqual(errors, []);
          return "15:30 Kolkata gives 10:00 UTC";
        });
        await ctx.close();
      }
    } finally { await browser.close(); }
  }
} finally { if (server) server.kill(); }
const failures = R.finish();
process.exitCode = failures || !R.results.length ? 1 : 0;
