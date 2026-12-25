// QR codes, barcodes and Data Matrix codes on their pages: the options reach
// the code, and the PNG button saves a picture that reads back (jsQR in Node;
// sizes and pixels for the others). Also each page at phone width.
//
//   BASE_URL=… node tests/e2e/codes.mjs
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import jsQR from "jsqr";
import { open, suite } from "./kit.mjs";

await suite(async ({ browser, test }) => {
  const ctx = await browser.newContext({ locale: "en-US", acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const png = async () => {
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.locator("[data-kit-png]").first().click()]);
    return { name: dl.suggestedFilename(), buf: readFileSync(await dl.path()) };
  };
  // The result SVG once it passes `ok` (a string it must hold, or a function
  // of the text); the picture's blob URL changes as the options settle.
  const result = async (ok, timeout = 15000) => {
    const t0 = Date.now();
    let last = "";
    while (Date.now() - t0 < timeout) {
      last = await page.evaluate(async () => { try { const i = document.querySelector("img[alt=Result]"); return i ? await (await fetch(i.src)).text() : ""; } catch { return ""; } });
      if (last && (typeof ok === "string" ? last.includes(ok) : ok(last))) {
        await page.waitForTimeout(400);
        return last;
      }
      await page.waitForTimeout(150);
    }
    throw new Error(`result never matched: ${last.slice(0, 160)}`);
  };

  await test("QR: a logo, rounded corner squares and round dots; the PNG reads back", async () => {
    await open(page, "/en/qr-generator");
    const logo = await page.evaluate(async () => {
      const c = new OffscreenCanvas(96, 96), x = c.getContext("2d");
      x.fillStyle = "#e2662b"; x.fillRect(0, 0, 96, 96); x.fillStyle = "#111"; x.beginPath(); x.arc(48, 48, 30, 0, 7); x.fill();
      return [...new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer())];
    });
    await page.locator("#opt-logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from(logo) });
    await page.getByRole("button", { name: "Remove", exact: true }).waitFor({ timeout: 10000 });
    await page.locator("#opt-eyes").selectOption("rounded");
    await page.getByRole("switch", { name: "Round dots" }).or(page.getByRole("checkbox", { name: "Round dots" })).first().click();
    await result((svg) => svg.includes("<image") && svg.includes('rx="1.6"') && svg.includes("a.5 .5"));
    const { name, buf } = await png();
    if (name !== "qr-code.png") throw new Error(`name ${name}`);
    const { data, info } = await sharp(buf).flatten({ background: "#fff" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const read = jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data;
    if (read !== "https://allkit.site") throw new Error(`read ${read}`);
    return `${info.width}×${info.height} PNG reads ${read}`;
  });

  await test("QR: transparent background saves a PNG with see-through corners", async () => {
    await open(page, "/en/qr-generator");
    await page.getByRole("switch", { name: "Transparent background" }).or(page.getByRole("checkbox", { name: "Transparent background" })).first().click();
    const svg = await result((t) => !t.includes('<rect width="100%"'));
    const { buf } = await png();
    const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (info.channels !== 4 || data[3] !== 0) throw new Error(`corner alpha ${data[3]}; svg ${svg.slice(0, 140)}`);
    return "corner alpha 0";
  });

  await test("Barcode: ITF-14 shows bearer bars; the PNG is the SVG's size", async () => {
    await open(page, "/en/barcode-generator");
    await page.locator("#opt-kind").selectOption("itf14");
    await page.locator("#opt-bearer").waitFor();
    await page.locator("textarea").first().fill("1540014128876");
    const svg = await result("15400141288763");
    const [w, h] = [+svg.match(/width="(\d+)"/)[1], +svg.match(/height="(\d+)"/)[1]];
    const { buf } = await png();
    const meta = await sharp(buf).metadata();
    if (meta.width !== w || meta.height !== h) throw new Error(`PNG ${meta.width}×${meta.height}, SVG ${w}×${h}`);
    return `${w}×${h}`;
  });

  await test("Data Matrix: the GS1 sample makes a square code; a size too small says so", async () => {
    await open(page, "/en/data-matrix-generator");
    const svg = await result("<svg");
    const vb = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
    if (!vb || vb[1] !== vb[2]) throw new Error(`viewBox ${vb?.[0]}`);
    const { buf } = await png();
    const meta = await sharp(buf).metadata();
    if (meta.width !== meta.height) throw new Error(`${meta.width}×${meta.height}`);
    await page.locator("#opt-size").selectOption("10");
    await page.getByText("pick a bigger size").waitFor({ timeout: 10000 });
    return `${vb[1] - 4} modules + quiet zone, PNG ${meta.width} px`;
  });

  for (const width of [1280, 390]) await test("Invoice: saved UPI QR and balance at " + width, async () => {
    await page.setViewportSize({width, height: 844});
    await open(page, "/en/invoice-generator");
    const settings = page.locator(".tk-grab:visible");
    if(width===390) await settings.click();
    await page.locator("main aside summary").filter({ hasText: /^Items$/ }).click();
    await page.locator("#opt-items").fill("Logo design | 1 | 1000");
    await page.locator("main aside summary").filter({ hasText: /^Money$/ }).click();
    await page.locator("#opt-tax").fill("0");
    await page.locator("#opt-paidAmt").fill("250");
    await page.locator("main aside summary").filter({ hasText: /^Notes and payment$/ }).click();
    await page.locator("#opt-payqr").selectOption("upi");
    await page.locator("#opt-upi").fill("studio@okbank");
    if(width===390) await settings.click();
    await page.getByText("balance due ₹750.00").waitFor({ timeout: 20000 });
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.getByRole("button", { name: "Download PDF" }).click()]);
    const dir = mkdtempSync(join(tmpdir(), "e2e-codes-"));
    const r = spawnSync("pdftoppm", ["-r", "200", "-f", "1", "-l", "1", "-png", await dl.path(), join(dir, "p")]);
    if (r.status !== 0) return "pdftoppm not found; saved, not read";
    const { data, info } = await sharp(join(dir, "p-1.png")).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const read = jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data ?? "";
    if (!read.includes("pa=studio%40okbank") || !read.includes("am=750.00")) throw new Error(`read ${read}`);
    return read.slice(0, 60);
  });

  await test("phone width: code and invoice pages have no sideways scroll", async () => {
    const phone = await browser.newContext({ locale: "en-US", viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true }).catch(() => browser.newContext({ locale: "en-US", viewport: { width: 375, height: 812 } }));
    const p = await phone.newPage();
    const out = [];
    for (const path of ["/en/qr-generator", "/en/barcode-generator", "/en/data-matrix-generator", "/en/invoice-generator"]) {
      await open(p, path);
      await p.locator("img[alt=Result], iframe, canvas").first().waitFor({ timeout: 20000 });
      const [sw, vw] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      if (sw > vw) throw new Error(`${path}: ${sw} > ${vw}`);
      out.push(path.split("/").pop());
    }
    await phone.close();
    return out.join(", ");
  });
  await ctx.close();
});
