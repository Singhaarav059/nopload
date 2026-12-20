// Compare in the browser: a file that can't be read is named in an alert,
// never shown as "0 changes", and an inserted page is one change in every
// view.
//
//   node tests/e2e/compare.mjs [chromium] [firefox] [webkit]   (see kit.mjs)
import { PDFDocument, PDFName, StandardFonts, decodePDFRawStream, rgb } from "pdf-lib";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dict, open, pick, suite } from "./kit.mjs";
import { format } from "../../src/lib/i18n/format.ts";

const t = dict("en");
// The app's own formatter, for plural blocks ({n|one:…|other:…}).
const fill = (key, vars) => format(t[key], vars);
const dir = mkdtempSync(join(tmpdir(), "compare-"));

async function pdf(name, pages) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pages) doc.addPage([420, 300]).drawText(text, { x: 20, y: 250, size: 12, font, maxWidth: 380, lineHeight: 16 });
  const path = join(dir, name);
  writeFileSync(path, await doc.save());
  return path;
}
const PAGES = [
  "Introduction to the quarterly report covering revenue growth across all regions",
  "Operating costs fell by eight percent as hosting contracts were renegotiated",
  "Hiring plans for next year include four engineers and two designers",
];
const original = await pdf("original.pdf", PAGES);
const oneWord = await pdf("one-word.pdf", [PAGES[0], PAGES[1].replace("eight", "nine"), PAGES[2]]);
const inserted = await pdf("inserted.pdf", ["Cover letter from the finance team summarising this edition", ...PAGES]);

// Pages with no text at all, like scans or drawings, that differ.
async function shapes(name, x) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 3; i++) doc.addPage([420, 300]).drawRectangle({ x: x + i * 10, y: 50, width: 150, height: 100, color: rgb(0, 0, 0) });
  const path = join(dir, name);
  writeFileSync(path, await doc.save());
  return path;
}
const drawingA = await shapes("drawing-a.pdf", 20);
const drawingB = await shapes("drawing-b.pdf", 220);

