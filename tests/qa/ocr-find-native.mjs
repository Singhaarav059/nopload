// With the static build running and Poppler available, run:
// node tests/qa/ocr-find-native.mjs chromium (or webkit; BASE_URL defaults to localhost:3202).
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync, writeFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {PDFDocument} from "pdf-lib";
import {chromium, webkit} from "playwright-core";

const engine = process.argv[2];
assert.ok(engine === "chromium" || engine === "webkit");
const temp = mkdtempSync(join(tmpdir(), "allkit-ocr-find-"));
const browser = await {chromium, webkit}[engine].launch();
try {
  const fixture = await browser.newPage();
  const source = await PDFDocument.create();
  for (let i = 1; i <= 2; i++) {
    const uri = await fixture.evaluate(page => {
      const c = document.createElement("canvas");
      c.width = 1224; c.height = 1584;
      const d = c.getContext("2d");
      d.fillStyle = "white"; d.fillRect(0, 0, c.width, c.height);
      d.fillStyle = "black"; d.font = "72px sans-serif";
      d.fillText("Reference 4471", 90, 170);
      d.fillText("Control 4472", 90, 280);
      if (page === 2) {
        let seed = 13;
        const random = limit => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % limit);
        d.font = "36px sans-serif";
        ["T0KENZ", "F0RMW", "X7PBN", "PR00F", "C4T3GORY", "AA99CC", "Z8QV3R", "0O01I"].forEach((w, j) => {
          const y = 380 + 90 * j;
          const shade = 15 + 9 * j;
          d.fillStyle = "rgb(" + [shade, shade, shade].join(",") + ")";
          d.fillText(w, 100, y);
          for (let k = 0; k < 35 + 20 * j; k++) {
            const x = 100 + random(170), offset = random(28);
            d.fillStyle = random(7) < 3 ? "black" : "white";
            d.fillRect(x, y - 28 + offset, 2, 2);
          }
        });
      }
      return c.toDataURL("image/png");
    }, i);
    const sheet = source.addPage([612, 792]);
    sheet.drawImage(await source.embedPng(uri), {x:0, y:0, width:612, height:792});
  }
  await fixture.close();
  const input = join(temp, "scan.pdf");
  writeFileSync(input, await source.save());
  const text = (pdf, i) => execFileSync("pdftotext", ["-f", String(i), "-l", String(i), pdf, "-"], {encoding:"utf8"});
  const raster = (pdf, i) => execFileSync("pdftoppm", ["-f", String(i), "-l", String(i), "-r", "96", pdf], {maxBuffer: 8 * 1024 * 1024});
  assert.equal(text(input, 1).trim(), "");
  assert.equal(text(input, 2).trim(), "");
  for (const width of [1280, 390]) {
    const p = await browser.newPage({viewport:{width, height:850}, isMobile:width === 390, hasTouch:width === 390, acceptDownloads:true});
    try {
      await p.goto((process.env.BASE_URL || "http://localhost:3202") + "/en/ocr-pdf", {waitUntil:"domcontentloaded"});
      await p.locator(".dropzone input[type=file]").first().setInputFiles(input);
      const action = p.locator("[data-sticky-action] button.btn-primary").filter({hasText:"Run OCR"});
      await action.click({timeout: 25_000});
      await p.getByRole("heading", {name:"Check the words it wasn't sure of"}).waitFor({timeout:150_000});
      const search = p.locator("details").filter({has:p.locator("input[type=search]")});
      await search.locator("summary").click();
      await search.getByRole("searchbox").fill("4471");
      await search.getByRole("button",{name:/4471.*Page 2 of 2/}).waitFor();
      await search.getByRole("button",{name:/4471.*Page 1 of 2/}).press("Enter");
      const edit = p.locator("[data-proof-editor] input");
      await edit.waitFor();
      assert.equal(await edit.inputValue(), "4471");
      const label = await edit.locator("..").innerText();
      const confidence = Number(label.match(/(\d+)% confidence/)?.[1]);
      assert.ok(confidence >= 80, "Expected confidently recognized selected word: " + label);
      assert.ok(await edit.evaluate(e => e === document.activeElement), "Chosen match should focus the editor");
      await edit.fill("4499");
      await edit.press("Enter");
      const [download] = await Promise.all([p.waitForEvent("download", {timeout:45_000}), p.getByRole("button",{name:"Save corrected PDF"}).click()]);
      const output = join(temp, "corrected-" + width + ".pdf");
      await download.saveAs(output);
      const one = text(output, 1), two = text(output, 2);
      assert.match(one, /\b4499\b/);
      assert.doesNotMatch(one, /\b4471\b/);
      assert.match(one, /\b4472\b/);
      assert.match(two, /\b4471\b/);
      assert.match(two, /\b4472\b/);
      assert.doesNotMatch(two, /\b4499\b/);
      for (const page of [1,2]) assert.ok(raster(input, page).equals(raster(output, page)), "Visible scan changed on page " + page);
      console.log(engine, width, "selected", confidence + "%", download.suggestedFilename(), "text + identical raster passed");
    } finally {
      await p.close();
    }
  }
} finally {
  await browser.close();
  rmSync(temp, {recursive:true, force:true});
}
