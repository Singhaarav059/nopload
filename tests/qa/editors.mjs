// The Image Editor and Document Editor, past their own e2e tests (tests/e2e/image-editor.mjs,
// doc-editor.mjs): what QA found and fixed, kept fixed.
//
//   node tests/qa/editors.mjs [--browsers chromium,webkit] [--only <regex>]
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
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

  // Stripes under a blur: resizing the picture must keep the blur over all of them
  // (it was scaled twice, so half the size left a blur a quarter as big).
  await t("image editor: a blur still hides all it covered after a resize", async (page) => {
    await page.goto(`${base}/en/image-editor`, { waitUntil: "networkidle" });
    // 800 × 400, white, with black stripes 3 px apart over 200..600 × 100..300.
    const stripes = await page.evaluate(async () => {
      const c = new OffscreenCanvas(800, 400), g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, 800, 400); g.fillStyle = "#000";
      for (let x = 200; x < 600; x += 6) g.fillRect(x, 100, 3, 200);
      return [...new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer())];
    });
    await page.locator("input[type=file]").first().setInputFiles({ name: "stripes.png", mimeType: "image/png", buffer: Buffer.from(stripes) });
    const cv = page.locator("canvas[aria-label='Picture being edited']");
    await cv.waitFor();
    await page.waitForTimeout(300);
    const c = await cv.boundingBox();
    await page.keyboard.press("b");
    await page.mouse.move(c.x + c.width * 0.24, c.y + c.height * 0.23);
    await page.mouse.down();
    await page.mouse.move(c.x + c.width * 0.76, c.y + c.height * 0.77, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.press("Escape");
    await page.getByRole("textbox", { name: "Width in pixels" }).fill("400");
    await page.getByRole("button", { name: "Apply" }).click();
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: "Save picture" }).click();
    const img = page.locator("section[aria-live] img").first();
    await img.waitFor({ timeout: 30000 });
    const src = await img.getAttribute("src");
    // The stripes' corners (now 100..300 × 50..150): blurred, so near grey, not black and white.
    const { w, h, corners } = await page.evaluate(async (u) => {
      const bm = await createImageBitmap(await (await fetch(u)).blob()), c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext("2d");
      g.drawImage(bm, 0, 0);
      const spread = (x0, y0) => { const d = g.getImageData(x0, y0, 8, 8).data; let lo = 255, hi = 0; for (let i = 0; i < d.length; i += 4) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); } return hi - lo; };
      return { w: bm.width, h: bm.height, corners: [[106, 56], [286, 56], [106, 136], [286, 136]].map(([x, y]) => spread(x, y)) };
    }, src);
    must(w === 400 && h === 200, `saved ${w} × ${h}`);
    must(corners.every((s) => s < 120), `stripes show at the blur's corners: contrast ${corners.join(", ")}`);
    return `corners' contrast ${corners.join(", ")} (stripes are 255)`;
  });

  await t("document editor: a new name and landscape are kept, with no typing after", async (page) => {
    await docPage(page);
    await page.getByRole("textbox", { name: "Document name" }).fill("Quarterly plan");
    await page.getByRole("button", { name: /^Page setup/ }).click();
    await page.getByLabel("Orientation").selectOption("l");
    await page.waitForTimeout(1200);
    await page.reload({ waitUntil: "networkidle" });
    await page.getByRole("textbox", { name: "Document text" }).waitFor();
    await page.waitForTimeout(800);
    const name = await page.getByRole("textbox", { name: "Document name" }).inputValue();
    await page.getByRole("button", { name: /^Page setup/ }).click();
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

  await browser.close();
}
server?.kill?.();
process.exit(R.finish() ? 1 : 0);
