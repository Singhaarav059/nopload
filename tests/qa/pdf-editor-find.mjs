// Real PDF Editor browser regression: search is local and read-only.
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { readFile } from "node:fs/promises";
import { base, engines, ensureServer, launch, recorder } from "./lib/common.mjs";

const suite = recorder("pdf-editor-find");
const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);
const text = ["Budget review for 2027", "Attachment index for Budgeting", "BUDGET REVIEW appendix"];
for (const [i, title] of text.entries()) {
  doc.addPage([400, 550 + i * 20]).drawText(title, { x: 36, y: 505, size: 18, font });
}
const fixture = Buffer.from(await doc.save());
const server = await ensureServer();

try {
  for (const engine of engines()) {
    const browser = await launch(engine);
    try {
      for (const width of [1280, 390, 320]) {
        await suite.test(engine, width + ": Find pages without changing the PDF", async () => {
          const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 400, hasTouch: width < 400, acceptDownloads: true });
          try {
            const page = await context.newPage();
            await page.goto(base + "/en/edit-pdf", { waitUntil: "load" });
            await page.waitForFunction(() => {
              const input = document.querySelector('main input[type="file"]');
              return input && Object.keys(input).some((key) => key.startsWith("__reactProps"));
            });
            await page.locator('main input[type="file"]').first().setInputFiles({ name: "budget.pdf", mimeType: "application/pdf", buffer: fixture });
            await page.locator(".pe2-page[data-ready]").first().waitFor({ timeout: 30000 });
            const editor = page.locator(".pe2");
            const toggle = editor.getByRole("button", { name: "Find in the document", exact: true });
            if (width === 1280) {
              await toggle.focus();
              await page.keyboard.press("Control+f");
            } else if (width === 320) await toggle.tap();
            else await toggle.click();
            const input = editor.getByRole("searchbox", { name: "Find in the document" });
            const find = editor.getByRole("search");
            const status = find.getByRole("status");
            const shows = (label) => status.filter({ hasText: label }).waitFor();
            await input.waitFor();
            if (width === 320) {
              const bounds = await input.evaluate((el) => {
                const r = el.getBoundingClientRect();
                return { left: r.left, right: r.right, viewport: innerWidth, content: document.documentElement.scrollWidth };
              });
              assert.ok(bounds.left >= 0 && bounds.right <= bounds.viewport + 1 && bounds.content <= bounds.viewport + 1, JSON.stringify(bounds));
            }
            assert.equal(await input.evaluate((el) => el === document.activeElement), true);
            await input.fill("bUdGet  review");
            await shows("Page 1 · 1 of 2");
            const next = find.getByRole("button", { name: "Next match" });
            await next.focus();
            await next.press("d");
            assert.equal(await editor.locator('.pe2-tools > button.pe2-tool[data-tool="edit"]').getAttribute("aria-pressed"), "true");
            await next.press("Control+f");
            assert.equal(await input.evaluate((el) => el === document.activeElement), true);
            await input.press("Enter");
            await shows("Page 3 · 2 of 2");
            await page.waitForFunction(() => {
              const scroll = document.querySelector(".pe2-scroll");
              const match = scroll?.querySelectorAll(".pe2-page")[2]?.getBoundingClientRect();
              const view = scroll?.getBoundingClientRect();
              return match && view && match.top >= view.top - 3 && match.top < view.bottom;
            });
            await input.press("Enter");
            await shows("Page 1 · 1 of 2");
            await input.press("Shift+Enter");
            await shows("Page 3 · 2 of 2");
            await input.fill("Budget");
            await shows("Page 1 · 1 of 3");
            const options = find.locator("summary");
            if (width === 320) await options.tap();
            else await options.click();
            await find.getByRole("checkbox", { name: "Whole words only" }).check();
            await shows("Page 1 · 1 of 2");
            await find.getByRole("checkbox", { name: "Match case" }).check();
            await shows("Page 1 · 1 of 1");
            await input.fill("[not-in-document]");
            await shows("No matches");
            assert.equal(await editor.getByRole("button", { name: "Next match" }).isDisabled(), true);
            await input.press("Escape");
            await input.waitFor({ state: "detached" });
            assert.equal(await toggle.evaluate((el) => el === document.activeElement), true);
            assert.equal(await editor.getByRole("button", { name: "Undo", exact: true }).isDisabled(), true);
            const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), editor.locator("[data-save]").click()]);
            const bytes = new Uint8Array(await readFile(await download.path()));
            const loaded = getDocument({ data: bytes, verbosity: 0 });
            try {
              const pdf = await loaded.promise;
              assert.equal(pdf.numPages, text.length);
              for (const [i, expected] of text.entries()) {
                const content = await (await pdf.getPage(i + 1)).getTextContent();
                assert.equal(content.items.filter((item) => "str" in item).map((item) => item.str).join(""), expected);
              }
            } finally { await loaded.destroy(); }
            return "case, whole words, offscreen result, forward/backward wrap, no match, focus return, unchanged exported pages";
          } finally { await context.close(); }
        });
      }
    } finally { await browser.close(); }
  }
} finally {
  if (server) server.kill();
  process.exitCode = suite.finish() ? 1 : 0;
}
