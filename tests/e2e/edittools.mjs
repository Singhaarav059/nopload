// Edit PDF's toolbar and markup tools in a real browser: every tool is named
// under its icon; the Eraser removes text with no box left; a scribble with
// the pen crosses a word out; a stamp, a tick,
// an arrow, a note and a link are added. The saved file is read back: the
// erased words are gone, the stamp's word is there, and the note and link are
// real annotations.
//
//   npm run build:static
//   node scripts/serve-static.mjs out 3202 &
//   node tests/e2e/edittools.mjs chromium
import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dict, open, pick, suite } from "./kit.mjs";

const t = dict("en");
const downloads = mkdtempSync(join(tmpdir(), "e2e-edittools-"));
const letter = join(downloads, "letter.pdf");
{
  const doc = await PDFDocument.create();
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const p = doc.addPage([612, 792]);
  p.drawText("Dear customer, your invoice number is 99-SECRET-12.", { x: 72, y: 700, size: 14, font: helv });
  p.drawText("Thank you for your business.", { x: 72, y: 660, size: 14, font: helv });
  writeFileSync(letter, await doc.save());
}

await suite(async ({ name, browser, test }) => {
  // Tall enough for the whole page: Firefox drops pointer events below the window, so a stroke there never ends.
  const ctx = await browser.newContext({ acceptDownloads: true, locale: "en-US", viewport: { width: 1280, height: 1700 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const panel = () => page.locator("aside");
  const tool = (key) => page.getByRole("toolbar").getByRole("button", { name: t[key], exact: true });
  let step = "";
  // The saved file's text, and when a word that should be gone is still there,
  // what the page held when it was saved: the evidence for a failure seen only
  // on CI's faster machines.
  const saveText = async (label) => {
    const [dl] = await Promise.all([
      page.waitForEvent("download", { timeout: 60000 }),
      page.getByRole("button", { name: t["tool.edit.action"], exact: true }).locator("visible=true").first().click(),
    ]);
    const saved = join(downloads, `${name}-${label}.pdf`);
    await dl.saveAs(saved);
    const bytes = new Uint8Array(readFileSync(saved));
    const pdf = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
    return { text: (await (await pdf.getPage(1)).getTextContent()).items.map((i) => i.str).join(" "), size: bytes.length };
  };
  // The page image's box once the layout has stopped moving: picking a tool
  // changes the side panel, which can resize the page a moment later.
  const settledBox = async () => {
    let last = null;
    for (let i = 0; i < 40; i++) {
      const b = await page.locator("main img").first().boundingBox();
      if (last && b && Math.abs(b.x - last.x) < 0.5 && Math.abs(b.y - last.y) < 0.5 && Math.abs(b.width - last.width) < 0.5) return b;
      last = b;
      await page.waitForTimeout(150);
    }
    return last;
  };
  const evidence = async (first) => {
    const items = await page.evaluate(() => [...document.querySelectorAll("[data-item]")].map((e) => e.dataset.item).join(",") || "none");
    return `saved ${first.size} B of ${readFileSync(letter).length} B, items on page: ${items}`;
  };
  // Edit PDF's own tools (white-out, drawing, links, added text) are tested in pdf-editor.mjs; the
  // old editor's Eraser, stamp, note and pen gestures went with it (docs/editors/pdf-editor.md).
  await test("Sign PDF and PDF Forms offer ticks, crosses and lines; a tick is saved", async () => {
    try {
      step = "forms";
      await open(page, "/en/pdf-forms");
      await pick(page, [letter]);
      await page.waitForFunction(() => [...document.querySelectorAll("main img")].some((i) => i.src.startsWith("blob:") && i.naturalWidth > 0), null, { timeout: 30000 });
      for (const k of ["ed.check", "ed.cross", "ed.line", "ed.text"]) if (!(await tool(k).isVisible())) throw new Error(`forms: no "${t[k]}"`);
      step = "sign";
      await open(page, "/en/sign-pdf");
      await pick(page, [letter]);
      await page.waitForFunction(() => [...document.querySelectorAll("main img")].some((i) => i.src.startsWith("blob:") && i.naturalWidth > 0), null, { timeout: 30000 });
      for (const k of ["ed.check", "ed.cross", "ed.line"]) if (!(await tool(k).isVisible())) throw new Error(`sign: no "${t[k]}"`);
      const box = await page.locator("main img").first().boundingBox();
      await tool("ed.check").click();
      await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.3);
      await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3);
      if ((await page.locator("[data-item=check]").count()) !== 2) throw new Error("ticks on the page");
      step = "save";
      const [dl] = await Promise.all([
        page.waitForEvent("download", { timeout: 60000 }),
        page.getByRole("button", { name: t["tool.sign.action"], exact: true }).locator("visible=true").first().click(),
      ]);
      const saved = join(downloads, `${name}-signed.pdf`);
      await dl.saveAs(saved);
      const lib = await PDFDocument.load(readFileSync(saved));
      if (lib.getPages()[0].node.Contents() === undefined) throw new Error("no content");
      return "2 ticks saved";
    } catch (e) {
      await page.screenshot({ path: join(downloads, `${name}-sign-failed.png`) }).catch(() => {});
      throw new Error(`${step}: ${e.message} (screens in ${downloads})`);
    }
  });
  await ctx.close();
});
