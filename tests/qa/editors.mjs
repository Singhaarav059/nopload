// The Screenshot Editor and Document Editor, past their own e2e tests (tests/e2e/shot-editor.mjs,
// doc-editor.mjs): what QA found and fixed, kept fixed.
//
//   node tests/qa/editors.mjs [--browsers chromium,webkit] [--only <regex>]
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import ExcelJS from "exceljs";
import { arg, base, engines, ensureServer, launch, recorder, must } from "./lib/common.mjs";

const only = arg("only") ? new RegExp(arg("only")) : null;
const server = await ensureServer();
const R = recorder("editors");
const dir = mkdtempSync(join(tmpdir(), "qa-editors-"));
const file = (name, text) => { const p = join(dir, name); writeFileSync(p, text); return p; };

// ---- Document Editor helpers
async function docPage(page) {
  await page.goto(`${base}/en/document-editor`, { waitUntil: "networkidle" });
  const doc = page.getByRole("textbox", { name: "Document text" });
  await doc.waitFor();
  return doc;
}
const openDoc = async (page, path) => { await page.locator('input[type=file][accept^=".docx"]').setInputFiles(path); await page.waitForTimeout(1200); };
async function openPageSetup(page) {
  const button = page.getByRole("button", { name: /^Page setup:/ });
  const more = page.getByRole("button", { name: "More tools", exact: true });
  if (!(await button.isVisible()) && await more.isVisible() && (await more.getAttribute("aria-expanded")) !== "true") await more.click();
  await button.click();
}
async function saveDoc(page, fmt) {
  await page.getByRole("combobox", { name: "Save as" }).selectOption(fmt);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  // Files offer Download; text (Markdown, plain) offers Copy and Save.
  const dl = page.locator("section[aria-live]").last().getByRole("button", { name: /^(download.*|save)$/i }).first();
  await dl.waitFor({ timeout: 90000 });
  const [d] = await Promise.all([page.waitForEvent("download"), dl.click()]);
  return readFileSync(await d.path());
}
const docXml = async (buf) => (await JSZip.loadAsync(buf)).file("word/document.xml").async("string");
// ---- Spreadsheet helpers (cell positions as in tests/e2e/sheet-editor.mjs)
async function sheetPage(page) {
  await page.goto(`${base}/en/spreadsheet-editor`, { waitUntil: "networkidle" });
  const g = page.getByRole("application", { name: /Spreadsheet/ });
  await g.waitFor();
  const click = async (c, r) => { await g.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" })); const q = await g.boundingBox(); await page.mouse.click(q.x + 44 + c * 96 + 48, q.y + 24 + r * 24 + 12); };
  const shown = () => page.evaluate(() => [...document.querySelectorAll(".sx-cell")].map((e) => e.textContent));
  const bar = () => page.getByRole("textbox", { name: "Formula bar" }).inputValue();
  return { click, shown, bar };
}
async function saveFile(page, fmt) {
  await page.getByRole("combobox", { name: "Save as" }).selectOption(fmt);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const dl = page.locator("section[aria-live]").last().getByRole("button", { name: /^(download.*|save)$/i }).first();
  await dl.waitFor({ timeout: 90000 });
  const [d] = await Promise.all([page.waitForEvent("download"), dl.click()]);
  return readFileSync(await d.path());
}
const wordText = (xml) => [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");

for (const engine of engines()) {
  const browser = await launch(engine);
  const t = async (name, fn) => {
    if (only && !only.test(name)) return;
    await R.test(engine, name, async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => { if (!/due to access control checks/.test(e.message)) errors.push(e.message); });
      try {
        const v = await fn(page, ctx);
        must(!errors.length, `page error: ${errors[0]}`);
        return v;
      } finally { await ctx.close(); }
    });
  };

  // Resize the same tight mask in the two modes, not the toolbar default
  // twice. Compare the covered corners and an untouched control strip.
  for (const mode of ["Pixels", "Blur"]) await t(`image editor: ${mode} still obscures the covered area after resize`, async (page) => {
    await page.goto(`${base}/en/image-editor`, { waitUntil: "networkidle" });
    // 800 × 400, white, with black stripes 3 px apart over 200..600 × 100..300.
    const stripes = await page.evaluate(async () => {
      const c = new OffscreenCanvas(800, 400), g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, 800, 400); g.fillStyle = "#000";
      for (let x = 200; x < 600; x += 6) g.fillRect(x, 100, 3, 200);
      for (let x = 24; x < 96; x += 6) g.fillRect(x, 100, 3, 200);
      return [...new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer())];
    });
    await page.locator("input[type=file]").first().setInputFiles({ name: "stripes.png", mimeType: "image/png", buffer: Buffer.from(stripes) });
    const cv = page.locator("canvas.shot-canvas");
    await cv.waitFor();
    await page.waitForTimeout(300);
    const c = await cv.boundingBox();
    await page.keyboard.press("b");
    const hideWith = page.getByRole("group", { name: "Hide with" });
    const choice = hideWith.getByRole("button", { name: mode, exact: true });
    await choice.click();
    must(await choice.getAttribute("aria-pressed") === "true", `${mode} was not selected`);
    await page.mouse.move(c.x + c.width * 0.24, c.y + c.height * 0.23);
    await page.mouse.down();
    await page.mouse.move(c.x + c.width * 0.76, c.y + c.height * 0.77, { steps: 5 });
    await page.mouse.up();
    const mask = () => page.evaluate(() => window.__shot.doc().objects.find((o) => o.kind === "blur"));
    const before = await mask();
    must(before?.mode === (mode === "Pixels" ? "pixel" : "blur") && before.w > 400 && before.h > 200,
      `${mode} mask was not placed: ${JSON.stringify(before)}`);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.locator(".shot-side").getByLabel("Width", { exact: true }).fill("400");
    await page.locator(".shot-side").getByRole("button", { name: "Apply", exact: true }).click();
    await page.waitForFunction(() => window.__shot?.doc().w === 400 && window.__shot.doc().h === 200);
    const after = await mask();
    must(after?.mode === before.mode && ["x", "y", "w", "h"].every((k) => Math.abs(after[k] - before[k] / 2) < 1),
      `resize moved or shrank the mask: ${JSON.stringify(after)}`);
    await page.getByRole("button", { name: "Export" }).click();
    const dlg = page.getByRole("dialog", { name: "Export" });
    await dlg.locator("[data-size]").filter({ hasText: /KB|MB/ }).waitFor({ timeout: 30000 });
    const dl = page.waitForEvent("download");
    await dlg.getByRole("button", { name: /^Save PNG/ }).click();
    const src = `data:image/png;base64,${readFileSync(await (await dl).path()).toString("base64")}`;
    // The stripes' corners (now 100..300 × 50..150): blurred, so near grey, not black and white.
    const { w, h, corners, outside } = await page.evaluate(async (u) => {
      const bm = await createImageBitmap(await (await fetch(u)).blob()), c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext("2d");
      g.drawImage(bm, 0, 0);
      const spread = (x0, y0) => { const d = g.getImageData(x0, y0, 8, 8).data; let lo = 255, hi = 0; for (let i = 0; i < d.length; i += 4) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); } return hi - lo; };
      return { w: bm.width, h: bm.height, corners: [[106, 56], [286, 56], [106, 136], [286, 136]].map(([x, y]) => spread(x, y)), outside: spread(18, 68) };
    }, src);
    must(w === 400 && h === 200, `saved ${w} × ${h}`);
    must(corners.every((s) => s < 120), `stripes show at the ${mode} corners: contrast ${corners.join(", ")}`);
    must(outside > 200, `untouched control stripes were changed: contrast ${outside}`);
    return `${mode} corner contrast ${corners.join(", ")}; untouched control ${outside}`;
  });

  await t("document editor: a new name and landscape are kept, with no typing after", async (page) => {
    await docPage(page);
    await page.getByRole("textbox", { name: "Document name" }).fill("Quarterly plan");
    await openPageSetup(page);
    await page.getByLabel("Orientation").selectOption("l");
    await page.waitForTimeout(1200);
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("textbox", { name: "Document text" }).waitFor();
    await page.waitForTimeout(800);
    const name = await page.getByRole("textbox", { name: "Document name" }).inputValue();
    await openPageSetup(page);
    const land = await page.getByLabel("Orientation").inputValue();
    must(name === "Quarterly plan" && land === "l", `after a reload: "${name}", ${land === "l" ? "landscape" : "portrait"}`);
    // And again: a reload with nothing changed keeps them (the first save no longer writes old values).
    await page.waitForTimeout(1200);
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("textbox", { name: "Document text" }).waitFor();
    await page.waitForTimeout(800);
    const again = await page.getByRole("textbox", { name: "Document name" }).inputValue();
    must(again === "Quarterly plan", `after a second reload: "${again}"`);
    return "kept through two reloads";
  });

  await t("document editor: Word file from odd HTML opens in Word (list paragraphs, form feeds, pre, right to left)", async (page) => {
    const doc = await docPage(page);
    await openDoc(page, file("odd.html", `<html><body>
<ul><li><p>Item one</p></li><li><p>Item two</p></li></ul>
<p>Page one\fpage two</p>
<p>Hello
        world</p>
<pre>line A
line B</pre>
<p dir="rtl">مرحبا بالعالم 123</p>
<svg><script>window.__x=5</script></svg>
</body></html>`));
    const html = await doc.evaluate((e) => e.innerHTML);
    must(!/__x/.test(html), `an SVG script's code shows as words: ${html.slice(0, 200)}`);
    const xml = await docXml(await saveDoc(page, "docx"));
    must(!/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(xml), "document.xml holds a control character XML forbids");
    const text = wordText(xml);
    must(/Item one/.test(text) && /Item two/.test(text), `list items empty: ${text.slice(0, 120)}`);
    must(/Hello world/.test(text), `line break and indentation kept as spaces: ${JSON.stringify(text.match(/Hello\s*world/)?.[0])}`);
    must(/line A/.test(text) && /line B/.test(text) && /line A<\/w:t><\/w:r><w:r><w:br\/><\/w:r>[\s\S]{0,600}?line B/.test(xml), "the <pre> lines aren't separate lines");
    must(/<w:bidi\/>/.test(xml), "the right-to-left paragraph isn't marked right to left");
    return "valid XML; list words, one space, pre lines, bidi";
  });

  // On a first visit the page also loads, hidden, in a frame that warms it up for offline use:
  // that copy's empty page went over the draft being typed in the visitor's own.
  await t("document editor: a draft typed on the first visit survives the offline warm-up", async (page) => {
    await page.goto(`${base}/en/document-editor`, { waitUntil: "load" });
    const doc = page.getByRole("textbox", { name: "Document text" });
    await doc.waitFor();
    await doc.click();
    await page.keyboard.type("First visit words");
    // Until the warm-up is done (the frame reports back and goes).
    await page.waitForFunction(() => document.documentElement.dataset.warmed && !document.querySelector("iframe[name='allkit:warm']"), null, { timeout: 120000 }).catch(() => {});
    await page.waitForTimeout(1500);
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => document.querySelector("[aria-label='Document text']")?.textContent?.includes("First visit words"), null, { timeout: 10000 })
      .catch(async () => { throw new Error(`draft lost: ${await page.evaluate(() => (localStorage.getItem("allkit:doc") ?? "none").slice(0, 120))}`); });
    return "kept";
  });

  await t("document editor: toolbar bold and italic survive into Markdown", async (page) => {
    const doc = await docPage(page);
    await doc.click();
    await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.press("Delete");
    await page.keyboard.type("plain ");
    await page.getByRole("button", { name: "Bold", exact: true }).click();
    await page.keyboard.type("strong");
    await page.getByRole("button", { name: "Bold", exact: true }).click();
    await page.keyboard.type(" and ");
    await page.getByRole("button", { name: "Italic", exact: true }).click();
    await page.keyboard.type("slanted");
    const md = (await saveDoc(page, "md")).toString("utf8");
    must(/\*\*strong\*\*/.test(md) && /(^|[^*])[*_]slanted[*_]/.test(md), `Markdown: ${JSON.stringify(md.trim())}`);
    return md.trim();
  });

  await t("document editor: Ctrl+K opens the link box, not the command bar; Escape then Tab leaves the page", async (page) => {
    const doc = await docPage(page);
    await doc.click();
    await page.keyboard.type("go here");
    await page.keyboard.press("Shift+Home");
    await page.keyboard.press("ControlOrMeta+k");
    await page.waitForTimeout(400);
    must(await page.getByRole("textbox", { name: "Web address" }).isVisible(), "no link box");
    must(!(await page.locator("[role=dialog] [role=combobox]:visible").count()), "the command bar opened too");
    await page.keyboard.press("Escape");
    await doc.click();
    await page.keyboard.press("Tab");
    must(await doc.evaluate((e) => e.contains(document.activeElement)), "Tab alone left the page (it indents)");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    must(!(await doc.evaluate((e) => e.contains(document.activeElement))), "Escape, then Tab, stayed in the page");
    return "link box; Tab indents; Escape, Tab leaves";
  });

  // ---- Slides Editor and the Office preview (lib/office/html.ts)
  // A pptx whose colours carry markup: it went into style="" unescaped, so it could add
  // elements and fetch from other sites. Now colours are checked and attributes escaped.
  await t("slides editor: a crafted pptx can't add markup or reach other sites", async (page) => {
    const z = await JSZip.loadAsync(readFileSync(join(process.cwd(), "tests/fixtures/plan.pptx")));
    const evil = '0;background:url(https://evil.invalid/c)&quot;&gt;&lt;img src=x onerror=&quot;window.__pwn=1&quot;&gt;';
    const s1 = (await z.file("ppt/slides/slide1.xml").async("string")).replace('val="1F3A68"', `val="${evil}"`).replace('val="FFFFFF"', `val="${evil}"`);
    z.file("ppt/slides/slide1.xml", s1);
    const th = (await z.file("ppt/theme/theme1.xml").async("string")).replace('val="4472C4"', `val="${evil}"`);
    z.file("ppt/theme/theme1.xml", th);
    const buf = await z.generateAsync({ type: "nodebuffer" });
    const asked = [];
    page.on("request", (r) => { if (/evil\.invalid/.test(r.url())) asked.push(r.url()); });
    await page.goto(`${base}/en/slides-editor`, { waitUntil: "networkidle" });
    await page.getByRole("application", { name: /^Slide \d+ of \d+$/ }).waitFor();
    await page.locator("input[aria-label='Open a presentation']").setInputFiles({ name: "evil.pptx", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", buffer: buf });
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /Launch plan/.test(b.textContent ?? "")), null, { timeout: 30000 });
    await page.waitForTimeout(800);
    const pwn = await page.evaluate(() => window.__pwn ?? null);
    const imgs = await page.locator("img[src='x']").count();
    must(!asked.length && pwn === null && !imgs, `requests ${asked.length}, script ran ${pwn}, injected images ${imgs}`);
    return "opened, nothing injected";
  });

  await t("slides editor: a tampered saved draft is cleaned before it's shown", async (page) => {
    await page.goto(`${base}/en/slides-editor`, { waitUntil: "networkidle" });
    await page.evaluate(() => localStorage.setItem("allkit:slides", JSON.stringify({ name: "Draft", deck: { w: 960, h: 540, theme: "clean", slides: [{ id: "a", bg: "red;background:url(https://evil.invalid/b)", els: [
      { id: "t", kind: "box", x: 50, y: 50, w: 400, h: 100, html: "Kept words<img src=x onerror=\"window.__pwn=1\">", color: "#000;background:url(https://evil.invalid/c)", font: "x;y" },
      { id: "i", kind: "image", x: 0, y: 0, w: 10, h: 10, src: "https://evil.invalid/i.png" },
    ] }] } })));
    const asked = [];
    page.on("request", (r) => { if (/evil\.invalid/.test(r.url())) asked.push(r.url()); });
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("application", { name: /^Slide \d+ of \d+$/ }).waitFor();
    await page.waitForTimeout(800);
    const text = await page.getByRole("application", { name: /^Slide \d+ of \d+$/ }).textContent();
    const pwn = await page.evaluate(() => window.__pwn ?? null);
    must(/Kept words/.test(text), `the draft's words are gone: ${text.slice(0, 80)}`);
    must(!asked.length && pwn === null, `requests ${asked.join(", ")}; script ran ${pwn}`);
    return "words kept; markup, styles and the outside picture dropped";
  });

  // ---- Spreadsheet Editor
  await t("spreadsheet: CSV export can't start a formula in Excel; numbers stay numbers", async (page) => {
    const { click } = await sheetPage(page);
    await click(0, 0);
    for (const v of ["@SUM(1+1)", "+cmd", "-12.5", "plain"]) { await page.keyboard.type(v); await page.keyboard.press("Enter"); }
    const csv = (await saveFile(page, "csv")).toString("utf8").replace(/^﻿/, "").trim().split(/\r?\n/).map((l) => l.replace(/^"|"$/g, ""));
    must(csv[0] === "'@SUM(1+1)" && csv[1] === "'+cmd" && csv[2] === "-12.5" && csv[3] === "plain", `CSV lines: ${JSON.stringify(csv)}`);
    return csv.join(" | ");
  });

  await t("spreadsheet: text in an Excel file that looks like a formula opens as text", async (page) => {
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("Data");
    ws.getCell("A1").value = "=1+2"; ws.getCell("A2").value = "007"; ws.getCell("A3").value = { formula: "2*3", result: 6 };
    ws.getCell("A4").value = { formula: '_xlfn.IFS(A3>5,"big",TRUE,"small")', result: "big" };
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const { click, shown, bar } = await sheetPage(page);
    await page.locator("input[type=file]").first().setInputFiles({ name: "data.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: buf });
    await page.waitForTimeout(1500);
    const cells = await shown();
    must(cells.includes("=1+2") && cells.includes("007") && cells.includes("6") && !cells.includes("3"), `cells: ${JSON.stringify(cells.filter(Boolean).slice(0, 8))}`);
    await click(0, 2);
    must(await bar() === "=2*3", `a real formula isn't a formula: ${await bar()}`);
    // Newer functions: read without Excel's _xlfn. prefix, worked out, and saved with it (Excel shows #NAME? without).
    await click(0, 3);
    must(await bar() === '=IFS(A3>5,"big",TRUE,"small")' && cells.includes("big"), `IFS read as ${await bar()}`);
    const out = new ExcelJS.Workbook(); await out.xlsx.load(await saveFile(page, "xlsx"));
    const f = out.worksheets[0].getCell("A4").formula;
    must(f === '_xlfn.IFS(A3>5,"big",TRUE,"small")', `IFS saved as ${f}`);
    return "text stays text; formulas stay formulas; _xlfn. read and written";
  });

  await t("spreadsheet: Save while still typing in a cell keeps what was typed", async (page) => {
    const { click } = await sheetPage(page);
    await click(1, 1);
    await page.keyboard.type("typed, not entered");
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await saveFile(page, "xlsx"));
    const v = wb.worksheets[0].getCell("B2").value;
    must(v === "typed, not entered", `B2 in the saved file: ${JSON.stringify(v)}`);
    return "kept";
  });

  // A running total 5,000 rows long overflowed the stack and showed #VALUE!; SUMPRODUCT over it
  // took seconds (each step flattened the ranges again).
  await t("spreadsheet: a 5,000-row chain and SUMPRODUCT over it work out, quickly", async (page) => {
    await page.goto(`${base}/en/spreadsheet-editor`, { waitUntil: "networkidle" });
    await page.evaluate(() => {
      const cells = { A1: { v: "1" }, B1: { v: "=A5000" }, C1: { v: "=SUMPRODUCT(A1:A5000,A1:A5000)" }, D1: { v: "=IFERROR(A5000,-1)" }, E1: { v: "=E2" }, E2: { v: "=E1" } };
      for (let r = 2; r <= 5000; r++) cells[`A${r}`] = { v: `=A${r - 1}+1` };
      localStorage.setItem("allkit:sheet", JSON.stringify({ name: "Chain", book: { sheets: [{ name: "Sheet1", cells, widths: {}, heights: {} }] } }));
    });
    const t0 = Date.now();
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("application", { name: /Spreadsheet/ }).waitFor();
    await page.waitForTimeout(500);
    const cells = await page.evaluate(() => [...document.querySelectorAll(".sx-cell")].map((e) => e.textContent));
    const ms = Date.now() - t0;
    must(cells.includes("5000") && cells.some((c) => c.replace(/\D/g, "") === "41679167500") && cells.filter((c) => c === "5000").length >= 2, `cells: ${JSON.stringify(cells.filter(Boolean).slice(0, 12))}`);
    must(!cells.includes("#VALUE!") && cells.includes("#CIRC!"), `errors: ${cells.filter((c) => c.startsWith("#")).join(", ")} (only E1:E2, a real loop, should be #CIRC!)`);
    must(ms < 15000, `took ${ms} ms`);
    return `5000, SUMPRODUCT 41,679,167,500, in ${ms} ms`;
  });

  await t("slides editor: notes are kept on reopening, survive Undo of what came before, and odd characters don't break the file", async (page) => {
    await page.goto(`${base}/en/slides-editor`, { waitUntil: "networkidle" });
    await page.getByRole("application", { name: /^Slide \d+ of \d+$/ }).waitFor();
    const count = () => page.getByRole("button", { name: /^Slide \d+$/ }).count();
    const n0 = await count();
    await page.getByRole("combobox", { name: "New slide" }).selectOption("content");
    const notes = page.getByRole("textbox", { name: "Speaker notes" });
    await notes.click();
    await page.keyboard.type("Pause here");
    await page.getByRole("button", { name: "Undo" }).click();
    const afterUndo = { slides: await count(), notes: await notes.inputValue() };
    must(afterUndo.slides === n0 + 1 && afterUndo.notes === "", `Undo with notes typed: ${afterUndo.slides} slides (was ${n0 + 1}), notes "${afterUndo.notes}"`);
    await page.getByRole("button", { name: "Redo" }).click();
    must(await notes.inputValue() === "Pause here", `Redo didn't bring the notes back: "${await notes.inputValue()}"`);
    await notes.fill("Bell\u0007 and \u0001 marks\nsecond line");
    await page.getByRole("textbox", { name: "Presentation name" }).fill("Notes");
    await page.getByRole("combobox", { name: "Save as" }).selectOption("pptx");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const dl = page.locator("section[aria-live]").last().getByRole("button", { name: /download/i }).first();
    await dl.waitFor({ timeout: 90000 });
    const [d] = await Promise.all([page.waitForEvent("download"), dl.click()]);
    const buf = readFileSync(await d.path());
    const z = await JSZip.loadAsync(buf);
    const xml = (await Promise.all(Object.keys(z.files).filter((f) => /^ppt\/(slides|notesSlides)\/.*\.xml$/.test(f)).map((f) => z.file(f).async("string")))).join("");
    must(!/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(xml), "a control character went into the pptx (PowerPoint refuses such a file)");
    await page.locator("input[aria-label='Open a presentation']").setInputFiles({ name: "Reopened.pptx", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", buffer: buf });
    await page.waitForFunction(() => document.querySelector("input[aria-label='Presentation name']")?.value === "Reopened", null, { timeout: 15000 });
    await page.getByRole("button", { name: `Slide ${n0 + 1}`, exact: true }).click();
    const back = await notes.inputValue();
    must(/Bell and  marks/.test(back) && /second line/.test(back), `notes after reopening: ${JSON.stringify(back)}`);
    return JSON.stringify(back);
  });

  await t("slides editor and spreadsheet: Tab doesn't trap the keyboard", async (page) => {
    await page.goto(`${base}/en/slides-editor`, { waitUntil: "networkidle" });
    const st = page.getByRole("application", { name: /^Slide \d+ of \d+$/ });
    await st.waitFor();
    await st.focus();
    let left = false;
    for (let k = 0; k < 12 && !left; k++) { await page.keyboard.press("Tab"); left = !(await st.evaluate((e) => e.contains(document.activeElement))); }
    must(left, "Tab went round the slide's shapes and never left");
    const { click } = await sheetPage(page);
    await click(1, 1);
    const g = page.getByRole("application", { name: /Spreadsheet/ });
    await page.keyboard.press("Tab");
    must(await g.evaluate((e) => e.contains(document.activeElement)), "Tab alone left the grid (it moves to the next cell)");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    must(!(await g.evaluate((e) => e.contains(document.activeElement))), "Escape, then Tab, stayed in the grid");
    return "slides: Tab leaves after the last shape; sheet: Escape, Tab leaves";
  });

  await t("slides editor: a WebP picture goes into the pptx as a picture PowerPoint shows", async (page) => {
    await page.goto(`${base}/en/slides-editor`, { waitUntil: "networkidle" });
    const webp = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 40; c.height = 30; const g = c.getContext("2d"); g.fillStyle = "#c00"; g.fillRect(0, 0, 40, 30); return c.toDataURL("image/webp"); });
    await page.evaluate((src) => localStorage.setItem("allkit:slides", JSON.stringify({ name: "Pic", deck: { w: 960, h: 540, theme: "clean", slides: [{ id: "a", els: [{ id: "i", kind: "image", x: 100, y: 100, w: 400, h: 300, src }] }] } })), webp);
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("application", { name: /^Slide \d+ of \d+$/ }).waitFor();
    await page.getByRole("combobox", { name: "Save as" }).selectOption("pptx");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const dl = page.locator("section[aria-live]").last().getByRole("button", { name: /download/i }).first();
    await dl.waitFor({ timeout: 90000 });
    const [d] = await Promise.all([page.waitForEvent("download"), dl.click()]);
    const z = await JSZip.loadAsync(readFileSync(await d.path()));
    const media = Object.keys(z.files).filter((f) => /^ppt\/media\/./.test(f) && !z.files[f].dir);
    const heads = await Promise.all(media.map(async (f) => (await z.file(f).async("nodebuffer")).subarray(0, 12)));
    const webps = heads.filter((h) => h.subarray(8, 12).toString("latin1") === "WEBP").length;
    must(media.length === 1 && !webps, `media ${media.join(", ")}; ${webps} still WebP (${webp.slice(5, 15)} in)`);
    return `${webp.startsWith("data:image/webp") ? "WebP" : "this browser made PNG; "} in, ${media[0]} out`;
  });

  await t("spreadsheet: a workbook too big for the browser's storage says so", async (page) => {
    await page.addInitScript(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === "allkit:sheet") throw new DOMException("full", "QuotaExceededError"); return set.call(this, k, v); }; });
    const { click } = await sheetPage(page);
    await click(0, 0);
    await page.keyboard.type("123"); await page.keyboard.press("Enter");
    await page.getByText(/Too big to keep in this browser/).waitFor({ timeout: 5000 }).catch(() => { throw new Error("nothing said the workbook wasn't kept"); });
    return "says so";
  });

  await browser.close();
}
server?.kill?.();
process.exit(R.finish() ? 1 : 0);
