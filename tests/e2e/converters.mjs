// One converter per family (Convert Images, Convert Data, Convert Text & Codes,
// Convert Text Formats, Convert Audio & Video): a From → To bar above the
// work, a swap button, and the old one-pair pages (json-to-csv, jpg-to-png…)
// kept as pages that open the converter preset to their pair, with links to
// the converter and its other pairs. Excel in and out, a picture converted,
// and the bar at phone width.
//
//   node tests/e2e/converters.mjs [chromium] [firefox] [webkit]
import JSZip from "jszip";
import { open, pick, suite } from "./kit.mjs";

const result = (page) => page.getByRole("textbox", { name: "Result", exact: true });
const input = (page) => page.getByLabel("Input", { exact: true });
// The bar's two selects (each label wraps its select, so the name carries the value too).
const sides = (bar) => [bar.locator("select").nth(0), bar.locator("select").nth(1)];
const until = async (page, fn, what) => {
  for (let i = 0; i < 100; i++) { const v = await fn(); if (v) return v; await page.waitForTimeout(100); }
  throw new Error(`timed out: ${what}`);
};

await suite(async ({ browser, test }) => {
  const ctx = await browser.newContext({ locale: "en-US", acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);

  await test("Convert Data: CSV → JSON live, swap, then JSON → CSV", async () => {
    await open(page, "/en/data-converter");
    const bar = page.locator("[data-kit-convert]");
    await bar.waitFor();
    const [from, to] = sides(bar);
    const swap = bar.getByRole("button", { name: "Swap" });
    if (!(await swap.isDisabled())) throw new Error("swap enabled with From = auto");
    await input(page).fill("name,age\nAda,36\nAlan,41");
    // The typed rows' own result (the sample's has Ada too, and can still be showing).
    const json = await until(page, async () => { const t = await result(page).inputValue().catch(() => ""); try { return JSON.parse(t).length === 2 && t; } catch { return false; } }, "JSON result");
    const rows = JSON.parse(json);
    if (rows.length !== 2 || rows[1].name !== "Alan") throw new Error(`json ${json.slice(0, 80)}`);
    await from.selectOption("csv");
    await swap.click();
    if ((await from.inputValue()) !== "json" || (await to.inputValue()) !== "csv") throw new Error(`after swap ${await from.inputValue()} → ${await to.inputValue()}`);
    await input(page).fill(json);
    const csv = await until(page, async () => { const t = await result(page).inputValue().catch(() => ""); return /^name,age/m.test(t) && t; }, "CSV result");
    if (!csv.includes("Alan,41")) throw new Error(`csv ${csv}`);
    return `csv→json ${rows.length} rows; swapped to json→csv`;
  });

  await test("pair page json-to-csv opens the converter preset, with its links", async () => {
    await open(page, "/en/json-to-csv");
    const bar = page.locator("[data-kit-convert]");
    await bar.waitFor();
    const [f, t] = await Promise.all(sides(bar).map((x) => x.inputValue()));
    if (f !== "json" || t !== "csv") throw new Error(`preset ${f} → ${t}`);
    const nav = page.getByRole("navigation", { name: "Popular conversions" });
    const links = await nav.getByRole("link").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    if (!links.some((h) => h.endsWith("/data-converter"))) throw new Error(`no link to the converter: ${links.join(" ")}`);
    if (!links.some((h) => h.endsWith("/csv-to-json"))) throw new Error(`no sibling pair: ${links.join(" ")}`);
    return `json → csv; ${links.length} links`;
  });

  await test("Excel in: excel-to-csv reads a workbook", async () => {
    await open(page, "/en/excel-to-csv");
    await pick(page, ["budget.xlsx"]);
    const go = page.locator("[data-kit-run]");
    if (await go.isVisible().catch(() => false)) await go.click();
    const csv = await until(page, async () => { const t = await result(page).inputValue().catch(() => ""); return t.split("\n").length > 1 && t; }, "CSV from xlsx");
    return `${csv.split("\n").length} lines, first: ${csv.split("\n")[0].slice(0, 40)}`;
  });

  await test("Excel out: CSV → xlsx saves a real workbook", async () => {
    await open(page, "/en/csv-to-excel");
    await input(page).fill("item,cost\nPaper,4\nInk,12");
    const go = page.locator("[data-kit-run]");
    if (await go.isVisible().catch(() => false)) await go.click();
    const dl = page.locator("section[aria-live]").getByRole("button", { name: /download|save/i }).first();
    await dl.waitFor();
    const [d] = await Promise.all([page.waitForEvent("download"), dl.click()]);
    if (!d.suggestedFilename().endsWith(".xlsx")) throw new Error(`saved ${d.suggestedFilename()}`);
    const chunks = [];
    for await (const c of await d.createReadStream()) chunks.push(c);
    const zip = await JSZip.loadAsync(Buffer.concat(chunks));
    const sheet = await zip.file("xl/worksheets/sheet1.xml")?.async("string");
    const shared = (await zip.file("xl/sharedStrings.xml")?.async("string")) ?? "";
    if (!sheet || !(sheet + shared).includes("Paper")) throw new Error("workbook lacks the data");
    return d.suggestedFilename();
  });

  await test("Convert Text & Codes: text → binary, swap, back to text", async () => {
    await open(page, "/en/text-code-converter");
    const bar = page.locator("[data-kit-convert]");
    await sides(bar)[0].selectOption("text");
    await sides(bar)[1].selectOption("binary");
    await input(page).fill("Hi");
    // "Hi"'s own bits (the sample, "Hi ✓", can still be showing its longer ones).
    const bin = await until(page, async () => { const t = (await result(page).inputValue().catch(() => "")).trim(); return t === "01001000 01101001" && t; }, "binary");
    if (bin !== "01001000 01101001") throw new Error(`binary ${bin}`);
    await bar.getByRole("button", { name: "Swap" }).click();
    await input(page).fill(bin);
    await until(page, async () => (await result(page).inputValue().catch(() => "")).trim() === "Hi", "Hi again");
    return `Hi → ${bin} → Hi`;
  });

  await test("Convert Images: a JPG to WebP; jpg-to-png is preset", async () => {
    await open(page, "/en/jpg-to-png");
    const bar = page.locator("[data-kit-convert]");
    await bar.waitFor();
    const f = await sides(bar)[0].inputValue();
    if (f !== "jpeg") throw new Error(`jpg-to-png from ${f}`);
    await open(page, "/en/image-converter");
    await sides(page.locator("[data-kit-convert]"))[1].selectOption("webp");
    await pick(page, ["images/orient-1.jpg"]);
    const go = page.locator("[data-kit-run]");
    if (await go.isVisible().catch(() => false)) await go.click();
    const name = await until(page, async () => {
      const t = await page.locator("section[aria-live]").innerText().catch(() => "");
      return t.match(/\S+\.webp/)?.[0];
    }, "webp result");
    return `jpg-to-png from=jpeg; orient-1.jpg → ${name}`;
  });

  await test("lists show the converters, not the pairs", async () => {
    await open(page, "/en");
    const hrefs = await page.locator("a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    if (!hrefs.some((h) => h.endsWith("/data-converter"))) throw new Error("Convert Data not listed on the home page");
    const pairs = hrefs.filter((h) => /\/(json-to-csv|hex-to-rgb|mov-to-mp4|binary-converter)$/.test(h));
    if (pairs.length) throw new Error(`pairs listed: ${pairs.join(" ")}`);
    return `${hrefs.length} links, converters in, pairs out`;
  });

  await ctx.close();

  await test("phone width: the From → To bar fits", async () => {
    const phone = await browser.newContext({ locale: "en-US", viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true }).catch(() => browser.newContext({ locale: "en-US", viewport: { width: 375, height: 812 } }));
    const p = await phone.newPage();
    try {
      await open(p, "/en/data-converter");
      const bar = p.locator("[data-kit-convert]");
      await bar.waitFor();
      const box = await bar.boundingBox();
      const [sw, vw] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      if (sw > vw) throw new Error(`scrolls sideways ${sw} > ${vw}`);
      if (box.x < 0 || box.x + box.width > vw + 1) throw new Error(`bar ${box.x}+${box.width} outside ${vw}`);
      return `bar ${Math.round(box.width)} px in ${vw}`;
    } finally { await phone.close(); }
  });
});
