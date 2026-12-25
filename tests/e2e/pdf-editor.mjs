// Edit PDF (components/pdfedit) in a real browser, on the corpus of real kinds of PDF.
//  - picking text changes nothing on screen (0 pixels, 0 layout shift); typing shows the file
//    as it will be saved; the saved file has the new text in its own font and passes qpdf
//  - undo / redo, and edits kept on the device and offered back after a reload
//  - pictures moved and deleted, shapes recoloured; text, drawing, rectangle, white-out and a
//    link added; pages turned, added and deleted
//  - one screen at 1000×650, the phone layout at 390×844 with pinch to zoom
//  - the 200-page file: opening, scrolling frame times, an edit on page 150
//  - a scanned page read and one of its lines retyped
//  - Arabic (joining forms, bidi), a Shift-JIS CMap, vertical text and a Type 1 program retyped
//    in their own fonts (STILLS=<dir> saves one picture of each)
//
//   npm run build:static && node scripts/serve-static.mjs out 3202 &
//   node tests/e2e/pdf-editor.mjs chromium
import { PDFDocument, PDFName, PDFArray } from "pdf-lib";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { base, dict, open, pick, suite } from "./kit.mjs";
import { makeCorpus, cjkPdf, verticalPdf, type1ProgramPdf } from "../pdfedit/corpus.mjs";
import { load } from "../lib/load.mjs";

const t = dict("en");
const tmp = mkdtempSync(join(tmpdir(), "e2e-pdfedit-"));
const C = await makeCorpus(join(tmp, "corpus"));
const { qpdfReport } = await load("qpdf");

const textOf = async (bytes, pageNo = 1) => {
  const pdf = await getDocument({ data: new Uint8Array(bytes), verbosity: 0, cMapUrl: join(process.cwd(), "node_modules/pdfjs-dist/cmaps/"), cMapPacked: true }).promise;
  const s = (await (await pdf.getPage(pageNo)).getTextContent()).items.map((i) => i.str).join("").replace(/\s+/g, "");
  await pdf.loadingTask?.destroy?.();
  return s;
};
const has = (txt, s) => txt.includes(s.replace(/\s+/g, ""));
const ok = (c, what) => { if (!c) throw new Error(what); };
async function qpdfOk(bytes) {
  const r = await qpdfReport(new Uint8Array(bytes), (i) => ["--check", i]);
  ok(/No syntax or stream encoding errors/.test(r), `qpdf: ${r.slice(0, 200)}`);
}
async function links(bytes) {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().reduce((n, p) => { const a = p.node.lookup(PDFName.of("Annots")); return n + (a instanceof PDFArray ? a.size() : 0); }, 0);
}
const raw = async (png) => { const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, w: info.width, h: info.height }; };
const pxDiff = (a, b) => { let n = 0; for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) n++; return n; };

async function openEditor(page, file, { keep = false } = {}) {
  // a fresh start: no work carried over from the tab's last visit (lib/session, kept when the
  // editor page is left), and no edits kept on the device unless the test wants them back
  if (page.url().startsWith(base)) {
    await page.goto(`${base}/en/privacy`, { waitUntil: "domcontentloaded" }).catch(() => {});
    await page.evaluate(async (k) => {
      sessionStorage.clear();
      if (!k) await new Promise((r) => { const q = indexedDB.deleteDatabase("allkit-pdfedit"); q.onsuccess = q.onerror = q.onblocked = () => r(); });
    }, keep).catch(() => {});
  }
  await open(page, "/en/edit-pdf");
  await pick(page, [file]);
  await page.locator(".pe2-page[data-ready] .pe2-canvas").first().waitFor({ timeout: 30000 });
  await page.locator(".pe2-page [data-content=text]").first().waitFor({ timeout: 30000 });
  // the editor settles into place under the header (one scroll after it opens): wait until it stops moving
  await page.waitForFunction(() => { const t = Math.round(document.querySelector(".pe2").getBoundingClientRect().top) + ":" + scrollY; const same = window.__pe2Top === t; window.__pe2Top = t; return same; }, null, { polling: 250, timeout: 10000 });
  // and painted: before its first frame a click falls through the opening animation to the panel
  // behind (no person is that fast; a quick machine's test is)
  await page.waitForFunction(() => { const t = document.querySelector(".pe2-page [data-content=text]"), r = t?.getBoundingClientRect(); return !!r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest("[data-content]") === t; }, null, { polling: "raf", timeout: 10000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
async function saveFile(page) {
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), (async () => {
    await page.locator("[data-save]").click();
    // the result screen's download button
    const btn = page.getByRole("button", { name: /download/i }).or(page.getByRole("link", { name: /download/i })).first();
    await btn.waitFor({ timeout: 60000 }).catch(() => {});
    if (await btn.count()) await btn.click().catch(() => {});
  })()]);
  const path = join(tmp, `${Date.now()}-${dl.suggestedFilename()}`);
  await dl.saveAs(path);
  return new Uint8Array(readFileSync(path));
}
// clicks the middle of an element without scrolling anything (the editor is one screen)
async function tap(page, loc) {
  const b = await loc.boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}
