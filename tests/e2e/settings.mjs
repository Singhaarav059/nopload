// Tools remember their settings on this device, Reset forgets them, results can
// download by themselves, and an empty tool page offers our own sample file.
//
//   npm run build:static
//   node scripts/serve-static.mjs out 3202 &
//   node tests/e2e/settings.mjs [chromium]
//
// BASE_URL and CHROME_PATH work as in tests/e2e.mjs.
import pw from "playwright-core";

const base = process.env.BASE_URL ?? "http://localhost:3202";
const engines = process.argv.slice(2).length ? process.argv.slice(2) : ["chromium"];
const results = [];

for (const name of engines) {
  const browser = await pw[name].launch(name === "chromium" && process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const ctx = await browser.newContext({ acceptDownloads: true, locale: "en-US", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  const test = async (label, fn) => {
    try { results.push({ browser: name, label, ok: true, detail: (await fn()) ?? "" }); }
    catch (e) { results.push({ browser: name, label, ok: false, detail: e.message.split("\n")[0].slice(0, 200) }); }
  };
  const open = async (path) => {
    await page.goto(base + path, { waitUntil: "load" });
    await page.waitForFunction(() => {
      const live = (el) => !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
      return [...document.querySelectorAll("button")].some(live);
    }, null, { timeout: 20000 });
  };
  const stored = (k) => page.evaluate((k) => localStorage.getItem(k), k);
  const must = (cond, msg) => { if (!cond) throw new Error(msg); };

  await open("/en");
  await page.evaluate(() => localStorage.clear());

  await test("sample file opens the tool with a real PDF", async () => {
    await open("/en/rotate-pdf");
    await page.locator("[data-try-sample]").click();
    await page.waitForFunction(() => [...document.querySelectorAll("main ul li img")].filter((i) => i.naturalWidth > 0).length === 3, null, { timeout: 30000 });
    return "3 pages";
  });

  await test("a changed setting is kept and comes back", async () => {
    await page.getByLabel("Rotate all by", { exact: true }).selectOption("180");
    await page.locator("[data-saved-settings]").first().waitFor();
    must((await stored("allkit:settings:rotate")) === '{"angle":"180"}', `stored ${await stored("allkit:settings:rotate")}`);
    await open("/en/rotate-pdf");
    await page.locator("[data-try-sample]").click();
    await page.locator("[data-saved-settings]").first().waitFor();
    const v = await page.getByLabel("Rotate all by", { exact: true }).inputValue();
    must(v === "180", `angle after reload ${v}`);
    return "180 after reload";
  });

  await test("Reset forgets the kept settings", async () => {
    await page.locator("[data-saved-settings] button").first().click();
    await page.locator("[data-saved-settings]").first().waitFor({ state: "detached" });
    const v = await page.getByLabel("Rotate all by", { exact: true }).inputValue();
    must(v === "90", `angle after reset ${v}`);
    must((await stored("allkit:settings:rotate")) === null, "still stored");
    return "90, nothing stored";
  });

  await test("a tool that needs two files gets the sample twice", async () => {
    await open("/en/merge-pdf");
    await page.locator("[data-try-sample]").click();
    await page.getByText("sample-2.pdf").first().waitFor();
    return "sample-1 + sample-2";
  });

  await test("no sample where the input must be special", async () => {
    await open("/en/unlock-pdf");
    await page.locator("[data-dropzone], input[type=file]").first().waitFor({ state: "attached" });
    must((await page.locator("[data-try-sample]").count()) === 0, "unlock offers a sample");
    await open("/en/jpg-to-pdf");
    must((await page.locator("[data-try-sample]").count()) === 1, "jpg to pdf has no sample");
    return "unlock none, jpg-to-pdf one";
  });

  await test("several results download as a zip once switched on", async () => {
    await open("/en/split-pdf");
    await page.locator("[data-try-sample]").click();
    await page.getByRole("button", { name: "Split PDF", exact: true }).first().click();
    const box = page.locator("[data-auto-download]");
    await box.waitFor({ timeout: 60000 });
    must(!(await box.isChecked()), "on by default");
    await box.check();
    must((await stored("allkit:autodownload")) === "1", "not stored");
    await open("/en/split-pdf");
    await page.locator("[data-try-sample]").click();
    const dl = page.waitForEvent("download", { timeout: 60000 });
    await page.getByRole("button", { name: "Split PDF", exact: true }).first().click();
    const got = await dl;
    await page.locator("[data-auto-downloaded]").waitFor();
    await page.locator("[data-auto-download]").uncheck();
    must((await stored("allkit:autodownload")) === null, "still on");
    must(got.suggestedFilename().endsWith(".zip"), got.suggestedFilename());
    return got.suggestedFilename();
  });

  await test("a single result still downloads by itself, once", async () => {
    await open("/en/add-page-numbers");
    await page.locator("[data-try-sample]").click();
    let n = 0;
    const count = () => { n++; };
    page.on("download", count);
    await page.getByRole("button", { name: "Add page numbers", exact: true }).first().click();
    await page.getByRole("button", { name: "Download", exact: true }).first().waitFor({ timeout: 60000 });
    await page.waitForTimeout(1500);
    page.off("download", count);
    must(n === 1, `${n} downloads`);
    must((await page.locator("[data-auto-download]").count()) === 0, "checkbox shown for one file");
    return "1 download";
  });

  await test("a kit tool keeps its settings too", async () => {
    await open("/en/json-formatter");
    const sw = page.getByRole("checkbox").or(page.getByRole("switch")).first();
    const was = await sw.isChecked();
    await sw.click();
    await page.waitForFunction(() => !!localStorage.getItem("allkit:settings:kit:json-formatter"));
    await open("/en/json-formatter");
    await page.waitForTimeout(300);
    const now = await page.getByRole("checkbox").or(page.getByRole("switch")).first().isChecked();
    must(now === !was, `after reload ${now}`);
    return await stored("allkit:settings:kit:json-formatter");
  });

  await browser.close();
}

for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.browser.padEnd(9)} ${r.label.padEnd(50)} ${r.detail}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
