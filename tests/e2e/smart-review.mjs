import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { dict, open, suite } from "./kit.mjs";

await suite(async ({ browser, test }) => {
  await test("smart split shows omitted dividers and hands the exact plan to editable ranges", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica);
      pdf.addPage().drawText("First file", { x: 30, y: 650, font });
      pdf.addPage().drawRectangle({ x: 30, y: 500, width: 90, height: 90, color: rgb(0, 0, 1) });
      pdf.addPage();
      pdf.addPage().drawText("Second file", { x: 30, y: 650, font });
      await open(page, "/en/split-pdf");
      await page.locator('input[type="file"]').first().setInputFiles({
        name: "packet.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()),
      });
      const t = dict("en");
      const mode = page.getByLabel(t["opt.splitMode"], { exact: true });
      await mode.selectOption("smart");
      const review = page.locator("[data-smart-review]");
      await review.getByText("Divider pages will be left out: 3.", { exact: true }).waitFor();
      await review.getByRole("button", { name: t["split.review.edit"], exact: true }).click();
      const ranges = await page.getByLabel(t["opt.ranges"], { exact: true }).inputValue();
      if (await mode.inputValue() !== "ranges" || ranges !== "1-2, 4") throw new Error(`wrong editable plan: ${ranges}`);
    } finally { await page.close(); }
  });
});
