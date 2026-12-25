// Native mixed-input proof. Run: node tests/qa/pdf-attachments-mixed.mjs webkit
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { suite, open } from "../e2e/kit.mjs";

const note = Buffer.from("AllKit fixture note 4471\nSecond line.\n");
const attached = await PDFDocument.create();
attached.addPage();
await attached.attach(note, "notes.txt", { mimeType: "text/plain" });
const blank = await PDFDocument.create();
blank.addPage();
const files = await Promise.all([
  ["broken.pdf", Buffer.from("%PDF-1.7\ntruncated fixture\n")],
  ["valid.pdf", attached.save()],
  ["blank.pdf", blank.save()],
].map(async ([name, bytes]) => ({name, mimeType: "application/pdf", buffer: Buffer.from(await bytes)})));

await suite(async ({browser, test, name}) => {
  for (const width of [1280, 390]) {
    await test("mixed attachments: " + width + "px", async () => {
      const page = await browser.newPage({ viewport: {width, height: 850}, acceptDownloads: true, hasTouch: width === 390, isMobile: width === 390 && name !== "firefox" });
      try {
        await open(page, "/en/pdf-attachments");
        await page.locator(".dropzone input[type=file]").first().setInputFiles(files);
        const [download] = await Promise.all([
          page.waitForEvent("download", {timeout: 60000}),
          page.getByRole("button", {name: "Process attachments", exact: true}).click(),
        ]);
        assert.equal(download.suggestedFilename(), "valid-notes.txt");
        const actual = [];
        for await (const chunk of await download.createReadStream()) actual.push(chunk);
        assert.deepEqual(Buffer.concat(actual), note);
        const skipped = page.getByText("Left out because they couldn't be processed: broken.pdf; blank.pdf.", {exact: true});
        await skipped.waitFor();
        return "Exact note bytes; unreadable and attachment-free PDFs listed separately";
      } finally {
        await page.close();
      }
    });
  }
});
