// Edit PDF: a picture of the page edited in the image editor and put back (M2).
//  - drawn once on its page: the page's drawing (its content stream) is byte for byte the same,
//    only the picture its name points to changes; another page drawing the same picture keeps it
//  - drawn twice on one page: only the edited drawing's name changes in the stream
//  - a see-through picture keeps its transparency (a soft mask); a crop goes back as
//    transparency, so the picture stays exactly where it was
//  - the saved file passes qpdf --check
//
//   npm run build:static && node scripts/serve-static.mjs out 3209 &
//   BASE_URL=http://localhost:3209 node tests/e2e/pdf-image.mjs chromium
import { PDFDocument, PDFName, PDFRawStream, PDFArray, StandardFonts, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } from "pdf-lib";
import { inflateSync } from "node:zlib";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { base, open, pick, suite } from "./kit.mjs";
import { load } from "../lib/load.mjs";

const tmp = mkdtempSync(join(tmpdir(), "e2e-pdfimage-"));
const { qpdfReport } = await load("qpdf");
const ok = (c, what) => { if (!c) throw new Error(what); };

// The fixture: page 1 draws /Logo (a JPEG) once; page 2 draws the same /Logo once and /Pic (a PNG
// with an alpha channel: a soft mask in the PDF) twice.
async function fixture() {
  const W = 240, H = 160, rgb = Buffer.alloc(W * H * 3), rgba = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    rgb[i * 3] = x; rgb[i * 3 + 1] = 90 + y / 2; rgb[i * 3 + 2] = 200 - x / 2;
    rgba[i * 4] = 220; rgba[i * 4 + 1] = 60 + y; rgba[i * 4 + 2] = x; rgba[i * 4 + 3] = Math.hypot(x - W / 2, y - H / 2) < 70 ? 255 : 0;
  }
  const jpg = await sharp(rgb, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 90 }).toBuffer();
  const png = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
  const doc = await PDFDocument.create();
  const J = await doc.embedJpg(jpg), P = await doc.embedPng(png), font = await doc.embedFont(StandardFonts.Helvetica);
  const draw = (pg, name, x, y) => pg.pushOperators(pushGraphicsState(), concatTransformationMatrix(W, 0, 0, H, x, y), drawObject(name), popGraphicsState());
  const p1 = doc.addPage([600, 800]);
  p1.drawText("A page with one picture", { x: 50, y: 740, size: 18, font });
  p1.node.setXObject(PDFName.of("Logo"), J.ref);
  draw(p1, "Logo", 100, 420);
  const p2 = doc.addPage([600, 800]);
  p2.drawText("The same picture, and another drawn twice", { x: 50, y: 740, size: 18, font });
  p2.node.setXObject(PDFName.of("Logo"), J.ref);
  p2.node.setXObject(PDFName.of("Pic"), P.ref);
  draw(p2, "Logo", 100, 500);
  draw(p2, "Pic", 60, 200);
  draw(p2, "Pic", 320, 200);
  const path = join(tmp, "pictures.pdf");
  writeFileSync(path, await doc.save({ useObjectStreams: false }));
  return path;
}

// A page's drawing, decoded (its content streams joined).
function contentOf(doc, i) {
  const page = doc.getPages()[i], c = page.node.Contents();
  const parts = c instanceof PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
  return Buffer.concat(parts.map((s) => {
    const f = s.dict.get(PDFName.of("Filter"))?.toString() ?? "";
    return /FlateDecode/.test(f) ? inflateSync(Buffer.from(s.contents)) : Buffer.from(s.contents);
  })).toString("latin1");
}
const xobj = (doc, i, name) => doc.getPages()[i].node.Resources().lookup(PDFName.of("XObject")).get(PDFName.of(name));
const tokens = (s) => s.split(/\s+/).filter(Boolean);