await suite(async ({ browser, test }) => {
  const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const main = () => page.locator("main").innerText();

  for (const [file, key, fix] of [["locked-report.pdf", "err.encrypted", "tool.unlock.name"], ["text-file.pdf", "err.notPdf", null]]) {
    await test(`${file} + report.pdf: an alert names it`, async () => {
      await open(page, "/en/compare-pdf");
      await pick(page, [file, "report.pdf"]);
      const alert = page.getByRole("alert").filter({ hasText: t[key] });
      await alert.waitFor({ timeout: 15000 });
      if (!(await alert.innerText()).includes(file)) throw new Error("file not named");
      if (fix && !(await alert.getByRole("link", { name: t[fix] }).count())) throw new Error("no fix link");
      await page.waitForTimeout(500);
      const text = await main();
      if (text.includes(fill("cmp.changes", { n: 0 })) || text.includes(t["cmp.noChanges"])) throw new Error("shows no changes");
      return "alert, no '0 changes'";
    });
  }

  await test("files without text don't claim 0 changes", async () => {
    await open(page, "/en/compare-pdf");
    await pick(page, [drawingA, drawingB]);
    // Whichever the text view settles on.
    await page.getByText(t["cmp.noChanges"]).or(page.getByText(t["cmp.noText"] ?? "\u0000")).first().waitFor({ timeout: 15000 });
    const text = await main();
    if (text.includes(fill("cmp.changes", { n: 0 })) || text.includes(t["cmp.noChanges"])) throw new Error("shows no changes");
    if (!text.includes(t["cmp.noText"])) throw new Error("doesn't say there's no text");
    // The result's own link, not the sidebar's list of tools.
    const hrefs = await page.getByRole("link", { name: t["tool.ocr.name"], exact: true }).evaluateAll((as) => as.filter((a) => !a.closest(".tp-side")).map((a) => a.getAttribute("href")));
    if (hrefs.length !== 1 || hrefs[0] !== "/en/ocr-pdf") throw new Error(`OCR links ${JSON.stringify(hrefs)}`);
    return "says there's no text to compare";
  });

  await test("an inserted page is one change", async () => {
    await open(page, "/en/compare-pdf");
    await pick(page, [original, inserted]);
    await page.getByText(fill("cmp.changes", { n: 1 })).waitFor({ timeout: 15000 });
    await page.getByRole("tab", { name: t["cmp.text"] }).click();
    const heading = fill("cmp.pageAdded", { n: 1 });
    await page.getByRole("heading", { name: new RegExp(`^${heading}`) }).waitFor({ timeout: 5000 });
    if ((await page.locator("main article").count()) !== 1) throw new Error(`${await page.locator("main article").count()} pages listed`);
    return heading;
  });

  await test("visual overlay and side by side follow the alignment", async () => {
    await page.getByRole("tab", { name: t["cmp.visual"] }).click();
    await page.waitForFunction(() => [...document.querySelectorAll("main img")].some((i) => i.src.startsWith("data:image/png") && i.naturalWidth > 0), null, { timeout: 15000 });
    await page.getByText(fill("cmp.pageAdded", { n: 1 })).first().waitFor({ timeout: 5000 });
    await page.getByRole("tab", { name: t["cmp.side"] }).click();
    await page.getByText(t["cmp.noPage"]).waitFor({ timeout: 5000 });
    // Row 2: the original's first page beside the revised file's second.
    await page.getByRole("button", { name: t["ed.nextPage"] }).click();
    const captions = await page.locator("main figcaption").allInnerTexts();
    if (!captions[0].includes(fill("ws.page", { n: 1 })) || !captions[1].includes(fill("ws.page", { n: 2 }))) throw new Error(captions.join(" | "));
    return captions.map((c) => c.split("·").at(-1).trim()).join(" ↔ ");
  });

  // The differences as files: the revised PDF with one highlight over the
  // changed word, and a report with one change.
  await test("one word changed: an annotated PDF and a report to download", async () => {
    await open(page, "/en/compare-pdf");
    await pick(page, [original, oneWord]);
    await page.getByText(fill("cmp.changes", { n: 1 })).waitFor({ timeout: 15000 });
    const download = async (name) => {
      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.getByRole("button", { name: t[name], exact: true }).click()]);
      const path = join(dir, `${name}-${dl.suggestedFilename()}`);
      await dl.saveAs(path);
      return { path, name: dl.suggestedFilename() };
    };
    const copy = await download("cmp.exportPdf");
    const doc = await PDFDocument.load(readFileSync(copy.path));
    const subtypes = doc.getPages().flatMap((p) => (p.node.Annots()?.asArray() ?? []).map((r) => doc.context.lookup(r).get(PDFName.of("Subtype")).toString()));
    if (copy.name !== "one-word-changes.pdf") throw new Error(`named ${copy.name}`);
    if (subtypes.join() !== "/Highlight") throw new Error(`annotations: ${subtypes.join() || "none"}`);
    const report = await download("cmp.exportReport");
    const html = readFileSync(report.path, "utf8");
    const sections = (html.match(/<section data-change/g) ?? []).length;
    if (sections !== 1 || !html.includes("<del>eight</del>") || !html.includes("<ins>nine</ins>")) throw new Error(`report: ${sections} changes`);
    return `${copy.name}: 1 highlight; ${report.name}: 1 change`;
  });

  for (const width of [1280, 390]) {
    await test(`visual-only scan and native export at ${width}px`, async () => {
      const mobile = await browser.newContext({ locale: "en-US", viewport: { width, height: 900 }, acceptDownloads: true, hasTouch: width < 500 });
      const p = await mobile.newPage();
      const make = async (name, color) => {
        const doc = await PDFDocument.create();
        for (let i = 0; i < 3; i++) doc.addPage([420, 300]).drawRectangle({ x: 105, y: 75, width: 105, height: 75, color: i === 1 ? color : rgb(0, 0, 0) });
        const path = join(dir, name); writeFileSync(path, await doc.save()); return path;
      };
      try {
        const a = await make("visual-a.pdf", rgb(0.85, 0.1, 0.1));
        const b = await make("visual-b.pdf", rgb(0.1, 0.1, 0.85));
        const same = await make("visual-identical.pdf", rgb(0.85, 0.1, 0.1));
        const scan = async (input) => {
          await open(p, "/en/compare-pdf");
          await pick(p, [a, input]);
          await p.getByRole("tab", { name: t["cmp.visualChanges"], exact: true }).click();
          await p.getByRole("button", { name: t["cmp.visualRun"] }).click();
        };
        await scan(b);
        await p.getByText(fill("cmp.visualFound", { n: 1 }), { exact: true }).waitFor();
        assert.deepEqual(await p.getByRole("list", { name: t["cmp.visualChanges"] }).getByRole("listitem").allTextContents(), [fill("ws.page", { n: 2 })]);
        const [dl] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: t["cmp.exportPages"], exact: true }).click()]);
        assert.equal(dl.suggestedFilename(), "visual-b-changed-pages.pdf");
        const out = await PDFDocument.load(readFileSync(await dl.path()));
        assert.equal(out.getPageCount(), 1);
        const sheet = out.getPage(0);
        assert.deepEqual(sheet.getSize(), { width: 912, height: 368 });
        const stream = sheet.node.Contents();
        const refs = stream.asArray ? stream.asArray() : [sheet.node.get(PDFName.of("Contents"))];
        const commands = refs.map((ref) => Buffer.from(decodePDFRawStream(out.context.lookup(ref)).decode()).toString("ascii")).join("\n");
        // Two marked regions at about x=129 and x=573, y=99, each about 105×75 pt.
        const placements = [...commands.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) cm/g)].map((m) => [Number(m[1]), Number(m[2])]);
        for (const x of [129, 573]) assert.ok(placements.some(([xx, yy]) => Math.abs(xx - x) < 1.5 && Math.abs(yy - 99) < 1.5), commands);
        await scan(same);
        await p.getByText(t["cmp.visualNone"], { exact: true }).waitFor();
        assert.equal(await p.getByRole("button", { name: t["cmp.exportPages"], exact: true }).count(), 0);
        return "Only page 2, reopened side-by-side PDF with two localized marks, identical scans yield no export";
      } finally { await mobile.close(); }
    });
  }

  if (process.env.QA_VISUAL_CONTROLS === "1") await test("visual controls cancel active scans and enforce 80-page limit", async () => {
    const book = async (name, n) => {
      const doc = await PDFDocument.create();
      for (let i = 0; i < n; i++) doc.addPage([420, 300]).drawRectangle({ x: 11 + i, y: 20, width: 105, height: 75, color: rgb(0, 0, 0) });
      const path = join(dir, name); writeFileSync(path, await doc.save()); return path;
    };
    const inA = await book("visual-80a.pdf", 80), inB = await book("visual-80b.pdf", 80), big = await book("visual-81.pdf", 81);
    const prepare = async (x, y) => {
      await open(page, "/en/compare-pdf");
      await pick(page, [x, y]);
      await page.getByRole("tab", { name: t["cmp.visualChanges"], exact: true }).click();
    };
    await prepare(inA, inB);
    await page.getByRole("button", { name: t["cmp.visualRun"] }).click();
    const cancel = page.getByRole("button", { name: t["cmp.visualCancel"] });
    await cancel.click();
    await cancel.waitFor({ state: "hidden" });
    assert.equal(await page.getByText(t["cmp.visualNone"], { exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: t["cmp.exportPages"], exact: true }).count(), 0);
    await page.getByRole("button", { name: t["cmp.visualRun"] }).click();
    await page.getByText(t["cmp.visualNone"], { exact: true }).waitFor({ timeout: 30000 });
    await prepare(inA, big);
    await page.getByRole("button", { name: t["cmp.visualRun"] }).click();
    await page.getByRole("alert").filter({ hasText: t["cmp.visualLimit"] }).waitFor();
    assert.equal(await page.getByRole("button", { name: t["cmp.exportPages"], exact: true }).count(), 0);
    return "Canceled active scan, then clean rerun of 80 pages; 81-page input explicitly rejected without an export";
  });

  await ctx.close();
});
