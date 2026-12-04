// The Spreadsheet Editor (components/kit/custom/SheetEditor.tsx, lib/kit/lib/sheet.ts):
// typed numbers and formulas work out like Excel; clicking a cell while typing a formula
// puts its address in; the fill handle carries formulas down; sorting keeps the heading;
// inserting a row moves formulas; other sheets can be referred to; the workbook saves as
// Excel with formulas and results, reopens, and saves as PDF; it fits a phone.
//
//   node tests/e2e/sheet-editor.mjs chromium
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { fixture, open, suite } from "./kit.mjs";

async function load(page) {
  await open(page, "/en/spreadsheet-editor");
  const g = page.getByRole("application", { name: /Spreadsheet/ });
  await g.waitFor();
  // A cell by column and row (0-based), with the grid scrolled into view first.
  const at = async (c, r) => {
    await g.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
    const q = await g.boundingBox();
    return { x: q.x + 44 + c * 96 + 48, y: q.y + 24 + r * 24 + 12 };
  };
  const click = async (c, r) => { const p = await at(c, r); await page.mouse.click(p.x, p.y); };
  const enter = async (...vals) => { for (const v of vals) { await page.keyboard.type(v); await page.keyboard.press("Enter"); } };
  const shown = () => page.evaluate(() => [...document.querySelectorAll(".sx-cell")].map((e) => e.textContent).join("|"));
  const raw = async (c, r) => { await click(c, r); return page.getByRole("textbox", { name: "Formula bar" }).inputValue(); };
  return { g, at, click, enter, shown, raw };
}

async function save(page, fmt) {
  await page.getByRole("combobox", { name: "Save as" }).selectOption(fmt);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const dl = page.locator("section[aria-live]").last().getByRole("button", { name: /download/i }).first();
  await dl.waitFor({ timeout: 90000 });
  const [d] = await Promise.all([page.waitForEvent("download"), dl.click()]);
  const chunks = [];
  for await (const c of await d.createReadStream()) chunks.push(c);
  return Buffer.concat(chunks);
}

