// The Document Editor (components/kit/custom/DocEditor.tsx, lib/kit/lib/docs.ts):
// typed text with a title, bold, a bulleted list and a table saves as a Word file that
// keeps all of them, and as a one-page PDF; the draft survives a reload; bullets and
// numbering switch on and off in place, and undo and redo step through every change;
// on a phone the page reflows to the screen instead of scrolling sideways.
//
//   node tests/e2e/doc-editor.mjs chromium
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { edTool, open, suite } from "./kit.mjs";

async function write(page) {
  await open(page, "/en/document-editor");
  const doc = page.getByRole("textbox", { name: "Document text" });
  await doc.waitFor();
  await doc.click();
  await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.press("Delete");
  await page.keyboard.type("Quarterly report");
  await page.getByRole("combobox", { name: "Style" }).selectOption("title");
  await page.keyboard.press("End"); await page.keyboard.press("Enter");
  await page.getByRole("combobox", { name: "Style" }).selectOption("p");
  await page.keyboard.type("Sales grew by ");
  await page.keyboard.press("ControlOrMeta+b"); await page.keyboard.type("24 percent"); await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.type(" this quarter.");
  await page.keyboard.press("Enter");
  await (await edTool(page, "Bullets")).click();
  await page.keyboard.type("North region"); await page.keyboard.press("Enter");
  await page.keyboard.type("South region"); await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
  await (await edTool(page, "Table")).click();
  await page.getByRole("button", { name: "3 × 3" }).click();
  await page.keyboard.type("Region"); await page.keyboard.press("Tab"); await page.keyboard.type("Q3"); await page.keyboard.press("Tab"); await page.keyboard.type("Q4");
  return doc;
}

async function save(page, fmt) {
  await page.getByRole("combobox", { name: "Save as" }).selectOption(fmt);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const dl = page.locator("section[aria-live]").last().getByRole("button", { name: /download/i }).first();
  await dl.waitFor({ timeout: 90000 });
  if (fmt === "pdf") {
    const section = page.locator("section[aria-live]").last();
    await section.getByText("Check page breaks and fonts").click();
    await section.getByRole("status").filter({hasText:/PDF pages/}).waitFor();
    await section.getByRole("button",{name:/^Page 1 ·/}).click();
  }
  const [d] = await Promise.all([page.waitForEvent("download"), dl.click()]);
  const chunks = [];
  for await (const c of await d.createReadStream()) chunks.push(c);
  return Buffer.concat(chunks);
}

