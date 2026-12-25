// Native high-fidelity counterpart to the named Node formatted-workbook fixture.
import ExcelJS from "exceljs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dict, open, suite } from "./kit.mjs";

const t = dict("en");
const downloads = mkdtempSync(join(tmpdir(), "e2e-office-high-"));
const label = (key) => t[key].split(":")[0];

await suite(async ({ browser, test }) => {
  const ctx = await browser.newContext({ acceptDownloads: true, locale: "en-US", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  try {
    await test("High fidelity: two Excel sheets preserve formatted numbers", async () => {
      await open(page, "/en/excel-to-pdf");
      await page.evaluate(() => navigator.serviceWorker.ready);
      await open(page, "/en/excel-to-pdf", { waitUntil: "load" });
      if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) throw new Error("not controlled by the service worker after reload");
      if (!(await page.evaluate(() => crossOriginIsolated))) throw new Error("not cross-origin isolated");
      const wb = new ExcelJS.Workbook();
      const a = wb.addWorksheet("Revenue");
      a.addRows([["Region", "Q1", "Q2"], ["North", 1200, 1350], ["West", 2040, 2210]]);
      a.getColumn(2).numFmt = "#,##0";
      a.getColumn(3).numFmt = "#,##0";
      wb.addWorksheet("Notes").addRow(["Second sheet note"]);
      await page.locator('.dropzone input[type=file]').first().setInputFiles({
        name: "formatted-workbook.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: Buffer.from(await wb.xlsx.writeBuffer()),
      });
      await page.getByRole("radio", { name: new RegExp(`^${label("choice.fidelity.high")}`) }).click();
      const consent = page.getByRole("button", { name: t["ws.officeConsentYes"], exact: true });
      const [dl] = await Promise.all([
        page.waitForEvent("download", { timeout: 300000 }),
        (async () => {
          await page.getByRole("button", { name: t["tool.excelToPdf.action"], exact: true }).first().click();
          await consent.click({ timeout: 15000 }).catch(() => {}); // asked only once per browser
        })(),
      ]);
      const path = join(downloads, dl.suggestedFilename());
      await dl.saveAs(path);
      if (!path.endsWith(".pdf")) throw new Error(`downloaded ${dl.suggestedFilename()}`);
      const pdf = await getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 }).promise;
      const texts = [];
      for (let n = 1; n <= pdf.numPages; n++) texts.push((await (await pdf.getPage(n)).getTextContent()).items.map((i) => i.str).join(" ").replace(/\s+/g, " "));
      const text = texts.join(" | ");
      const producer = String((await pdf.getMetadata()).info?.Producer ?? "");
      if (!/North 1,200 1,350/.test(text) || !text.includes("Second sheet note")) throw new Error(`formatted amounts or second sheet missing: ${JSON.stringify(text.slice(0, 180))}`);
      if (!/LibreOffice/.test(producer)) throw new Error(`written by ${producer || "?"}`);
      return `${pdf.numPages} page(s), written by ${producer}; formatted amounts and second sheet present`;
    });
  } finally {
    await ctx.close();
  }
});
