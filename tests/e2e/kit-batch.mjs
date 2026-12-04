// One-file kit tools that make files now take many (batchify in
// src/lib/kit/types.ts): each file is done on its own with the same
// settings, the results in one gallery with a ZIP. One file still gives
// exactly the single result it always did. Also at phone width.
//
//   BASE_URL=… node tests/e2e/kit-batch.mjs
import { readFileSync } from "node:fs";
import { open, pick, suite } from "./kit.mjs";

const zipNames = (buf) => {
  // The central directory's file names (PK\x01\x02 records).
  const out = [];
  for (let i = buf.indexOf("PK\x01\x02", 0, "binary"); i >= 0; i = buf.indexOf("PK\x01\x02", i + 4, "binary")) {
    const n = buf.readUInt16LE(i + 28), m = buf.readUInt16LE(i + 30), k = buf.readUInt16LE(i + 32);
    out.push(buf.toString("utf8", i + 46, i + 46 + n));
    i += 46 + n + m + k - 4;
  }
  return out;
};

await suite(async ({ browser, test }) => {
  const ctx = await browser.newContext({ locale: "en-US", acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  const runWith = async (path, files) => {
    await open(page, path);
    await pick(page, files);
    // A tool with nothing to set runs as soon as the files are in; otherwise press Process.
    const go = page.locator("[data-kit-run]");
    await go.waitFor({ timeout: 5000 }).catch(() => {});
    if (await go.isVisible().catch(() => false)) {
      if (files.length > 1 && !(await go.innerText()).includes(`${files.length} files`)) throw new Error(`button says "${await go.innerText()}"`);
      await go.click();
    }
  };

  await test("Reverse PDF Pages: two PDFs, two reversed PDFs and a ZIP of both", async () => {
    await runWith("/en/reverse-pdf", ["report.pdf", "report-v2.pdf"]);
    await page.getByText("2 done").first().waitFor();
    const items = await page.locator("[data-gallery-item]").evaluateAll((els) => els.map((e) => e.getAttribute("data-gallery-item")));
    if (items.length !== 2 || !items.every((n) => n.endsWith(".pdf"))) throw new Error(`items ${items}`);
    const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("[data-gallery-zip]").click()]);
    const names = zipNames(readFileSync(await dl.path()));
    if (names.length !== 2) throw new Error(`zip holds ${names}`);
    return `${dl.suggestedFilename()}: ${names.join(", ")}`;
  });

  await test("PDF to Text: two PDFs, a .txt each (the page and its copy not doubled)", async () => {
    await runWith("/en/pdf-to-text", ["report.pdf", "statement.pdf"]);
    await page.getByText("2 done").first().waitFor();
    const items = await page.locator("[data-gallery-item]").evaluateAll((els) => els.map((e) => e.getAttribute("data-gallery-item")));
    if (items.length !== 2 || !items.every((n) => n.endsWith(".txt"))) throw new Error(`items ${items}`);
    return items.join(", ");
  });

  await test("one file still gives the single result, no batch", async () => {
    await runWith("/en/pdf-to-text", ["report.pdf"]);
    await page.getByText("Pages without text").first().waitFor();
    if (await page.locator("[data-result-gallery]").count()) throw new Error("a gallery for one file");
    return "text shown";
  });

  await test("phone width: a batched picture tool takes two photos without sideways scroll", async () => {
    const phone = await browser.newContext({ locale: "en-US", viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true }).catch(() => browser.newContext({ locale: "en-US", viewport: { width: 375, height: 812 } }));
    const p = await phone.newPage();
    p.setDefaultTimeout(30000);
    await open(p, "/en/profile-picture-maker");
    await pick(p, ["images/orient-1.jpg", "images/orient-6.jpg"]);
    const go = p.locator("[data-kit-run]");
    if (await go.count()) await go.click().catch(() => {});
    await p.getByText("2 done").first().waitFor();
    const [sw, vw] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    await phone.close();
    if (sw > vw) throw new Error(`${sw} > ${vw}`);
    return `${sw} ≤ ${vw}`;
  });
  await ctx.close();
});