async function openEditor(page, file) {
  if (page.url().startsWith(base)) {
    await page.goto(`${base}/en/privacy`, { waitUntil: "domcontentloaded" }).catch(() => {});
    await page.evaluate(async () => { sessionStorage.clear(); await new Promise((r) => { const q = indexedDB.deleteDatabase("allkit-pdfedit"); q.onsuccess = q.onerror = q.onblocked = () => r(); }); }).catch(() => {});
  }
  await open(page, "/en/edit-pdf");
  await pick(page, [file]);
  await page.locator(".pe2-page[data-ready] .pe2-canvas").first().waitFor({ timeout: 30000 });
  await page.locator(".pe2-page [data-content=text]").first().waitFor({ timeout: 30000 });
}
const settle = (page) => page.waitForFunction(() => !document.querySelector(".pe2[data-busy]"), null, { timeout: 30000 });
async function saveFile(page) {
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), (async () => {
    await page.locator("[data-save]").click();
    const btn = page.getByRole("button", { name: /download/i }).or(page.getByRole("link", { name: /download/i })).first();
    await btn.waitFor({ timeout: 60000 }).catch(() => {});
    if (await btn.count()) await btn.click().catch(() => {});
  })()]);
  const path = join(tmp, `${Date.now()}-${dl.suggestedFilename()}`);
  await dl.saveAs(path);
  return new Uint8Array(readFileSync(path));
}
// Picks a picture of the page, opens it in the image editor, makes `edit`, puts it back.
async function editPicture(page, pageNo, nth, edit) {
  // (A page's pictures are put on it once it's in view.)
  const pg = page.locator(".pe2-page").nth(pageNo);
  await pg.scrollIntoViewIfNeeded();
  const img = pg.locator("[data-content=image]").nth(nth);
  await img.waitFor({ timeout: 30000 });
  await img.scrollIntoViewIfNeeded();
  const b = await img.boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.getByRole("button", { name: "Edit picture" }).click();
  await page.locator(".shot canvas.shot-canvas").waitFor({ timeout: 30000 });
  await page.waitForFunction(() => window.__shot?.doc()?.w > 0, null, { timeout: 30000 });
  await edit();
  await page.getByRole("button", { name: "Put back in the PDF" }).click();
  await page.locator(".shot").waitFor({ state: "detached", timeout: 30000 });
  await settle(page);
}
// A drag across the middle of the picture in the image editor, in picture coordinates.
async function dragIn(page, [x0, y0], [x1, y1]) {
  const r = await page.locator(".shot-pane").boundingBox();
  const a = await page.evaluate(([x, y]) => window.__shot.stage.toScr(x, y), [x0, y0]), z = await page.evaluate(([x, y]) => window.__shot.stage.toScr(x, y), [x1, y1]);
  await page.mouse.move(r.x + a[0], r.y + a[1]); await page.mouse.down();
  await page.mouse.move(r.x + z[0], r.y + z[1], { steps: 8 }); await page.mouse.up();
}

