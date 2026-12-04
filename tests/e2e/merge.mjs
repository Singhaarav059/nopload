// Merge and Split PDF in real browsers: a file turned on its Merge card comes
// out turned (and only that file), the sort button goes A–Z, then Z–A, and
// Split draws its pages in one box per file it will make, as the options change.
//
//   npm run build:static
//   node scripts/serve-static.mjs out 3202 &
//   node tests/e2e/merge.mjs [chromium] [firefox] [webkit]
//
// BASE_URL and CHROME_PATH work as in tests/e2e.mjs.
import pw from "playwright-core";
import { PDFDocument } from "pdf-lib";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const base = process.env.BASE_URL ?? "http://localhost:3202";
const fixtures = join(dirname(fileURLToPath(import.meta.url)), "../fixtures");
const downloads = mkdtempSync(join(tmpdir(), "e2e-merge-"));
const engines = process.argv.slice(2).length ? process.argv.slice(2) : ["chromium", "firefox", "webkit"];
const results = [];

// A 12-page PDF for Split.
const twelve = join(downloads, "twelve.pdf");
{
  const doc = await PDFDocument.create();
  for (let i = 0; i < 12; i++) doc.addPage([300, 420]);
  writeFileSync(twelve, await doc.save());
}

for (const name of engines) {
  let browser;
  try {
    browser = await pw[name].launch(name === "chromium" && process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  } catch (e) {
    results.push({ browser: name, label: "launch", ok: false, detail: e.message.split("\n")[0] });
    continue;
  }
  const ctx = await browser.newContext({ acceptDownloads: true, locale: "en-US", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const test = async (label, fn) => {
    try {
      results.push({ browser: name, label, ok: true, detail: await fn() });
    } catch (e) {
      results.push({ browser: name, label, ok: false, detail: e.message.split("\n")[0].slice(0, 200) });
    }
  };
  const names = () => page.locator("main ul li p[title]").evaluateAll((ps) => ps.map((p) => p.title));

  const ready = async () => {
    await page.goto(base + "/en/merge-pdf", { waitUntil: "load" });
    await page.waitForFunction(() => {
      const live = (el) => !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
      return live(document.querySelector("input[type=file]")) && [...document.querySelectorAll("button")].some(live);
    }, null, { timeout: 20000 });
    // report.pdf (3 pages) then statement.pdf (2 pages).
    await page.locator("input[type=file]:not([webkitdirectory])").first().setInputFiles([join(fixtures, "statement.pdf"), join(fixtures, "report.pdf")]);
    await page.waitForFunction(() => document.querySelectorAll("main ul li p[title]").length === 2, null, { timeout: 30000 });
  };

  await test("sort: A–Z, then the same button gives Z–A", async () => {
    await ready();
    await page.getByRole("button", { name: "Sort A–Z" }).click();
    const az = await names();
    if (az.join() !== "report.pdf,statement.pdf") throw new Error(`A–Z gave ${az}`);
    await page.getByRole("button", { name: "Sort Z–A" }).click();
    const za = await names();
    if (za.join() !== "statement.pdf,report.pdf") throw new Error(`Z–A gave ${za}`);
    await page.getByRole("button", { name: "Sort A–Z" }).waitFor({ timeout: 5000 });
    return "A–Z, Z–A, and back to offering A–Z";
  });

  await test("rotate one file: only its pages come out turned", async () => {
    await ready();
    await page.getByRole("button", { name: "Sort A–Z" }).click();
    // Turn statement.pdf (second) twice: 180°.
    const turn = page.getByRole("button", { name: "Rotate right statement.pdf" });
    await turn.click();
    await turn.click();
    const shown = await page.locator("main li", { has: turn }).evaluate((li) => li.querySelector("[style*=rotate]")?.style.transform ?? "");
    if (!/rotate\(180deg\)/.test(shown)) throw new Error(`card shows "${shown}"`);
    await page.getByRole("button", { name: "Merge PDFs" }).last().click();
    const [dl] = await Promise.all([
      page.waitForEvent("download", { timeout: 60000 }),
      page.getByRole("button", { name: /^Download/ }).first().click({ timeout: 60000 }),
    ]);
    const path = join(downloads, `${name}-${dl.suggestedFilename()}`);
    await dl.saveAs(path);
    const angles = (await PDFDocument.load(readFileSync(path))).getPages().map((p) => p.getRotation().angle);
    if (angles.join() !== "0,0,0,180,180") throw new Error(`angles ${angles}`);
    return `pages turned ${angles.join(" ")}`;
  });

  await test("split: the preview draws one box per file, and follows the options", async () => {
    await page.goto(base + "/en/split-pdf", { waitUntil: "load" });
    await page.waitForFunction(() => Object.keys(document.querySelector("input[type=file]") ?? {}).some((k) => k.startsWith("__reactProps")), null, { timeout: 20000 });
    await page.locator("input[type=file]:not([webkitdirectory])").first().setInputFiles(twelve);
    const parts = () => page.locator("[data-split-part]").evaluateAll((ls) => ls.map((l) => l.querySelector("p span:last-child").textContent));
    await page.waitForFunction(() => document.querySelectorAll("[data-split-part]").length === 2, null, { timeout: 20000 });
    const halves = (await parts()).join(" ");
    if (halves !== "1-6 7-12") throw new Error(`halves: ${halves}`);
    await page.getByLabel("Split by").selectOption("every");
    await page.waitForFunction(() => document.querySelectorAll("[data-split-part]").length > 2, null, { timeout: 10000 });
    const every = await parts();
    await page.getByLabel("Split by").selectOption("oddeven");
    await page.waitForFunction(() => document.querySelectorAll("[data-split-part]").length === 2, null, { timeout: 10000 });
    const oe = (await parts()).join(" | ");
    if (!/^1, 3, …, 11 \| 2, 4, …, 12$/.test(oe)) throw new Error(`odd/even: ${oe}`);
    await page.getByLabel("Split by").selectOption("size");
    await page.waitForFunction(() => !document.querySelector("[data-split-preview]"), null, { timeout: 10000 });
    return `halves, ${every.length} fixed-count parts, odd/even, none by size`;
  });

  await browser.close();
}

for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.browser.padEnd(9)} ${r.label.padEnd(46)} ${r.detail}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