await suite(async ({ browser, test }) => {
  await test("formulas, pointing, fill, sort, insert and other sheets behave like Excel", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      const { click, enter, shown, raw } = await load(page);
      await click(0, 0); await enter("Name", "Cara", "Ann", "Bob");
      await click(1, 0); await enter("Score", "30", "10", "20");
      // =B2*2 by clicking B2 while typing.
      await click(2, 1); await page.keyboard.type("="); await click(1, 1); await page.keyboard.type("*2"); await page.keyboard.press("Enter");
      if (await raw(2, 1) !== "=B2*2") throw new Error(`pointing gave ${await raw(2, 1)}`);
      // The fill handle carries it down.
      await click(2, 1);
      // Wait for any smooth scrolling to end before grabbing the handle.
      let h = null;
      for (let i = 0; i < 40; i++) { const n = await page.locator(".sx-handle").boundingBox(); if (h && n.y === h.y) break; h = n; await page.waitForTimeout(50); }
      const to = { y: h.y + h.height / 2 + 1.5 * 24 }; // the middle of row 4
      await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2); await page.mouse.down(); await page.mouse.move(h.x + h.width / 2, to.y, { steps: 5 }); await page.mouse.up();
      if (await raw(2, 3) !== "=B4*2") throw new Error(`fill gave ${await raw(2, 3)}`);
      // Sort by name: the heading stays on top, the formulas follow their rows.
      await click(0, 2); await page.getByRole("button", { name: "Sort A to Z" }).click();
      const sorted = await shown();
      if (sorted !== "Name|Score|Ann|10|20|Bob|20|40|Cara|30|60") throw new Error(`sorted ${sorted}`);
      // A row inserted above row 2: formulas below point one row further down.
      await click(0, 1); await page.getByRole("button", { name: "Insert row" }).click();
      if (await raw(2, 2) !== "=B3*2") throw new Error(`after insert ${await raw(2, 2)}`);
      // AutoSum under the scores, as currency.
      await click(1, 5); await page.getByRole("combobox", { name: "Sum" }).selectOption("SUM");
      if (await raw(1, 5) !== "=SUM(B3:B5)") throw new Error(`autosum ${await raw(1, 5)}`);
      await page.getByRole("combobox", { name: "Number format" }).selectOption("currency");
      if (!(await shown()).endsWith("|$60.00")) throw new Error(`currency ${await shown()}`);
      // Another sheet that refers to this one.
      await page.getByRole("button", { name: "Add sheet" }).click();
      await click(0, 0); await enter("=Sheet1!B6*2");
      if (await shown() !== "120") throw new Error(`other sheet ${await shown()}`);
      // Undo takes the typing back.
      await page.keyboard.press("ControlOrMeta+z");
      if (await shown() !== "") throw new Error(`undo ${await shown()}`);
      return "point, fill, sort with heading, insert, AutoSum, currency, Sheet1!B6, undo";
    } finally { await page.close(); }
  });

  await test("saves Excel with formulas and results, opens it again, and saves PDF", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    try {
      await load(page);
      await page.getByRole("button", { name: "New" }).click();
      await page.getByRole("button", { name: "Invoice" }).click();
      const xlsx = await save(page, "xlsx");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(xlsx);
      const ws = wb.worksheets[0], total = ws.getCell("D15").value, sub = ws.getCell("D12").value;
      if (total?.formula !== "D12+D14" || total.result !== 627) throw new Error(`D15 ${JSON.stringify(total)}`);
      if (sub?.formula !== "SUM(D8:D10)" || ws.getCell("D12").numFmt !== '"$"#,##0.00') throw new Error(`D12 ${JSON.stringify(sub)} ${ws.getCell("D12").numFmt}`);
      if (!ws.getCell("A1").font?.bold) throw new Error("bold lost");
      // Open what was saved: same values.
      await page.locator("input[aria-label='Open a workbook']").setInputFiles({ name: "Invoice.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: xlsx });
      await page.waitForFunction(() => [...document.querySelectorAll(".sx-cell")].some((e) => e.textContent === "$627.00"), null, { timeout: 10000 }).catch(() => { throw new Error("reopened file lost the total"); });
      // And a workbook from elsewhere.
      await page.locator("input[aria-label='Open a workbook']").setInputFiles(fixture("budget.xlsx"));
      await page.waitForFunction(() => [...document.querySelectorAll(".sx-cell")].some((e) => /Approved/.test(e.textContent)), null, { timeout: 10000 });
      // Its merged row shows its text once, across the merged width.
      const merged = await page.evaluate(() => [...document.querySelectorAll(".sx-cell")].filter((e) => /Approved/.test(e.textContent)).map((e) => e.getBoundingClientRect().width));
      if (merged.length !== 1 || merged[0] < 200) throw new Error(`merged cells ${JSON.stringify(merged)}`);
      const back = new ExcelJS.Workbook(); await back.xlsx.load(await save(page, "xlsx"));
      if (!back.worksheets[0].getCell("C6").isMerged) throw new Error("merge lost on save");
      const pdf = await PDFDocument.load(await save(page, "pdf"));
      return `xlsx D15 = ${total.result} with its formula and format; reopened; budget.xlsx (merged row kept) → PDF ${pdf.getPageCount()} page(s)`;
    } finally { await ctx.close(); }
  });

  await test("on a phone the grid fits and a tap on the chosen cell starts typing", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    try {
      const { g, at, shown } = await load(page);
      const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth }));
      if (r.sw > r.vw) throw new Error(`scrolls sideways: ${r.sw} > ${r.vw}`);
      const w = (await g.boundingBox()).width;
      if (w < 300) throw new Error(`grid only ${w} px wide`);
      const p = await at(0, 0);
      await page.touchscreen.tap(p.x, p.y);
      await page.touchscreen.tap(p.x, p.y);
      await page.locator("input.sx-input:not(.idle)").waitFor({ timeout: 5000 });
      await page.keyboard.type("42"); await page.keyboard.press("Enter");
      if (await shown() !== "42") throw new Error(`typed ${await shown()}`);
      return `grid ${Math.round(w)} px wide, no sideways scroll, tap-tap-type works`;
    } finally { await ctx.close(); }
  });
});
