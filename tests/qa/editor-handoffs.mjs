// Local editor workflows, including the real downloaded bytes.
// node tests/qa/editor-handoffs.mjs --browsers chromium,webkit [--only <regex>]
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { arg, base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";
import { open } from "../e2e/kit.mjs";

const only = arg("only") ? new RegExp(arg("only")) : null;
const server = await ensureServer();
const results = recorder("editor-handoffs");
const pdfName = "editor-handoff.pdf";
const clickDownload = async (page, button) => {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 45000 }),
    button.click({ timeout: 45000 }),
  ]);
  return { name: download.suggestedFilename(), bytes: readFileSync(await download.path()) };
};

async function photoAvif(page, fallback = false) {
  let blocked = 0;
  if (fallback) await page.route("**/avif_enc.wasm", (route) => { blocked++; return route.fulfill({ status: 503 }); });
  await open(page, "/en/photo-editor");
  const raw = Buffer.alloc(88 * 64 * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 88; x++) {
    const n = (y * 88 + x) * 4;
    raw[n] = 220;
    raw[n + 1] = 30;
    raw[n + 2] = 60;
    raw[n + 3] = x >= 30 && x <= 55 && y >= 20 && y <= 43 ? 255 : 0;
  }
  const buffer = await sharp(raw, { raw: { width: 88, height: 64, channels: 4 } }).avif({ lossless: true }).toBuffer();
  await page.locator('[data-kit-tool="photo-editor"] input[type=file]').first()
    .setInputFiles({ name: "alpha.avif", mimeType: "image/avif", buffer });
  await page.getByRole("tab", { name: "Crop", exact: true }).click({ timeout: 30000 });
  await page.getByRole("button", { name: "1:1", exact: true }).click();
  await page.getByRole("button", { name: "Apply crop", exact: true }).click();
  must(await page.getByRole("combobox", { name: "Save as" }).inputValue() === "same", "expected the default Same as original");
  await page.getByRole("button", { name: "Save photo", exact: true }).click();
  const { name, bytes } = await clickDownload(page, page.locator("[data-gallery-bar]").getByRole("button", { name: /^Download/ }));
  const meta = await sharp(bytes).metadata();
  if (fallback) {
    must(blocked > 0, "the AVIF encoder failure was not exercised");
    must(name === "alpha-edited.png" && meta.format === "png", "fallback was not an actual .png: " + name + " / " + meta.format);
    const notice = await page.locator("[data-gallery-bar]").innerText();
    must(notice.includes("The AVIF encoder failed on this picture.") && notice.includes("PNG"), "fallback not clearly disclosed");
  } else {
    must(name === "alpha-edited.avif" && meta.compression === "av1", "expected actual AVIF from Same as original, got " + name + " / " + meta.format);
  }
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  must(info.width === 64 && info.height === 64 && meta.hasAlpha, "the crop lost alpha or has wrong dimensions");
  const a = (x, y) => data[(y * info.width + x) * 4 + 3];
  must(a(5, 5) <= 5 && a(32, 32) >= 250, "transparent corner/opaque centre became " + [a(5, 5), a(32, 32)].join(","));
  return "decoded 64 × 64 " + (fallback ? "PNG fallback, notified of unavailable AVIF encoder," : "AVIF") + " with transparent corner and opaque centre";
}

