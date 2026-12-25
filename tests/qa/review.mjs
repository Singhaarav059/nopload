// Run against a local server with BASE_URL and optional POSTER_PNG.
import { base, launch, recorder, must, arg } from "./lib/common.mjs";
import { readFileSync } from "node:fs";
import { makeFixtures } from "./fixtures.mjs";
await makeFixtures();
const browser = await launch("chromium");
const R = recorder("reviews");
const only = new RegExp(arg("only") || ".");
for (const width of [1280, 390]) {
  const test = async (slug, exercise) => {
    if (!only.test(slug)) return;
    await R.test("chromium", slug + " " + width, async () => {
      const p = await browser.newPage({
        viewport: { width, height: 840 },
        isMobile: width < 500,
        hasTouch: width < 500,
      });
      p.setDefaultTimeout(12000);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      try {
        await p.goto(base + "/en/" + slug, { waitUntil: "networkidle" });
        const button = (name) => p.getByRole("button", { name, exact: typeof name === "string" }).first();
        const detail = await exercise(p, button);
        must(!errors.length, errors.join(" | "));
        must(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "page overflow");
        return detail;
      } catch (e) {
        throw new Error(
          e.message.replace(/\s+/g, " ").slice(0, 240) +
            " " +
            (
              await p
                .locator("main")
                .innerText()
                .catch(() => "")
            ).slice(0, 60),
        );
      } finally {
        await p.close();
      }
    });
  };
  await test("password-generator", async (p, b) => {
    await b("Reveal result").waitFor();
    must(!(await p.locator("textarea[readonly]").count()), "plaintext in DOM");
    await b("Reveal result").click();
    const secret = await p.locator("textarea[readonly]").first().inputValue();
    must(secret.length >= 12, "missing result");
    await b("Clear private data").click();
    must(!(await p.locator("textarea[readonly]").count()), "result still visible");
    await p.reload({ waitUntil: "networkidle" });
    must(
      await p.evaluate(
        (s) =>
          ![document.body.innerText, JSON.stringify(localStorage), JSON.stringify(sessionStorage)].some((v) =>
            v.includes(s),
          ),
        secret,
      ),
      "retained",
    );
    return "hidden, revealed, cleared, reloaded";
  });
  await test("reverse-text", async (p, b) => {
    const input = p.locator("textarea:not([readonly])").first();
    await input.fill("ABCD");
    await p.waitForFunction(() => document.querySelector("textarea[readonly]")?.value === "DCBA");
    await b("Review changes").click();
    await b("Accept change").click();
    await b("Apply 1 to source").click();
    must((await input.inputValue()) === "DCBA", "accept");
    await b("Undo source edit").click();
    must((await input.inputValue()) === "ABCD", "undo");
    return "accepted and restored";
  });
  await test("json-formatter", async (p, b) => {
    const input = p.locator("textarea:not([readonly])").first();
    await input.fill('{"id":1,}');
    await b(/Go to line/).click();
    must(await input.evaluate((x) => x.selectionStart === 7), "wrong offset");
    await b(/Remove ","/).click();
    must((await input.inputValue()) === '{"id":1}', "repair");
    return "selected trailing comma and repaired";
  });
  await test("json-to-csv", async (p, b) => {
    await b("Compare fields and rows").click();
    must((await p.locator("[data-row-report]").innerText()).includes("Records:"), "missing row report");
    await b("Convert back and compare").click();
    return await p.locator("[data-review] p[role=status]").innerText();
  });
  await test("qr-generator", async (p, b) => {
    await b("Check SVG edges").click();
    await p.getByText(/This preview expands the viewBox/).waitFor();
    await p.getByText("Check at print size").click();
    await b(/^Test .* px/).click();
    await p.getByText("Decoded payload matches.").waitFor();
    return "decoded print sample";
  });
  await test("image-compressor", async (p, b) => {
    const fixtures = ["photo.png", "photo.jpg", "alpha.png", "photo.webp", "tiny.png"];
    const files = Array.from({ length: 19 }, (_, i) => {
      const f = fixtures[i % fixtures.length];
      return {
        name: i + "-" + f,
        mimeType: f.endsWith("jpg") ? "image/jpeg" : "image/" + f.split(".")[1],
        buffer: readFileSync("tests/qa/.fixtures/" + f),
      };
    });
    files.push({ name: "bad.png", mimeType: "image/png", buffer: Buffer.from([1, 2, 3]) });
    await p.locator("[data-tray] input[type=file]").first().setInputFiles(files);
    await b("Retry failed (1)").click({ timeout: 60000 });
    await b("Retry failed (1)").waitFor();
    const file = p.waitForEvent("download");
    await b("Save batch report").click();
    const data = JSON.parse(readFileSync(await (await file).path(), "utf8")).inputs;
    must(
      data.length === 20 &&
        data.filter((x) => x.state === "done").length === 19 &&
        data[19].state === "failed" &&
        data[19].error,
      "invalid report",
    );
    return "19 successes retained, 1 corrupt file retried and reported";
  });
  await test("audio-trimmer", async (p, b) => {
    await p.locator("[data-tray] input[type=file]").first().setInputFiles("tests/qa/.fixtures/tone.wav");
    await p.getByText("Check input playback").click();
    await p.locator('input[accept=".srt,.vtt"]').setInputFiles({
      name: "times.srt",
      mimeType: "text/plain",
      buffer: Buffer.from("1\n00:00:00,100 --> 00:00:00,450\nFirst phrase"),
    });
    await b(/First phrase/).click();
    await b("Set trim").click();
    const values = await p.locator("input").evaluateAll((els) => els.map((e) => e.value));
    must(values.includes("0.1") && values.includes("0.45"), "trim values " + values.slice(0, 8));
    return "timed subtitle applied";
  });
  await test("merge-pdf", async (p, b) => {
    await p
      .locator("input[type=file]")
      .first()
      .setInputFiles(["tests/fixtures/report.pdf", "tests/qa/.fixtures/two.pdf"]);
    await p.getByText("Preview merge order").click();
    await p.getByText(/5 ← two.pdf/).waitFor();
    const run = p.locator("main :is(aside.card, [data-sticky-action]) button.btn-primary:visible").first();
    await run.click();
    const report = p.locator("[data-export-check]");
    await report.locator("summary").click();
    await b("Check now").click();
    await report.locator("tbody").waitFor();
    const rows = await report.locator("tbody tr").allInnerTexts();
    must(rows.length === 5 && !rows.some((x) => x.includes("No exact")), rows.join(" "));
    must((await report.innerText()).includes("matched in position: 5 of 5"), "unverified merge order");
    return "5 reopened pages mapped";
  });
  if (process.env.POSTER_PNG)
    for (const format of ["screenshot-editor", "edit-pdf"])
      await test(format, async (p, b) => {
        let original;
        if (format === "edit-pdf") {
          const { PDFDocument } = await import("pdf-lib");
          const doc = await PDFDocument.create();
          const img = await doc.embedPng(readFileSync(process.env.POSTER_PNG));
          doc.addPage([864, 1232]).drawImage(img, { x: 0, y: 0, width: 864, height: 1232 });
          original = Buffer.from(await doc.save());
          await p
            .locator("input[type=file]")
            .first()
            .setInputFiles({ name: "poster.pdf", mimeType: "application/pdf", buffer: original });
        } else
          await p
            .locator("input[type=file]")
            .first()
            .setInputFiles({ name: "poster.png", mimeType: "image/png", buffer: readFileSync(process.env.POSTER_PNG) });
        await b(original ? "Edit scanned text" : "Edit text").click({ timeout: 30000 });
        await p.locator("[data-line-review]").click({ timeout: 170000 });
        const dialog = p.getByRole("dialog", { name: "Review scanned text" });
        await dialog.getByRole("checkbox").uncheck();
        await dialog.getByRole("searchbox").fill("SAINIK");
        const line = dialog.getByRole("button", { name: /SAINIK/i }).first();
        const words = await line.innerText();
        await line.click();
        await p.waitForFunction(() => document.activeElement?.tagName === "TEXTAREA");
        must(words.includes("DIVINE SAINIK SCHOOL"), "wrong line");
        const ta = p.locator("textarea.shot-type");
        await ta.fill("DIVINE PUBLIC SCHOOL");
        await ta.press("Enter");
        const hold = b("Hold for original");
        await hold.focus();
        await p.keyboard.down("Space");
        await p.waitForFunction(() => document.querySelectorAll(".shot-board canvas").length === 2);
        await p.keyboard.up("Space");
        await p.waitForFunction(() => document.querySelectorAll(".shot-board canvas").length === 1);
        if (original) {
          await b("Put back in the PDF").click();
          await p.locator(".shot-board").waitFor({ state: "detached", timeout: 60000 });
          const dl = p.waitForEvent("download", { timeout: 60000 });
          await p.locator("[data-save]").click();
          const download = p
            .getByRole("button", { name: /download/i })
            .or(p.getByRole("link", { name: /download/i }))
            .first();
          await download.click({ timeout: 4500 }).catch(() => {});
          const data = readFileSync(await (await dl).path());
          const { PDFDocument, PDFName, decodePDFRawStream } = await import("pdf-lib");
          const rgb = async (bytes) => {
            const doc = await PDFDocument.load(bytes);
            must(doc.getPageCount() === 1, "PDF page count");
            const objects = doc.getPage(0).node.Resources().lookup(PDFName.of("XObject"));
            return decodePDFRawStream(objects.lookup(objects.keys()[0])).decode();
          };
          const before = await rgb(original),
            after = await rgb(data);
          must(before.length === 1728 * 2464 * 3 && before.length === after.length, "PDF image dimensions");
          let banner = 0,
            lower = 0;
          for (let i = 0; i < before.length; i += 3)
            if (Math.abs(after[i] - before[i]) > 40) {
              if (i < 1728 * 3 * 330) banner++;
              if (i > 1728 * 3 * 410) lower++;
            }
          must(banner > 5000 && lower < 100, "PDF differences " + JSON.stringify({ banner, lower }));
          return words + " PDF · " + JSON.stringify({ banner, lower });
        }
        await b("Export").click();
        const dlg = p.getByRole("dialog", { name: "Export" });
        await dlg.locator("[data-size]").filter({ hasText: /KB|MB/ }).waitFor({ timeout: 30000 });
        const saved = p.waitForEvent("download");
        await dlg.getByRole("button", { name: /^Save PNG/ }).click();
        const png = readFileSync(await (await saved).path());
        const diff = await p.evaluate(
          async (base64) => {
            const canvas = new OffscreenCanvas(1728, 2464),
              ctx = canvas.getContext("2d");
            const images = [];
            for (const data of base64) {
              const bitmap = await createImageBitmap(new Blob([Uint8Array.fromBase64(data)]));
              if (bitmap.width !== 1728 || bitmap.height !== 2464) throw Error("wrong size");
              ctx.drawImage(bitmap, 0, 0);
              images.push(ctx.getImageData(0, 0, 1728, 2464).data);
              bitmap.close();
            }
            let banner = 0,
              lower = 0;
            for (let i = 0; i < images[0].length; i += 4)
              if (Math.abs(images[0][i] - images[1][i]) > 40) {
                if (i < 1728 * 4 * 330) banner++;
                if (i > 1728 * 4 * 410) lower++;
              }
            return { banner, lower };
          },
          [readFileSync(process.env.POSTER_PNG).toString("base64"), png.toString("base64")],
        );
        must(diff.banner > 5000 && diff.lower < 100, JSON.stringify(diff));
        return words + " · " + JSON.stringify(diff);
      });
}
await browser.close();
process.exitCode = R.finish() ? 1 : 0;
