import { base, launch, recorder, must, arg } from "./lib/common.mjs";
import { helpers } from "../e2e/tools/lib.mjs";
import { PDFDocument } from "pdf-lib";
import { readFileSync } from "node:fs";
import { makeFixtures } from "./fixtures.mjs";
await makeFixtures();
const browser = await launch("chromium");
const R = recorder("guided");
for (const width of [1280, 390]) {
  const check = async (name, task) => {
    if (arg("only") && !name.includes(arg("only"))) return;
    await R.test("chromium", name + " " + width, async () => {
      const p = await browser.newPage({
        viewport: { width, height: 844 },
        isMobile: width < 500,
        hasTouch: width < 500,
      });
      p.setDefaultTimeout(12000);
      try {
        await p.goto(base + "/en/workflows", { waitUntil: "networkidle" });
        await p.getByText("Guided workflows").click();
        return await task(p);
      } catch (e) {
        throw Error(
          e.message.replace(/\s+/g, " ").slice(0, 185) +
            " " +
            (
              await p
                .locator("main")
                .innerText()
                .catch(() => "")
            )
              .slice(0, 65)
              .replace(/\s+/g, " "),
        );
      } finally {
        await p.close();
      }
    });
  };
  await check("csv", async (p) => {
    const input = p.getByLabel("Source rows");
    await input.fill("a,b\n1");
    await p.getByText("Validate rows").click();
    await p.getByText(/Expected 2/).waitFor();
    await input.fill("name,count\n Test ,3\nTest,3");
    await p.getByText("Trim surrounding spaces").click();
    await p.getByText("Remove duplicate rows").click();
    await p.getByText("Validate rows").click();
    await p.getByText("Open validated spreadsheet").click();
    await p.getByRole("tab", { name: "cleaned", exact: true }).waitFor();
    await p.getByRole("combobox", { name: "Save as" }).selectOption("csv");
    await p.getByRole("button", { name: "Save", exact: true }).first().click();
    const contents = await p.locator("textarea[readonly]").first().inputValue();
    must(contents.trim() === "name,count\nTest,3", contents.slice(0, 90));
    return "validated, deduplicated, reopened and exported";
  });
  await check("ocr", async (p) => {
    await p.getByText("Start with OCR").click();
    await p.waitForURL("**/ocr-pdf");
    await p.locator("input[type=file]").first().setInputFiles("tests/qa/.fixtures/scanned.pdf");
    const h = helpers(p, (f) => f);
    await h.action().click();
    await p.locator("[data-ocr-proof] [data-word]").first().click({ timeout: 90000 });
    const input = p.locator("[data-proof-editor] input").first();
    await input.fill("Reviewed");
    await input.press("Enter");
    await p.getByText("Continue to redaction").click();
    await p.waitForURL("**/redact-pdf");
    await h.waitStage();
    await h.drag(0.05, 0.05, 0.95, 0.65);
    const dl = p.waitForEvent("download", { timeout: 60000 });
    await h.action().click();
    const file = await dl;
    const doc = await PDFDocument.load(readFileSync(await file.path()));
    must(doc.getPageCount() === 1, "missing page");
    await p.locator("[data-report]").first().waitFor();
    return "corrected scan, marked region, verified and reopened one page";
  });
}
await browser.close();
process.exitCode = R.finish() ? 1 : 0;
