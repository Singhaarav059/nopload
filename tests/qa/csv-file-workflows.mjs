// BASE_URL=https://<preview> node tests/qa/csv-file-workflows.mjs chromium webkit
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import pw from "playwright-core";

const base = process.env.BASE_URL ?? "http://localhost:3202";
const fixture = (name, data) => ({ name, mimeType: "text/csv", buffer: Buffer.from(data) });
const download = async (page, button) => {
  const [file] = await Promise.all([page.waitForEvent("download"), button.tap()]);
  return [file.suggestedFilename(), (await readFile(await file.path(), "utf8")).replace(/\r\n/g, "\n")];
};
async function merge(page) {
  const slug = "csv-merge-files", ws = page.locator(`[data-kit-tool="${slug}"]`);
  const response = await page.goto(base + "/en/" + slug);
  assert.equal(response.status(), 200);
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-kit-tool="csv-merge-files"] button.tk-grab');
    return el && Object.keys(el).some((key) => key.startsWith("__reactProps") && typeof el[key]?.onClick === "function");
  });
  await ws.locator('input[type=file]:not([webkitdirectory])').first().setInputFiles([
    fixture("one.csv", "id,amount\nA,3\nB,7"),
    fixture("two.csv", "person,code\nA,blue\nC,red"),
  ]);
  const toggle = ws.locator(".tk-grab");
  await toggle.tap();
  await ws.locator('aside[data-sheet="open"]').waitFor();
  await ws.locator("#opt-mode").selectOption("join");
  await ws.locator("#opt-key").fill("id");
  await ws.locator("#opt-key2").fill("1");
  const run = ws.locator("[data-kit-run]");
  if (await run.count()) await run.click();
  await page.waitForFunction(() => [...document.querySelectorAll(".kw-out textarea")].some((el) => el.value.includes("A,3,blue")));
  await toggle.tap();
  await ws.locator('aside[data-sheet="shut"]').waitFor();
  assert.deepEqual(await download(page, ws.locator(".kw-out").getByRole("button", { name: "Save", exact: true }).first()),
    ["joined.csv", "id,amount,code\nA,3,blue\nB,7,"]);
  await toggle.tap();
  await ws.locator('aside[data-sheet="open"]').waitFor();
  await ws.locator("#opt-key2").fill("99");
  if (await run.count()) await run.click();
  const alert = ws.locator(".kw-out [role=alert]");
  assert.match(await alert.innerText(), /No key column in two\.csv.*Columns: person, code/);
  assert.equal(await ws.locator(".kw-out textarea").count(), 0, "wrong-key output should not be downloadable");
}

async function studio(page) {
  const response = await page.goto(base + "/en/csv-studio");
  assert.equal(response.status(), 200);
  const ws = page.locator('[data-kit-tool="csv-studio"]'), picker = ws.locator("input[type=file]").first();
  const filter = ws.getByLabel("Filter column");
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-kit-tool="csv-studio"] input[type=file]');
    return el && Object.keys(el).some((k) => k.startsWith("__reactProps") && typeof el[k]?.onChange === "function");
  });
  const save = () => download(page, ws.getByRole("button", { name: "TSV", exact: true }));
  await picker.setInputFiles(fixture("one.csv", "Item,Qty\nAlpha,20\nBeta,3"));
  await ws.locator("tbody").getByText("Alpha", { exact: true }).waitFor();
  await filter.selectOption("1");
  await ws.getByPlaceholder("e.g. > 1000000").fill("> 10");
  await ws.getByText("Export (filtered rows)", { exact: true }).waitFor();
  const cell = ws.locator("tbody tr").first().locator("td").nth(1);
  await cell.press("Enter");
  await cell.locator("input").fill("Edited");
  await cell.locator("input").press("Enter");
  assert.deepEqual(await save(), ["one.tsv", "Item\tQty\nEdited\t20"]);
  await picker.setInputFiles(fixture("two.csv", "Label,Count\nNew,2\nFresh,4"));
  await filter.locator("option").filter({ hasText: "Count" }).waitFor({ state: "attached" });
  assert.equal(await filter.inputValue(), "-1", "import must not reuse the prior file's column filter");
  assert.deepEqual(await save(), ["two.tsv", "Label\tCount\nNew\t2\nFresh\t4"]);
}

const browsers = process.argv.slice(2);
for (const engine of browsers.length ? browsers : ["chromium", "webkit"]) {
  const executablePath = engine === "webkit" ? process.env.WEBKIT_PATH : process.env.CHROME_PATH;
  const browser = await pw[engine].launch({ executablePath });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 850 }, isMobile: true, hasTouch: true, acceptDownloads: true });
    const checks = [["Merge CSV", merge], ["CSV Studio", studio]];
    for (const [label, check] of checks) {
      try {
        await check(page);
        console.log("PASS", engine, label);
      } catch (error) {
        console.error("FAIL", engine, label, error);
        process.exitCode = 1;
      }
    }
  } finally { await browser.close(); }
}