await suite(async ({ browser, test }) => {
  const ctx = await browser.newContext({ acceptDownloads: true, locale: "en-US", viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on("dialog", (d) => void d.accept().catch(() => {}));
  const file = await fixture();
  const before = await PDFDocument.load(readFileSync(file));

  await test("a picture drawn once: edited and put back, the page's drawing untouched, the other page's copy kept", async () => {
    await openEditor(page, file);
    const tool0 = await page.locator(".pe2-tools [aria-pressed=true]").first().getAttribute("data-tool").catch(() => null);
    await editPicture(page, 0, 0, async () => {
      await page.keyboard.press("r");
      await dragIn(page, [40, 40], [200, 120]);
      // Keys in the image editor are its own: its undo and its tool keys leave the PDF editor alone.
      await page.keyboard.press("ControlOrMeta+z");
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await page.keyboard.press("e");
      await page.keyboard.press("Escape");
    });
    const tool1 = await page.locator(".pe2-tools [aria-pressed=true]").first().getAttribute("data-tool").catch(() => null);
    ok(tool1 === tool0, `the PDF editor's tool changed from ${tool0} to ${tool1} by keys pressed in the image editor`);
    const out = await saveFile(page), after = await PDFDocument.load(out);
    ok(contentOf(after, 0) === contentOf(before, 0), "page 1's content stream changed");
    const was = xobj(before, 0, "Logo"), now = xobj(after, 0, "Logo"), other = xobj(after, 1, "Logo");
    ok(now.toString() !== was.toString(), `page 1's /Logo still points to ${was}`);
    ok(other.toString() === was.toString(), `page 2's /Logo moved to ${other}`);
    const im = after.context.lookup(now);
    ok(im instanceof PDFRawStream && im.dict.get(PDFName.of("Width")).asNumber() === 240 && im.dict.get(PDFName.of("Height")).asNumber() === 160, "the new picture isn't 240×160");
    ok(/DCTDecode/.test(im.dict.get(PDFName.of("Filter"))?.toString() ?? ""), "an opaque JPEG didn't go back as a JPEG");
    const r = await qpdfReport(new Uint8Array(out), (i) => ["--check", i]);
    ok(/No syntax or stream encoding errors/.test(r), `qpdf: ${r.slice(0, 200)}`);
    return `page 1 stream identical (${contentOf(after, 0).length} bytes); /Logo ${was} → ${now}; page 2 kept ${other}; qpdf ok`;
  });

  await test("a see-through picture drawn twice: only that drawing changes; cropped, it keeps its place and its transparency", async () => {
    await openEditor(page, file);
    await editPicture(page, 1, 1, async () => {
      // The crop frame starts round the whole picture: its corners dragged in.
      await page.keyboard.press("c");
      await dragIn(page, [0, 0], [60, 30]);
      await dragIn(page, [240, 160], [200, 140]);
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => !!window.__shot.doc().crop, null, { timeout: 10000 });
    });
    const out = await saveFile(page), after = await PDFDocument.load(out);
    const a = tokens(contentOf(before, 1)), b = tokens(contentOf(after, 1));
    ok(a.length === b.length, `page 2's stream has ${b.length} tokens, was ${a.length}`);
    const diff = a.map((x, i) => [x, b[i]]).filter(([x, y]) => x !== y);
    ok(diff.length === 1 && diff[0][0] === "/Pic", `page 2's stream changed in ${JSON.stringify(diff)}`);
    const name = diff[0][1].slice(1), ref = xobj(after, 1, name), im = after.context.lookup(ref);
    ok(xobj(after, 1, "Pic").toString() === xobj(before, 1, "Pic").toString(), "the other drawing's /Pic moved");
    ok(im.dict.get(PDFName.of("Width")).asNumber() === 240 && im.dict.get(PDFName.of("Height")).asNumber() === 160, "the cropped picture isn't its full 240×160 (its place would move)");
    const sm = after.context.lookup(im.dict.get(PDFName.of("SMask")));
    ok(sm instanceof PDFRawStream, "no soft mask: transparency lost");
    const alpha = inflateSync(Buffer.from(sm.contents)), at = (x, y) => alpha[y * 240 + x];
    // Inside the crop and the circle: solid. Inside the circle, outside the crop: clear. Outside the circle: clear, as it was.
    ok(at(120, 80) === 255 && at(55, 80) === 0 && at(5, 5) === 0, `alpha at the middle ${at(120, 80)}, left of the crop ${at(55, 80)}, corner ${at(5, 5)}`);
    const r = await qpdfReport(new Uint8Array(out), (i) => ["--check", i]);
    ok(/No syntax or stream encoding errors/.test(r), `qpdf: ${r.slice(0, 200)}`);
    return `one token changed: /Pic → ${diff[0][1]}; soft mask kept, crop as transparency; qpdf ok`;
  });
  await ctx.close();
});