async function recentCrop(page) {
  await open(page, "/en/image-editor");
  const buffer = await sharp({ create: { width: 400, height: 300, channels: 3, background: "#d46d2f" } }).png().toBuffer();
  await page.locator(".shot-intake input[type=file]").setInputFiles({ name: "crop-resume.png", mimeType: "image/png", buffer });
  const old = await page.locator("canvas.shot-canvas").elementHandle();
  await page.waitForFunction(() => window.__shot && !window.__shot.saving(), undefined, { timeout: 30000 });
  await page.keyboard.press("c");
  await page.locator(".shot-side").getByRole("button", { name: "16:9", exact: true }).click();
  const pending = await page.locator(".shot-side").getByRole("button", { name: "Apply crop", exact: true }).evaluate((apply) => {
    apply.click();
    const crop = window.__shot.doc().crop;
    const pending = window.__shot.saving();
    // Model a quick Close → Continue. Driving both actual buttons within
    // page events avoids mistaking a slow Playwright connection for a fix.
    const reopen = new MutationObserver(() => {
      const button = document.querySelector(".shot-resume");
      if (!button) return;
      reopen.disconnect();
      button.click();
    });
    reopen.observe(document.body, { childList: true, subtree: true });
    document.querySelector(".shot-top button").click();
    return { width: crop?.w, height: crop?.h, pending };
  });
  must(pending.width === 400 && pending.height === 225 && pending.pending, "crop was not committed and waiting on its debounce");
  await page.waitForFunction((canvas) => {
    const current = document.querySelector("canvas.shot-canvas");
    return !!current && current !== canvas;
  }, old, { timeout: 30000 });
  const crop = await page.evaluate(() => window.__shot.doc().crop);
  must(crop?.w === 400 && crop?.h === 225, "Continue editing reopened without the crop: " + JSON.stringify(crop));
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const popup = page.getByRole("dialog", { name: "Export" });
  await popup.locator("[data-size]").filter({ hasText: /KB|MB/ }).waitFor({ timeout: 30000 });
  const { name, bytes } = await clickDownload(page, popup.getByRole("button", { name: /^Save PNG/ }));
  const meta = await sharp(bytes).metadata();
  must(name.endsWith(".png") && meta.format === "png" && meta.width === 400 && meta.height === 225, "resumed crop exported the wrong output dimensions");
  return "immediate resume retained 400 × 225 crop and exported matching PNG";
}

async function pdfHandoff(page, slug) {
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([300, 240]);
  sheet.drawText("Editorial review test");
  const field = doc.getForm().createTextField("review_note");
  field.addToPage(sheet, { x: 30, y: 30, width: 200, height: 30 });
  field.setText("Ready for review");
  await open(page, "/en/edit-pdf");
  await page.locator('main input[type=file]').first().setInputFiles({ name: pdfName, mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
  await page.locator(".pe2-page[data-ready] .pe2-canvas").first().waitFor({ timeout: 45000 });
  await page.locator("[data-save]").click();
  const link = page.locator('.ws-next-grid a[href$="/' + slug + '"]');
  await link.click({ timeout: 45000 });
  await page.waitForURL("**/en/" + slug, { timeout: 20000 });
  await page.locator('main [data-view="work"]').waitFor({ state: "attached", timeout: 20000 });
  if (slug === "ocr-pdf") {
    await page.getByText(pdfName, { exact: true }).first().waitFor();
  } else {
    const stage = page.locator("[data-stage]");
    await stage.locator("img").first().waitFor({ timeout: 35000 });
    if (slug === "pdf-forms") {
      const value = await stage.locator("input").first().inputValue();
      must(value === "Ready for review", "the form field in the handed-off copy was not preserved: " + value);
    }
  }
  return "continued with the saved PDF and no re-upload";
}

const cases = [
  ["photo editor: Same as original keeps cropped AVIF alpha", photoAvif, true],
  ["photo editor: unavailable AVIF encoder announces PNG fallback and retains alpha", (p) => photoAvif(p, true), true],
  ["image editor: a quick close and recent resume keep the exported crop", recentCrop, false],
  ...["ocr-pdf", "redact-pdf", "pdf-forms"].map((slug) => ["pdf editor: hand off saved PDF to " + slug, (page) => pdfHandoff(page, slug), false]),
];
for (const engine of engines()) {
  const browser = await launch(engine);
  try {
    for (const [name, testCase, phone] of cases.filter(([name]) => !only || only.test(name))) {
      await results.test(engine, name, async () => {
        const ctx = await browser.newContext({ viewport: phone ? { width: 360, height: 700 } : { width: 1280, height: 900 },
          ...(phone ? { hasTouch: true, isMobile: engine !== "firefox" } : {}),
          ...(name.includes("announces PNG fallback") ? { serviceWorkers: "block" } : {}), acceptDownloads: true });
        try { return await testCase(await ctx.newPage()); } finally { await ctx.close(); }
      });
    }
  } finally { await browser.close(); }
}
process.exitCode = results.finish() ? 1 : 0;
server?.kill();