// the visible part of the first page, as pixels (an element screenshot would scroll it)
async function pageShot(page) {
  const clip = await page.evaluate(() => {
    const a = document.querySelector(".pe2-page").getBoundingClientRect(), s = document.querySelector(".pe2-scroll").getBoundingClientRect();
    const x = Math.max(a.left, s.left), y = Math.max(a.top, s.top);
    return { x, y, width: Math.min(a.right, s.right) - x, height: Math.min(a.bottom, s.bottom) - y };
  });
  return raw(await page.screenshot({ clip }));
}
// A tool of the toolbar, from under More tools when it's tucked away there.
async function toolButton(page, key) {
  const b = page.locator(".pe2-tools").getByRole("button", { name: t[key], exact: true });
  if (!(await b.count())) await page.locator(".pe2-more").click();
  return b;
}
// waits for the edited file to be on the page (no edit or render pending)
const settle = (page) => page.waitForFunction(() => !document.querySelector(".pe2[data-busy]") && !document.querySelector("[data-text-editing]"), null, { timeout: 30000 });

await suite(async ({ name, browser, test: run }) => {
  const only = process.env.PDF_EDITOR_ONLY ? new RegExp(process.env.PDF_EDITOR_ONLY) : null;
  const test = (label, fn) => !only || only.test(label) ? run(label, fn) : Promise.resolve();
  const ctx = await browser.newContext({ acceptDownloads: true, locale: "en-US", viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  // leaving a page with edits asks first: yes
  page.on("dialog", (d) => void d.accept().catch(() => {}));
  await page.addInitScript(() => {
    window.__shifts = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__shifts += e.value; }).observe({ type: "layout-shift", buffered: true });
  });

  await test("picking text moves nothing; typing shows the file itself; saved in its own font", async () => {
    await openEditor(page, C.report);
    const para = page.locator("[data-content=text]").nth(2);
    await page.mouse.move(5, 5);
    await page.addStyleTag({ content: ".pe2-caret{visibility:hidden!important}.pe2-hit{outline:none!important}" });
    const boxesBefore = await page.$$eval(".pe2-page", (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }));
    const shotA = await pageShot(page);
    const shiftsA = await page.evaluate(() => window.__shifts);
    const b = await para.boundingBox();
    await page.mouse.click(b.x + b.width - 2, b.y + b.height - 3);
    await page.locator("[data-text-editing]").waitFor({ state: "attached" });
    await page.mouse.move(5, 5);
    await page.waitForTimeout(300);
    const shotB = await pageShot(page);
    const changed = pxDiff(shotA, shotB);
    const boxesAfter = await page.$$eval(".pe2-page", (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }));
    const shift = (await page.evaluate(() => window.__shifts)) - shiftsA;
    ok(changed === 0, `${changed} pixels changed on picking the paragraph`);
    ok(JSON.stringify(boxesAfter) === JSON.stringify(boxesBefore), `pages moved: ${JSON.stringify(boxesBefore[0])} -> ${JSON.stringify(boxesAfter[0])}`);
    ok(shift < 0.001, `layout shift ${shift}`);
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" Zürich €42 œuvre.", { delay: 20 });
    await page.locator(".pe2-live[data-live] canvas").waitFor({ timeout: 15000 });
    await page.locator("[data-borrowed]").waitFor({ timeout: 15000 });
    await page.keyboard.press("Escape");
    await settle(page);
    const saved = await saveFile(page);
    await qpdfOk(saved);
    const txt = await textOf(saved);
    ok(has(txt, "founded. Zürich €42 œuvre."), `text: ${txt.slice(0, 300)}`);
    ok(await links(saved) === 1, "link lost");
    return `0 px changed on pick, layout shift ${shift.toFixed(4)}`;
  });

  // A paragraph set in another font from the panel (a served face), then made italic: saved
  // in that face's italic cut, the words unchanged.
  await test("a paragraph's font changed from the panel and made italic; saved in that face", async () => {
    await openEditor(page, C.report);
    const para = page.locator("[data-content=text]").nth(2);
    const b = await para.boundingBox();
    await page.mouse.click(b.x + b.width - 2, b.y + b.height - 3);
    await page.locator("[data-text-editing]").waitFor({ state: "attached" });
    await page.locator(".pe2-insp-body select").first().selectOption({ label: `${t["pe2.faceSerif"]} (Tinos)` });
    await page.getByRole("button", { name: t["pe2.italic"], exact: true }).click();
    await page.locator(".pe2-live[data-live] canvas").waitFor({ timeout: 15000 });
    await page.keyboard.press("Escape");
    await settle(page);
    const saved = await saveFile(page);
    await qpdfOk(saved);
    const doc = await PDFDocument.load(saved);
    const names = [];
    doc.context.enumerateIndirectObjects().forEach(([, o]) => { const n = o?.get?.(PDFName.of("BaseFont")); if (n) names.push(n.toString()); });
    ok(names.some((n) => /AllKit-tinos.*Italic/i.test(n)), `no Tinos italic in the file: ${names.join(", ")}`);
    return `fonts: ${names.filter((n) => /AllKit/.test(n)).join(", ")}`;
  });

  await test("undo and redo step through edits; edits are kept and offered back after a reload", async () => {
    await openEditor(page, C.shapes);
    const para = page.locator("[data-content=text]").nth(1);
    const b = await para.boundingBox();
    await page.mouse.click(b.x + 5, b.y + 3);
    await page.locator("[data-text-editing]").waitFor({ state: "attached" });
    await page.keyboard.press("Control+a");
    await page.keyboard.type("Fresh words for this paragraph.");
    await page.keyboard.press("Escape");
    await settle(page);
    const label = () => page.locator("[data-content=text]").nth(1).getAttribute("aria-label");
    ok((await label()).includes("Fresh words"), `after edit: ${await label()}`);
    await page.getByRole("button", { name: t["pe2.undo"], exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll("[data-content=text]")].some((e) => e.getAttribute("aria-label").includes("Quarterly")));
    await page.getByRole("button", { name: t["pe2.redo"], exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll("[data-content=text]")].some((e) => e.getAttribute("aria-label").includes("Fresh words")));
    // reload: the edit is offered back
    await page.waitForTimeout(500);
    await page.evaluate(() => { window.onbeforeunload = null; });
    await openEditor(page, C.shapes, { keep: true });
    await page.getByRole("button", { name: t["pe2.restore"] }).click();
    await page.waitForFunction(() => [...document.querySelectorAll("[data-content=text]")].some((e) => e.getAttribute("aria-label").includes("Fresh words")), null, { timeout: 20000 });
    await page.getByRole("button", { name: t["pe2.undo"], exact: true }).click();
    await settle(page);
  });

  await test("pictures move and go, shapes recolour; text, drawing, box, white-out and link added", async () => {
    let step = "open";
    try {
    await openEditor(page, C.shapes);
    const img = page.locator("[data-content=image]").first();
    await tap(page, img);
    const frame = page.locator(".pe2-frame");
    // (a first click can land while the page is still being put in place under the header: once more)
    await frame.waitFor({ timeout: 3000 }).catch(async () => { await tap(page, img); await frame.waitFor(); });
    const b = await img.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 40, b.y + b.height / 2 + 30, { steps: 6 });
    await page.mouse.up();
    await settle(page);
    step = "picture moved";
    await page.waitForFunction(([x, y]) => { const r = document.querySelector("[data-content=image]")?.getBoundingClientRect(); return r && Math.abs(r.x - x) < 2 && Math.abs(r.y - y) < 2; }, [b.x + 40, b.y + 30], { timeout: 15000 }).catch(async (e) => { const r = await page.locator("[data-content=image]").first().boundingBox(); throw new Error(`${e.message.split("\n")[0]}: from ${JSON.stringify(b)} to ${JSON.stringify(r)}`); });
    step = "recolour";
    // the navy rectangle turns red
    const shapes = page.locator("[data-content=path]");
    await tap(page, shapes.first());
    await page.getByRole("button", { name: `${t["pe2.fill"]}: ${t["color.red"]}`, exact: true }).click();
    await settle(page);
    step = "delete";
    // a shape deleted with the key
    // (the page's shapes as the recoloured file shows them, once that has settled)
    let n = await shapes.count();
    for (let k = 0; k < 10; k++) { await page.waitForTimeout(200); const m = await shapes.count(); if (m === n) break; n = m; }
    await tap(page, shapes.nth(1));
    await frame.waitFor({ timeout: 5000 }).catch(async () => { await tap(page, shapes.nth(1)); await frame.waitFor(); });
    await page.keyboard.press("Delete");
    await settle(page);
    await page.waitForFunction((k) => document.querySelectorAll("[data-content=path]").length === k - 1, n);
    step = "add text";
    // add text
    const pg = await page.locator(".pe2-page").first().boundingBox();
    await page.getByRole("button", { name: t["pe2.toolText"], exact: true }).click();
    const view = await page.locator(".pe2-scroll").boundingBox();
    await page.mouse.click(pg.x + pg.width * 0.15, Math.min(pg.y + pg.height * 0.9, view.y + view.height - 30));
    await page.locator("[data-text-editing]").waitFor({ state: "attached" });
    await page.keyboard.type("Added below, in the page's font");
    await page.keyboard.press("Escape");
    await settle(page);
    // draw, rectangle, white-out
    // points on the part of the page that's in view
    const vis = await page.locator(".pe2-scroll").boundingBox();
    const top = Math.max(pg.y, vis.y), span = Math.min(pg.y + pg.height, vis.y + vis.height) - top;
    pg.y = top; pg.height = span;
    const drag = async (tool, x0, y0, x1, y1) => {
      await (await toolButton(page, tool)).click();
      await page.mouse.move(pg.x + x0 * pg.width, pg.y + y0 * pg.height);
      await page.mouse.down();
      await page.mouse.move(pg.x + ((x0 + x1) / 2) * pg.width, pg.y + y1 * pg.height, { steps: 4 });
      await page.mouse.move(pg.x + x1 * pg.width, pg.y + y1 * pg.height, { steps: 4 });
      await page.mouse.up();
      await settle(page);
    };
    step = "drag tools";
    await drag("pe2.toolDraw", 0.6, 0.85, 0.8, 0.8);
    await drag("pe2.toolRect", 0.6, 0.9, 0.75, 0.95);
    await drag("pe2.toolWhiteout", 0.1, 0.86, 0.7, 0.88); // the footnote
    await drag("pe2.toolLink", 0.1, 0.1, 0.4, 0.14);
    await page.getByRole("textbox", { name: t["pe2.linkTo"] }).fill("allkit.site");
    await page.getByRole("button", { name: t["pe2.addLink"] }).click();
    await settle(page);
    const saved = await saveFile(page);
    await qpdfOk(saved);
    const txt = await textOf(saved);
    ok(has(txt, "Added below, in the page's font"), txt.slice(-200));
    ok(await links(saved) === 1, "link");
    const doc = await PDFDocument.load(saved);
    ok(doc.getPageCount() === 1, "pages");
    } catch (e) { await page.screenshot({ path: join(tmp, "pictures-fail.png") }); throw new Error(`${step}: ${e.message} (${join(tmp, "pictures-fail.png")}, busy ${await page.locator(".pe2[data-busy]").count()}, editing ${await page.locator("[data-text-editing]").count()})`); }
  });

  await test("picture drag saves the pointer release even when the last move is coalesced", async () => {
    const fixture = await PDFDocument.create();
    const first = fixture.addPage([612, 792]);
    first.drawText("Picture drag release fixture", { x: 62, y: 695, size: 16 });
    const png = await sharp({ create: { width: 100, height: 80, channels: 3, background: "#ec0d52" } }).png().toBuffer();
    first.drawImage(await fixture.embedPng(png), { x: 75, y: 420, width: 191, height: 115 });
    const file = join(tmp, "drag-release.pdf");
    writeFileSync(file, await fixture.save());
    const position = async (bytes) => {
      const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
      try {
        const p = await (await task.promise).getPage(1);
        const ops = await p.getOperatorList();
        let m = [1, 0, 0, 1, 0, 0];
        const stack = [];
        for (const [i, op] of ops.fnArray.entries()) {
          if (op === OPS.save) stack.push(m);
          else if (op === OPS.restore) m = stack.pop() ?? [1, 0, 0, 1, 0, 0];
          else if (op === OPS.transform) {
            const [a,b,c,d,x,y] = m, [e,f,g,h,j,k] = ops.argsArray[i];
            m = [a*e+c*f,b*e+d*f,a*g+c*h,b*g+d*h,a*j+c*k+x,b*j+d*k+y];
          } else if (op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject) return m;
        }
        throw new Error("No painted image in downloaded PDF");
      } finally { await task.destroy(); }
    };

    const move = async (omitLastMove) => {
      await openEditor(page, file);
      const image = page.locator("[data-content=image]").first();
      await tap(page, image);
      await page.locator(".pe2-frame").waitFor();
      const b = await image.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
      if (omitLastMove) {
        // A capturing listener keeps the final move from React, not the native pointerup.
        await page.evaluate((right) => document.addEventListener("pointermove", (event) => {
          if (event.buttons === 1 && event.clientX >= right) event.stopImmediatePropagation();
        }, true), x + 39);
      }
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 40, y + 30, { steps: 6 });
      await page.mouse.up();
      await page.waitForFunction((left) => (document.querySelector("[data-content=image]")?.getBoundingClientRect().x ?? -Infinity) > left + 25, b.x);
      await settle(page);
      return await position(await saveFile(page));
    };

    const before = await position(readFileSync(file));
    const normal = await move(false);
    const coalesced = await move(true);
    ok(normal[4] - before[4] > 20 && before[5] - normal[5] > 15, `baseline drag did not move the saved image: ${before} → ${normal}`);
    ok(normal.every((v, i) => Math.abs(v - coalesced[i]) < 0.1), `saved pointer release differs: normal ${normal}, coalesced ${coalesced}`);
    return `same saved image transform with and without final pointermove: ${coalesced.join(", ")}`;
  });

  await test("pages: turned, a blank page added, one deleted", async () => {
    await openEditor(page, C.report);
    await page.locator(".pe2-rail li").first().hover();
    await page.getByRole("button", { name: `${t["pe2.rotatePage"]} 1` }).click();
    await settle(page);
    await page.getByRole("button", { name: `${t["pe2.addPage"]} 1` }).click();
    await settle(page);
    await page.getByRole("button", { name: `${t["pe2.deletePage"]} 3` }).click();
    await settle(page);
    const saved = await saveFile(page);
    await qpdfOk(saved);
    const doc = await PDFDocument.load(saved);
    ok(doc.getPageCount() === 2, `pages ${doc.getPageCount()}`);
    ok(doc.getPages()[0].getRotation().angle === 90, "turn");
    ok(!(await textOf(saved, 2)).length, "page 2 should be the blank one");
    ok(doc.catalog.get(PDFName.of("Outlines")), "bookmarks lost");
  });

  await test("one screen at 1000×650: toolbar, rail, page and inspector in view", async () => {
    const p = await (await browser.newContext({ viewport: { width: 1000, height: 650 } })).newPage();
    await openEditor(p, C.report);
    await p.waitForTimeout(500);
    const m = await p.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return { shell: r(".pe2"), bar: r(".pe2-bar"), rail: r(".pe2-rail"), insp: r(".pe2-insp"), scroll: r(".pe2-scroll"), save: r("[data-save]"), h: innerHeight, w: innerWidth };
    });
    ok(m.shell.top >= 0 && m.shell.bottom <= m.h + 1, `shell ${m.shell.top}..${m.shell.bottom} of ${m.h}`);
    for (const k of ["bar", "rail", "insp", "scroll", "save"]) ok(m[k].bottom <= m.h + 1 && m[k].right <= m.w + 1 && m[k].width > 0, `${k} out of view`);
    await p.context().close();
    return `shell ${Math.round(m.shell.height)} px tall in a ${m.h} px window`;
  });

  await test("phone 390×844: no sideways scroll, a sheet for settings, pinch to zoom", async () => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const p = await c.newPage();
    await openEditor(p, C.report);
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    ok(wide <= 0, `${wide} px sideways overflow`);
    const pg = await p.locator(".pe2-page").first().boundingBox();
    ok(pg.width <= 390 && pg.width > 300, `page width ${pg.width}`);
    // touch gestures are sent through CDP (Chromium only); elsewhere the layout is checked alone
    const gestures = name === "chromium";
    // a finger dragged across text scrolls the page and picks nothing
    const cdp0 = gestures ? await c.newCDPSession(p) : null;
    if (cdp0) {
      const sy = () => p.evaluate(() => document.querySelector(".pe2-scroll").scrollTop);
      const y0 = await sy();
      const sw = await p.locator("[data-content=text]").nth(2).boundingBox();
      await cdp0.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: sw.x + 20, y: sw.y + 5 }] });
      for (let k = 1; k <= 8; k++) await cdp0.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: sw.x + 20, y: sw.y + 5 - k * 25 }] });
      await cdp0.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await p.waitForTimeout(400);
      ok(!(await p.locator("[data-text-editing]").count()), "a swipe picked the paragraph");
      ok((await sy()) > y0, "the swipe didn't scroll");
    }
    await p.evaluate(() => { document.querySelector(".pe2-scroll").scrollTop = 0; });
    await p.waitForTimeout(200);
    const para = p.locator("[data-content=text]").nth(2);
    const b = await para.boundingBox();
    // (desktop WebKit makes no click of a synthetic tap: a click there)
    if (gestures) await p.touchscreen.tap(b.x + 10, b.y + 5); else await p.mouse.click(b.x + 10, b.y + 5);
    await p.locator("[data-text-editing]").waitFor({ state: "attached" });
    await p.waitForTimeout(400);
    const sheet = await p.locator(".pe2-insp").boundingBox();
    ok(sheet.y + sheet.height <= 844 + 1 && sheet.y > 300, `sheet at ${sheet.y}`);
    await p.keyboard.type(" ok");
    await p.getByRole("button", { name: t["pe2.done"] }).click();
    await p.waitForFunction(() => !document.querySelector("[data-text-editing]") && !document.querySelector(".pe2[data-busy]"));
    if (!gestures) { await c.close(); return `page ${Math.round(pg.width)} px wide; sheet docked at the bottom; swipe and pinch not sent (no touch input outside Chromium)`; }
    // pinch: two fingers apart
    const cdp = await c.newCDPSession(p);
    const cx = 195, cy = 500;
    const pts = (d) => [{ x: cx - d, y: cy, id: 0 }, { x: cx + d, y: cy, id: 1 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pts(40) });
    for (const d of [60, 80, 100, 120]) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pts(d) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await p.waitForFunction((w) => document.querySelector(".pe2-page").getBoundingClientRect().width > w * 1.5, pg.width);
    await c.close();
    return `page ${Math.round(pg.width)} px wide; sheet docked at the bottom; pinch zoomed`;
  });

  if (name === "firefox") await test("phone Done stays put while a fallback glyph arrives", async () => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const p = await c.newPage();
    try {
      await p.addInitScript(() => {
        window.__phoneHeldStandins = [];
        window.__phoneApplySent = false;
        window.__releasePhoneStandins = () => {
          const held = window.__phoneHeldStandins;
          window.__phoneHeldStandins = null;
          for (const send of held ?? []) send();
        };
        const NativeWorker = window.Worker;
        window.Worker = class extends NativeWorker {
          postMessage(message, ...args) {
            if (message?.job === "pdfedit") {
              if (message.req?.cmd === "apply") window.__phoneApplySent = true;
              if (message.req?.cmd === "standin" && window.__phoneHeldStandins) {
                window.__phoneHeldStandins.push(() => super.postMessage(message, ...args));
                return;
              }
            }
            super.postMessage(message, ...args);
          }
        };
      });
      await openEditor(p, C.report);
      const paragraph = p.locator("[data-content=text]").nth(2);
      await paragraph.waitFor();
      const origin = await paragraph.boundingBox();
      ok(origin, "the subset-font paragraph was not rendered");
      await p.mouse.click(origin.x + 10, origin.y + 5);
      await p.locator("[data-text-editing]").waitFor({ state: "attached" });
      await p.keyboard.type(" ok"); // The subset font needs a borrowed glyph.
      await p.waitForFunction(() => window.__phoneHeldStandins?.length > 0);
      const done = p.getByRole("button", { name: t["pe2.done"], exact: true });
      await done.click({ trial: true });
      const before = await done.boundingBox();
      ok(before, "Done was not rendered");
      const { x, y } = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
      await p.mouse.move(x, y);
      await p.mouse.down();
      try {
        await p.evaluate(() => window.__releasePhoneStandins());
        await p.locator("[data-borrowed]").waitFor();
        const stillDone = await done.evaluate((button, { x, y }) => button.contains(document.elementFromPoint(x, y)), { x, y });
        ok(stillDone, "late fallback note displaced Done between pointerdown and pointerup");
      } finally { await p.mouse.up(); }
      await settle(p);
      ok(await p.evaluate(() => window.__phoneApplySent), "the normal Done action did not apply the edit");
      return "late font note rendered without moving the native Done target";
    } finally { await c.close(); }
  });

  await test("200 pages: opens, scrolls smoothly, an edit on page 150", async () => {
    // Measure the browser's idle display cadence before opening the editor.
    // Some headless runners deliver 30 Hz frames even on a blank page.
    await page.goto("about:blank");
    const idleFrame = await page.evaluate(async () => {
      const deltas = [];
      await new Promise((done) => {
        let last;
        const frame = (now) => {
          if (last !== undefined) deltas.push(now - last);
          last = now;
          if (deltas.length < 36) requestAnimationFrame(frame);
          else done();
        };
        requestAnimationFrame(frame);
      });
      deltas.sort((a, b) => a - b);
      return deltas[deltas.length >> 1];
    });
    const t0 = Date.now();
    await openEditor(page, C.big);
    const openMs = Date.now() - t0;
    const frames = await page.evaluate(async () => {
      const sc = document.querySelector(".pe2-scroll");
      const deltas = [];
      let last = performance.now();
      await new Promise((done) => {
        const step = () => {
          const now = performance.now();
          deltas.push(now - last);
          last = now;
          sc.scrollTop += 120;
          if (deltas.length < 240) requestAnimationFrame(step); else done();
        };
        requestAnimationFrame(step);
      });
      deltas.sort((a, b) => a - b);
      return { median: deltas[deltas.length >> 1], p95: deltas[Math.floor(deltas.length * 0.95)] };
    });
    await page.locator('[data-page="149"]').scrollIntoViewIfNeeded();
    await page.locator('[data-page="149"] [data-content=text]').nth(1).waitFor({ timeout: 20000 });
    const para = page.locator('[data-page="149"] [data-content=text]').nth(1);
    const b = await para.boundingBox();
    const t1 = Date.now();
    await page.mouse.click(b.x + 5, b.y + 3);
    await page.locator("[data-text-editing]").waitFor({ state: "attached" });
    await page.keyboard.press("Control+a");
    await page.keyboard.type("Edited on page 150.");
    await page.keyboard.press("Escape");
    await settle(page);
    const editMs = Date.now() - t1;
    const saved = await saveFile(page);
    ok(has(await textOf(saved, 150), "Edited on page 150."), "edit not saved");
    // Keep the original budget on 60 Hz and the absolute tail-latency gate
    // on every runner. At 30 Hz the median must stay near its idle cadence.
    const medianBudget = idleFrame <= 20 ? 20 : Math.min(42, idleFrame * 1.2);
    ok(idleFrame <= 36 && frames.median < medianBudget && frames.p95 < 50,
      `idle ${idleFrame.toFixed(1)} ms, frame times ${JSON.stringify(frames)}`);
    return `open ${openMs} ms; idle ${idleFrame.toFixed(1)} ms; scroll frames median ${frames.median.toFixed(1)} ms, p95 ${frames.p95.toFixed(1)} ms; edit+commit ${editMs} ms`;
  });

  for (const [w, h] of [[1280, 900], [390, 844]]) {
    await test(`dragging a picture moves nothing else: window and page stay put (${w} wide)`, async () => {
      const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      const p = await c.newPage();
      try {
        await openEditor(p, C.report);
        const img = p.locator("[data-content=image]").first();
        await img.scrollIntoViewIfNeeded();
        await p.waitForTimeout(300);
        const where = () => p.evaluate(() => { const r = document.querySelector(".pe2-page").getBoundingClientRect(); return [scrollY, document.querySelector(".pe2-scroll").scrollTop, Math.round(r.x), Math.round(r.y)].join(","); });
        await tap(p, img);
        await p.locator(".pe2-frame").waitFor();
        const b = await img.boundingBox();
        const before = await where();
        await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        await p.mouse.down();
        const seen = [];
        for (let k = 1; k <= 12; k++) { await p.mouse.move(b.x + b.width / 2 + k * 8, b.y + b.height / 2 + k * 6); seen.push(await where()); }
        await p.mouse.up();
        await settle(p);
        seen.push(await where());
        const moved = seen.filter((x) => x !== before);
        ok(!moved.length, `window or page moved while dragging: ${before} -> ${moved[0]}`);
        return `scrollY, scroll box and page box unchanged over ${seen.length} samples`;
      } finally { await c.close(); }
    });
  }

  await test("eraser, stamp, tick, cross, sticky note, and the pen's scribble and loop", async () => {
    let step = "open";
    try {
      await openEditor(page, C.shapes);
      const vis = await page.locator(".pe2-scroll").boundingBox();
      const pg0 = await page.locator(".pe2-page").first().boundingBox();
      const pg = { x: pg0.x, y: Math.max(pg0.y, vis.y), width: pg0.width, height: Math.min(pg0.y + pg0.height, vis.y + vis.height) - Math.max(pg0.y, vis.y) };
      const at = (fx, fy) => [pg.x + fx * pg.width, pg.y + fy * pg.height];
      const tool = async (k) => (await toolButton(page, k)).click();
      step = "eraser";
      // the heading goes: erased, not painted over
      const head = await page.locator("[data-content=text]").first().boundingBox();
      await tool("pe2.toolErase");
      await page.mouse.move(head.x - 4, head.y - 4); await page.mouse.down();
      await page.mouse.move(head.x + head.width + 4, head.y + head.height + 4, { steps: 5 }); await page.mouse.up();
      await settle(page);
      step = "stamp";
      await tool("pe2.toolStamp");
      await page.getByRole("button", { name: t["pe2.stamp_PAID"], exact: true }).click();
      await page.mouse.click(...at(0.75, 0.15));
      await settle(page);
      step = "tick and cross";
      await tool("pe2.toolTick"); await page.mouse.click(...at(0.1, 0.92)); await settle(page);
      await tool("pe2.toolCross"); await page.mouse.click(...at(0.15, 0.92)); await settle(page);
      step = "note";
      await tool("pe2.toolNote"); await page.mouse.click(...at(0.9, 0.05));
      await page.getByRole("textbox", { name: t["pe2.noteText"] }).fill("Check the totals");
      await page.getByRole("button", { name: t["pe2.addNote"] }).click();
      await settle(page);
      step = "scribble";
      // back and forth over the first body line: its words are crossed out (erased)
      // (the text's boxes are there to measure with the Edit tool)
      await tool("pe2.toolEdit");
      const body = await page.locator("[data-content=text][aria-label*=Quarterly]").first().boundingBox();
      await tool("pe2.toolDraw");
      const y0 = body.y + 6;
      await page.mouse.move(body.x + 4, y0); await page.mouse.down();
      for (let k = 0; k < 10; k++) await page.mouse.move(body.x + 4 + (k % 2 ? 0 : 120), y0 + (k % 3), { steps: 3 });
      await page.mouse.up();
      await settle(page);
      step = "loop";
      // a loop: picks an area; highlight it
      const [cx, cy] = at(0.7, 0.6);
      await page.mouse.move(cx + 40, cy); await page.mouse.down();
      for (let a = 0; a <= 24; a++) await page.mouse.move(cx + 40 * Math.cos((a / 24) * 2 * Math.PI), cy + 25 * Math.sin((a / 24) * 2 * Math.PI));
      await page.mouse.up();
      await page.getByRole("button", { name: t["pe2.toolHighlight"], exact: true }).last().click();
      await settle(page);
      step = "save";
      const saved = await saveFile(page);
      await qpdfOk(saved);
      const txt = await textOf(saved);
      ok(!has(txt, "Shapes and pictures"), "the erased heading is still there");
      ok(has(txt, "PAID"), "no stamp");
      ok(!has(txt, "Quarterly revenue"), "the scribbled words are still there");
      ok(await links(saved) === 1, "no note"); // one annotation: the note
    } catch (e) { await page.screenshot({ path: join(tmp, `fail-${step}.png`) }); throw new Error(`${step}: ${e.message} (${join(tmp, `fail-${step}.png`)})`); }
  });

  await test("a paragraph that grows: one click moves the text below down", async () => {
    await openEditor(page, C.columns);
    const paras = page.locator("[data-content=text]");
    const n = await paras.count();
    // the first story's body (four lines or more), and the heading under it
    let idx = -1;
    for (let i = 0; i < n && idx < 0; i++) { const l = await paras.nth(i).getAttribute("aria-label"); if (l.includes("town council") && (await paras.nth(i).boundingBox()).height > 40) idx = i; }
    const para = paras.nth(idx);
    const b = await para.boundingBox();
    // (from the page's own top: a browser may scroll the caret into view meanwhile)
    const pg0 = await page.locator(".pe2-page").first().boundingBox();
    const below = (y) => page.evaluate(([x, yy]) => { const pg = document.querySelector(".pe2-page").getBoundingClientRect(); return [...document.querySelectorAll("[data-content=text]")].map((e) => e.getBoundingClientRect()).filter((r) => r.top - pg.top > yy && Math.abs(r.left - pg.left - x) < 4).map((r) => Math.round(r.top - pg.top)); }, [b.x - pg0.x, y - pg0.y]);
    const under = await below(b.y + b.height);
    await page.mouse.click(b.x + b.width - 3, b.y + b.height - 3);
    await page.locator("[data-text-editing]").waitFor({ state: "attached" }).catch(async (e) => { await page.screenshot({ path: join(tmp, "fail-push.png") }); throw new Error(`${e.message.split("\n")[0]} (${join(tmp, "fail-push.png")}, idx ${idx})`); });
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" The council will meet again next month to vote on the plans for the library and the market.", { delay: 5 });
    await page.locator("[data-push]").click();
    await settle(page);
    let after = await below(b.y + b.height - 2);
    for (let k = 0; k < 20 && after.length < under.length; k++) { await page.waitForTimeout(250); after = await below(b.y + b.height - 2); }
    ok(under.length && after.length >= under.length, `blocks below: ${under} -> ${after}`);
    const shift = after.at(-1) - under.at(-1);
    ok(shift > 10, `the last block below moved ${shift} px`);
    // one undo puts it all back
    await page.getByRole("button", { name: t["pe2.undo"], exact: true }).click();
    await settle(page);
    return `blocks below moved ${shift} px; one undo`;
  });

  for (const touch of [false, true]) await test(`a scanned page is read and a line retyped over the scan on ${touch ? "phone" : "desktop"}`, async () => {
    const phoneContext = touch ? await browser.newContext({ acceptDownloads: true, hasTouch: true, viewport: { width: 390, height: 844 } }) : null;
    try {
      const scanPage = phoneContext ? await phoneContext.newPage() : page;
      await open(scanPage, "/en/edit-pdf");
      await pick(scanPage, [C.scanned]);
      await scanPage.locator(".pe2-page[data-ready]").first().waitFor({ timeout: 30000 });
      await scanPage.getByRole("button", { name: t["pe2.readScan"] }).click();
      const line = scanPage.locator("[data-content=scanline]").first();
      await line.waitFor({ timeout: 60000 });
      const before = await line.getAttribute("aria-label");
      if (touch) await line.tap(); else await line.click();
      const input = scanPage.getByRole("textbox", { name: t["pe2.scanLine"] });
      await input.fill("Retyped scanned line 2026");
      await input.press("Enter");
      await settle(scanPage);
      const saved = await saveFile(scanPage);
      await qpdfOk(saved);
      ok(has(await textOf(saved), "Retyped scanned line 2026"), "the retyped line isn't in the text layer");
      return `"${before.split(": ")[1]}" retyped`;
    } finally {
      await phoneContext?.close();
    }
  });
  await test("Arabic, a Shift-JIS CMap, vertical text and a Type 1 program: retyped in their own fonts", async () => {
    const files = { cjk: join(tmp, "cjk.pdf"), vertical: join(tmp, "vertical.pdf"), type1: join(tmp, "type1prog.pdf") };
    writeFileSync(files.cjk, await cjkPdf()); writeFileSync(files.vertical, await verticalPdf()); writeFileSync(files.type1, await type1ProgramPdf());
    const cases = [
      { name: "arabic", file: C.rtlcjk, match: /[\u0600-\u06ff]/, text: "مرحبا بالعالم، هذا مستند" },
      { name: "cjk", file: files.cjk, match: /^これ/, text: "これはかたかなのみほんです。" },
      { name: "vertical", file: files.vertical, match: /^これ/, text: "これはなおしたたてがきです。" },
      { name: "type1", file: files.type1, match: /^Old/, text: "Old printers wrote Zürich and café in Type 1." },
    ];
    const done = [];
    for (const c of cases) {
      await openEditor(page, c.file);
      const labels = await page.locator("[data-content=text]").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
      const i = labels.findIndex((l) => c.match.test(l.replace(/^[^:]*: /, "")));
      ok(i >= 0, `${c.name}: paragraph not found in ${labels}`);
      await tap(page, page.locator("[data-content=text]").nth(i));
      await page.locator("[data-text-editing]").waitFor({ state: "attached" });
      // the caret: across the column for vertical text, upright otherwise
      const caret = await page.locator(".pe2-caret").evaluate((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
      if (c.name === "vertical") ok(caret[0] > caret[1], `vertical caret ${caret}`);
      else ok(caret[1] > caret[0], `caret ${caret}`);
      await page.keyboard.press("Control+a");
      await page.keyboard.type(c.text, { delay: 10 });
      await page.locator(".pe2-live[data-live] canvas").waitFor({ timeout: 15000 });
      if (process.env.STILLS) { await page.waitForTimeout(2500); await page.screenshot({ path: join(process.env.STILLS, `pdfed-limit-${c.name}.png`), scale: "css" }); }
      await page.keyboard.press("Escape");
      await settle(page);
      const saved = await saveFile(page);
      await qpdfOk(saved);
      const txt = await textOf(saved);
      ok(has(txt, c.text), `${c.name}: text ${txt.slice(0, 200)}`);
      done.push(c.name);
    }
    return `${done.join(", ")} retyped and read back`;
  });
});
