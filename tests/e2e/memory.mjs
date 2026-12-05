// The memory pre-flight: before a job too big for this device, the page says
// how much it needs and offers to do part of it first. The device is faked
// as a phone with 1 GB of memory (navigator.deviceMemory), so its budget is 256 MB.
//
//   npm run build:static
//   node scripts/serve-static.mjs out 3202 &
//   node tests/e2e/memory.mjs [chromium]
//
// BASE_URL and CHROME_PATH work as in tests/e2e.mjs.
import pw from "playwright-core";
import { PDFDocument, StandardFonts } from "pdf-lib";

const base = process.env.BASE_URL ?? "http://localhost:3202";
const engines = process.argv.slice(2).length ? process.argv.slice(2) : ["chromium"];
const results = [];

// 40 A4 pages: at 300 dpi as PNG each keeps about 26 MB, about 1 GB in all.
const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);
for (let i = 1; i <= 40; i++) doc.addPage([595, 842]).drawText(`Page ${i}`, { x: 60, y: 760, size: 24, font });
const big = { name: "forty.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };
// 150 pages for OCR, which keeps a JPEG of each page (about 2.2 MB at 300 dpi, 330 MB in all).
for (let i = 41; i <= 150; i++) doc.addPage([595, 842]).drawText(`Page ${i}`, { x: 60, y: 760, size: 24, font });
const long = { name: "long.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) };

for (const name of engines) {
  const browser = await pw[name].launch(name === "chromium" && process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true,
    userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" });
  await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, "deviceMemory", { get: () => 1, configurable: true }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  const test = async (label, fn) => {
    try { results.push({ browser: name, label, ok: true, detail: (await fn()) ?? "" }); }
    catch (e) { results.push({ browser: name, label, ok: false, detail: e.message.split("\n")[0].slice(0, 200) }); }
  };
  const must = (cond, msg) => { if (!cond) throw new Error(msg); };
  const open = async (path) => {
    await page.goto(base + path, { waitUntil: "load" });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => {
      const live = (el) => !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
      return live(document.querySelector("input[type=file]"));
    }, null, { timeout: 20000 });
  };
  const opt = (label) => page.getByLabel(label, { exact: true }).first();

  await test("a light job says nothing", async () => {
    await open("/en/pdf-to-jpg");
    await page.locator("input[type=file]").first().setInputFiles(big);
    await page.getByRole("button", { name: "Convert to images", exact: true }).first().waitFor();
    await page.waitForTimeout(1500);
    must((await page.locator("[data-heavy-job]").count()) === 0, "warned at 150 dpi JPG");
    return "40 pages as JPG at 150 dpi: no note";
  });

  await test("a heavy one warns and offers the pages that fit", async () => {
    await opt("Image format").selectOption("png");
    await opt("Resolution (DPI)").selectOption("300");
    const note = page.locator("[data-heavy-job]");
    await note.waitFor();
    const mb = Number(await note.getAttribute("data-heavy-job"));
    must(mb > 900 && mb < 1200, `estimate ${mb} MB`);
    const text = await note.innerText();
    must(/40 pages/.test(text) && /256 MB/.test(text), text);
    const part = page.locator("[data-part-first]");
    must(/1–10 first/.test(await part.innerText()), await part.innerText());
    await part.click();
    await note.waitFor({ state: "detached" });
    return `${mb} MB → pages 1-10`;
  });

  await test("OCR offers a lighter resolution", async () => {
    await open("/en/ocr-pdf");
    await page.locator("input[type=file]").first().setInputFiles(long);
    await opt("Resolution (DPI)").selectOption("300");
    const note = page.locator("[data-heavy-job]");
    await note.waitFor();
    const mb = Number(await note.getAttribute("data-heavy-job"));
    await page.locator("[data-lighter]").click();
    await note.waitFor({ state: "detached" });
    must((await opt("Resolution (DPI)").inputValue()) === "150", "dpi not lowered");
    return `${mb} MB at 300 dpi → 150 dpi fits`;
  });

  await test("the tool facts say what this device holds", async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await open("/en/merge-pdf");
    const fact = page.locator("[data-device-limit]");
    await fact.waitFor();
    return await fact.innerText();
  });

  await browser.close();
}

for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.browser.padEnd(9)} ${r.label.padEnd(46)} ${r.detail}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
