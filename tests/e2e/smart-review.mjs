import { readFileSync } from "node:fs";
import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { dict, open, suite } from "./kit.mjs";

async function packet(page) {
  // The PDF worker reads the first document lazily, and the browser matrix
  // can run in parallel on a shared machine.
  page.setDefaultTimeout(60000);
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([400, 700]).drawText("First file", { x: 30, y: 650, font });
  pdf.addPage([401, 700]).drawRectangle({ x: 30, y: 500, width: 90, height: 90, color: rgb(0, 0, 1) });
  pdf.addPage([402, 700]);
  pdf.addPage([403, 700]).drawText("Second file", { x: 30, y: 650, font });
  await open(page, "/en/split-pdf");
  await page.locator('input[type="file"]').first().setInputFiles({
    name: "packet.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()),
  });
  const mode = page.getByLabel(dict("en")["opt.splitMode"], { exact: true });
  const sheet = page.locator("[data-sticky-action] button[aria-controls='ws-opts']");
  await sheet.waitFor({ state: "attached" });
  if (await sheet.isVisible()) await sheet.click();
  await mode.selectOption("smart");
  if (await sheet.isVisible() && await sheet.getAttribute("aria-expanded") === "true") await sheet.click();
  const review = page.locator("[data-smart-review]");
  await review.getByText("Divider pages will be left out: 3.", { exact: true }).waitFor();
  return { mode, review };
}

await suite(async ({ browser, name, test }) => {
  await test("smart split shows omitted dividers and hands the exact plan to editable ranges", async () => {
    const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
    try {
      const { mode, review } = await packet(page);
      const t = dict("en");
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        review.getByRole("button", { name: t["split.review.download"], exact: true }).click(),
      ]);
      const manifest = readFileSync(await download.path(), "utf8");
      if (download.suggestedFilename() !== "packet-split-plan.txt"
        || !manifest.includes("1. First file.pdf (source pages: 1-2)")
        || !manifest.includes("2. Second file.pdf (source pages: 4)")
        || !manifest.includes("Divider pages will be left out: 3.")) throw new Error(`incorrect split manifest: ${manifest}`);
      if (await page.locator("[data-split-part]").count() !== 2) throw new Error("dry run changed the preview");
      await review.getByRole("button", { name: t["split.review.edit"], exact: true }).click();
      const ranges = await page.getByLabel(t["opt.ranges"], { exact: true }).inputValue();
      if (await mode.inputValue() !== "ranges" || ranges !== "1-2, 4") throw new Error(`wrong editable plan: ${ranges}`);
    } finally { await page.close(); }
  });
  await test("phone: edit boundaries, keep one divider and export the reviewed PDF parts", async () => {
    const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 375, height: 812 }, ...(name === "firefox" ? {} : { isMobile: true, hasTouch: true }) });
    try {
      const { review } = await packet(page);
      await review.getByText("Adjust boundaries and dividers", { exact: true }).click();
      await review.getByRole("checkbox", { name: "Keep page 3" }).check();
      await review.getByRole("button", { name: "Remove boundary before page 4" }).click();
      await review.getByLabel("Start a PDF at page").fill("2");
      await review.getByRole("button", { name: "Add boundary", exact: true }).click();
      await review.getByText("Divider pages stay in the output: 3.", { exact: true }).waitFor();
      const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      if (!noOverflow) throw new Error("review overflows the mobile viewport");
      const [manifest] = await Promise.all([page.waitForEvent("download"), review.getByRole("button", { name: "Download plan" }).click()]);
      if (!readFileSync(await manifest.path(), "utf8").includes("packet-2-4.pdf (source pages: 2-4)")) throw new Error("dry run did not include the edited pages");
      await page.locator("[data-sticky-action] button.btn-primary").click();
      const zipButton = page.getByRole("button", { name: dict("en")["res.downloadAll"], exact: true });
      await zipButton.waitFor({ timeout: 60000 });
      const [output] = await Promise.all([page.waitForEvent("download"), zipButton.click()]);
      const zip = await JSZip.loadAsync(readFileSync(await output.path()));
      const files = Object.keys(zip.files).filter((name) => name.endsWith(".pdf"));
      const pages = await Promise.all(files.map(async (name) => [name, (await PDFDocument.load(await zip.file(name).async("uint8array"))).getPages().map((p) => p.getWidth())]));
      if (JSON.stringify(pages) !== JSON.stringify([["First file.pdf", [400]], ["packet-2-4.pdf", [401, 402, 403]]])) throw new Error(`zip contents ${JSON.stringify(pages)}`);
      return "both names and all four original pages match the edited plan";
    } finally { await page.close(); }
  });
  await test("fixed-count scanned packet uses pasted names in its manifest and ZIP", async () => {
    const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
    try {
      const pdf = await PDFDocument.create();
      for (let i = 0; i < 6; i++) pdf.addPage([400 + i, 700]).drawRectangle({ x: 30, y: 35, width: 90, height: 90 });
      await open(page, "/en/split-pdf");
      await page.locator('input[type="file"]').first().setInputFiles({
        name: "scanned-packet.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()),
      });
      const t = dict("en");
      await page.getByLabel(t["opt.splitMode"], { exact: true }).selectOption("every");
      await page.getByLabel(t["opt.every"], { exact: true }).fill("2");
      const naming = page.locator("[data-split-names]");
      await naming.getByText("Name the output PDFs", { exact: true }).click();
      const names = naming.getByLabel("One filename per line");
      const downloadPlan = naming.getByRole("button", { name: "Download plan" });
      await names.fill("Client/One\nCLIENT ONE.PDF");
      await naming.getByText("Enter 3 names for these outputs. You entered 2.").waitFor();
      if (!(await downloadPlan.isDisabled())) throw new Error("wrong name count did not block the manifest");
      await names.fill("Client/One\nCLIENT ONE.PDF\n委托.pdf");
      const [manifest] = await Promise.all([page.waitForEvent("download"), downloadPlan.click()]);
      const labels = ["Client One.pdf", "CLIENT ONE (2).pdf", "委托.pdf"];
      const report = readFileSync(await manifest.path(), "utf8");
      if (!labels.every((label) => report.includes(label))) throw new Error("manifest missed a reviewed filename");
      await page.locator("[data-sticky-action] button.btn-primary").click();
      const zipButton = page.getByRole("button", { name: t["res.downloadAll"], exact: true });
      await zipButton.waitFor({ timeout: 60000 });
      const [download] = await Promise.all([page.waitForEvent("download"), zipButton.click()]);
      const zip = await JSZip.loadAsync(readFileSync(await download.path()));
      const widths = await Promise.all(labels.map(async (label) => (await PDFDocument.load(await zip.file(label).async("uint8array"))).getPages().map((p) => p.getWidth())));
      if (JSON.stringify(widths) !== "[[400,401],[402,403],[404,405]]") throw new Error(`wrong named exports: ${JSON.stringify(widths)}`);
    } finally { await page.close(); }
  });
});