await suite(async ({ browser, test, name }) => {
  await test("Page setup is visible without opening toolbar overflow at phone and desktop widths", async () => {
    for (const width of [360, 900]) {
      const ctx = await browser.newContext({ viewport: { width, height: 800 } });
      try {
        const page = await ctx.newPage();
        await open(page, "/en/document-editor");
        await page.getByRole("textbox", { name: "Document text" }).waitFor();
        const button = page.getByRole("button", { name: /^Page setup:/ });
        const rect = await button.boundingBox({ timeout: 10000 });
        if (!rect || rect.x < 0 || rect.x + rect.width > width) throw new Error(`Page setup is out of reach at ${width}px`);
        await button.click();
        await page.getByLabel("Orientation").selectOption("l");
        await page.getByRole("button", { name: /Page setup:.*landscape/i }).waitFor();
      } finally { await ctx.close(); }
    }
    return "Page setup and landscape available at 360px and 900px";
  });

  await test("a written document saves as Word with its title, bold, list and table, and as PDF", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    try {
      const doc = await write(page);
      const html = await doc.innerHTML();
      if (!/<li>North region<\/li>/.test(html) || !/<table/.test(html) || !/<(b|strong)>24 percent/.test(html)) throw new Error(`page ${html.slice(0, 300)}`);
      const xml = await (await JSZip.loadAsync(await save(page, "docx"))).file("word/document.xml").async("string");
      const paras = xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? [];
      const text = (p) => (p.match(/<w:t[^>]*>([^<]*)/g) ?? []).map((t) => t.replace(/<[^>]+>/, "")).join("");
      const title = paras.find((p) => text(p) === "Quarterly report");
      if (!title || !/w:pStyle w:val="Title"/.test(title)) throw new Error(`no Title paragraph: ${html.slice(0, 160)} :: ${paras.slice(0, 2).join("").slice(0, 400)}`);
      if (!/<w:b\/>[\s\S]*?24 percent/.test(paras.find((p) => text(p).includes("24 percent")) ?? "")) throw new Error("bold lost");
      const listed = paras.filter((p) => /<w:numPr>/.test(p)).map(text);
      if (listed.join("|") !== "North region|South region") throw new Error(`list ${listed}`);
      if ((xml.match(/<w:tbl>/g) ?? []).length !== 1 || !/Region[\s\S]*Q3[\s\S]*Q4/.test(xml)) throw new Error("table lost");
      const pdf = await PDFDocument.load(await save(page, "pdf"));
      if (pdf.getPageCount() !== 1) throw new Error(`${pdf.getPageCount()} PDF pages`);
      // The draft stays in this browser.
      await page.reload();
      // The draft is put back after the page mounts.
      await page.waitForFunction(() => document.querySelector("[aria-label='Document text']")?.textContent?.includes("South region"), null, { timeout: 10000 }).catch(async () => { throw new Error(`draft lost on reload: ${(await page.locator("[aria-label='Document text']").innerHTML()).slice(0, 100)} | ${await page.evaluate(() => (localStorage.getItem("allkit:doc") ?? "none").slice(0, 300))}`); });
      return `docx: title, bold, ${listed.length} list items, 1 table; PDF 1 page; draft kept`;
    } finally { await ctx.close(); }
  });

  await test("bullets and numbering switch in place; undo and redo step through each change", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      await open(page, "/en/document-editor");
      const doc = page.getByRole("textbox", { name: "Document text" });
      await doc.waitFor();
      await doc.click();
      const html = async () => (await doc.innerHTML()).replace(/ style="[^"]*"/g, "");
      const expect = async (want, step) => { const h = await html(); if (h !== want) throw new Error(`${step}: ${h}`); };
      await page.keyboard.type("First"); await page.keyboard.press("Enter"); await page.keyboard.type("Second");
      await (await edTool(page, "Bullets")).click();
      await page.keyboard.type("X");
      await expect("<p>First</p><ul><li>SecondX</li></ul>", "bullets keep the cursor at the end");
      await page.keyboard.press("Enter"); await page.keyboard.type("Third");
      await (await edTool(page, "Numbering")).click();
      await expect("<p>First</p><ol><li>SecondX</li><li>Third</li></ol>", "numbering switches the whole list");
      await (await edTool(page, "Numbering")).click();
      await expect("<p>First</p><ol><li>SecondX</li></ol><p>Third</p>", "numbering off for one item");
      await page.keyboard.press("ControlOrMeta+z");
      await expect("<p>First</p><ol><li>SecondX</li><li>Third</li></ol>", "undo");
      await page.keyboard.press("ControlOrMeta+z");
      await expect("<p>First</p><ul><li>SecondX</li><li>Third</li></ul>", "undo twice");
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await expect("<p>First</p><ol><li>SecondX</li><li>Third</li></ol>", "redo");
      for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Undo" }).click();
      await expect("<p>First</p><ul><li>SecondX</li></ul>", "typing before Enter is its own step");
      return "lists in place; undo, redo and the toolbar's Undo step one change at a time";
    } finally { await page.close(); }
  });

  await test("at 320px the editor fits and the Save button exports the typed document", async () => {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: name !== "firefox", acceptDownloads: true });
    const page = await ctx.newPage();
    try {
      await open(page, "/en/document-editor");
      const body = page.getByRole("textbox", { name: "Document text" });
      await body.focus();
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("Narrow mobile document 320");
      const row = page.locator(".ed-bar-row");
      const numbering = row.getByRole("button", { name: "Numbering", exact: true });
      const toolbar = () => numbering.evaluate((el) => {
        const row = el.closest(".ed-bar-row");
        const button = el.getBoundingClientRect(), view = row.getBoundingClientRect();
        return { hidden: button.right > view.right, visible: button.left >= view.left - 1 && button.right <= view.right + 1, scrolled: row.scrollLeft > 0, fits: document.documentElement.scrollWidth <= innerWidth + 1 };
      });
      if (!(await toolbar()).hidden) throw new Error("the numbering control did not overflow the toolbar");
      await row.locator("button:enabled,select:enabled").first().focus();
      const focused = () => numbering.evaluate((el) => el === document.activeElement);
      for (let i = 0; i < 32 && !(await focused()); i++) await page.keyboard.press("Tab");
      if (!(await focused())) throw new Error("Tab did not reach Numbering");
      const afterTab = await toolbar();
      if (!afterTab.visible || !afterTab.scrolled || !afterTab.fits) throw new Error("keyboard focus did not reveal Numbering without overflowing the page");
      await page.keyboard.press("Enter");
      await body.locator("ol li").getByText("Narrow mobile document 320", { exact: true }).waitFor();
      const bounds = await page.evaluate(() => {
        const ed = document.querySelector(".ed.doc").getBoundingClientRect();
        const save = document.querySelector(".ed-head button.btn-primary").getBoundingClientRect();
        return { left: ed.left, right: ed.right, saveLeft: save.left, saveRight: save.right, width: document.documentElement.clientWidth };
      });
      // The page may hide overflow; a scrollWidth check alone missed a
      // clipped 872px editor with the save button outside a 320px viewport.
      if (bounds.left < -1 || bounds.right > bounds.width + 1 || bounds.saveLeft < -1 || bounds.saveRight > bounds.width + 1) {
        throw new Error("mobile editor or Save extends beyond the viewport: " + JSON.stringify(bounds));
      }
      const zip = await JSZip.loadAsync(await save(page, "docx"));
      const content = await zip.file("word/document.xml").async("string");
      if (!/<w:numPr[ >]/.test(content) || !content.includes("Narrow mobile document 320")) throw new Error("the downloaded Word document lost the numbered paragraph");
      // The bulk controls sit below the file, inside the sheet's scroll area,
      // not over its single-file download button. Use those controls normally too.
      const saved = page.locator(".ed-out");
      const rowSelect = saved.getByRole("checkbox", { name: "Select Document.docx", exact: true });
      const packButton = saved.locator("[data-gallery-zip]");
      await rowSelect.tap();
      if (!(await packButton.isDisabled())) throw new Error("touch did not clear the only selected file");
      await rowSelect.tap();
      const [pack] = await Promise.all([page.waitForEvent("download"), packButton.tap()]);
      const parts = [];
      for await (const part of await pack.createReadStream()) parts.push(part);
      const bundle = await JSZip.loadAsync(Buffer.concat(parts));
      const bundled = await JSZip.loadAsync(await bundle.file("Document.docx").async("uint8array"));
      if ((await bundled.file("word/document.xml").async("string")) !== content) throw new Error("the ZIP download changed the Word document");
      return "Tab reveals the overflow tool; downloaded Word retains numbering and text; ZIP contains the same document";
    } finally { await ctx.close(); }
  });

  await test("on a phone the page reflows to the screen", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    try {
      await open(page, "/en/document-editor");
      const doc = page.getByRole("textbox", { name: "Document text" });
      await doc.waitFor();
      const r = await page.evaluate(() => {
        const d = document.querySelector("[aria-label='Document text']").getBoundingClientRect();
        return { sw: document.documentElement.scrollWidth, vw: innerWidth, w: d.width };
      });
      if (r.sw > r.vw) throw new Error(`scrolls sideways: ${r.sw} > ${r.vw}`);
      if (r.w < 300) throw new Error(`page only ${r.w} px wide`);
      const fs = await doc.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      if (fs < 13) throw new Error(`text ${fs}px, too small to read`);
      return `page ${Math.round(r.w)} px wide, text ${fs}px, no sideways scroll`;
    } finally { await ctx.close(); }
  });
});
