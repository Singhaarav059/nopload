// The Slides editor (components/kit/custom/SlidesEditor.tsx, lib/kit/lib/slides.ts):
// typing into placeholders, bullets, shapes that snap to the slide's centre, slides added
// and reordered, undo, presenting with the keys; the deck saves as PowerPoint with its
// text and notes, opens again, opens a PowerPoint from elsewhere, and saves as PDF; it
// fits a phone, where two taps start typing.
//
//   node tests/e2e/slides-editor.mjs chromium
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { fixture, open, suite } from "./kit.mjs";

async function load(page) {
  await open(page, "/en/slides-editor");
  const st = page.getByRole("application", { name: /^Slide \d+ of \d+$/ });
  await st.waitFor();
  await st.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
  // A point on the slide (in its own 960-wide units), once the page has stopped scrolling.
  const at = async (x, y) => {
    let q = null;
    for (let i = 0; i < 40; i++) { const n = await st.boundingBox(); if (q && n.y === q.y) break; q = n; await page.waitForTimeout(40); }
    const k = q.width / 960;
    return [q.x + x * k, q.y + y * k];
  };
  const click = async (x, y) => page.mouse.click(...(await at(x, y)));
  const texts = () => page.evaluate(() => [...document.querySelectorAll(".sl-stage .sl-tx")].map((e) => e.textContent));
  return { st, at, click, texts };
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

await suite(async ({ browser, test }) => {
  await test("placeholders, bullets, snapping shapes, slides, undo and presenting", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      const { at, click, texts } = await load(page);
      await click(480, 230); await click(480, 230); await page.keyboard.type("Hello deck");
      await click(480, 330); await click(480, 330); await page.keyboard.type("Subtitle");
      await click(940, 520);
      if ((await texts()).join("|") !== "Hello deck|Subtitle") throw new Error(`typed ${(await texts()).join("|")}`);
      // A shape dragged near the middle snaps to it.
      await page.getByRole("combobox", { name: "Shape" }).selectOption("rect");
      const [x0, y0] = await at(480, 270), [x1] = await at(700, 270), [xs] = await at(484, 270);
      await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y0 + 2, { steps: 6 }); await page.mouse.move(xs, y0, { steps: 6 }); await page.mouse.up();
      const left = await page.evaluate(() => [...document.querySelectorAll(".sl-stage .sl-el")].at(-1).style.left);
      if (left !== "360px") throw new Error(`shape at ${left}, not snapped to the centre (360px)`);
      // A content slide with bullets, then the slides reordered and the move undone.
      await page.getByRole("combobox", { name: "New slide" }).selectOption("content");
      await click(480, 100); await click(480, 100); await page.keyboard.type("Agenda");
      await click(480, 300); await click(480, 300); await page.keyboard.type("One"); await page.keyboard.press("Enter"); await page.keyboard.type("Two");
      await click(940, 520);
      const list = await page.evaluate(() => document.querySelector(".sl-stage").innerHTML.match(/<ul>.*?<\/ul>/)?.[0]);
      if (list !== "<ul><li>One</li><li>Two</li></ul>") throw new Error(`bullets ${list}`);
      await page.getByRole("button", { name: "Move slide up" }).click();
      if (!(await page.getByRole("button", { name: "Slide 1" }).evaluate((b) => b.textContent.includes("Agenda")))) throw new Error("slide not moved up");
      await page.getByRole("button", { name: "Undo" }).click();
      if (!(await page.getByRole("button", { name: "Slide 1" }).evaluate((b) => b.textContent.includes("Hello deck")))) throw new Error("undo didn't put the slides back");
      // Present from the start: the keys move through the slides; Escape ends it.
      await page.getByRole("button", { name: "Slide 1" }).click();
      await page.getByRole("button", { name: "Present", exact: true }).click();
      const show = page.getByRole("dialog");
      await show.waitFor();
      await page.keyboard.press("ArrowRight");
      if (await show.getAttribute("aria-label") !== "Presenting slide 2 of 2") throw new Error(`present ${await show.getAttribute("aria-label")}`);
      await page.keyboard.press("Escape");
      await show.waitFor({ state: "detached", timeout: 5000 });
      return "title, subtitle, bullets, centre snap at 360px, move up + undo, present 1→2, Escape";
    } finally { await page.close(); }
  });

  for (const [width, height] of [[320, 640], [667, 320]]) {
    await test("present keyboard at " + width + "×" + height + ": contain focus, stop, then export", async () => {
      const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, acceptDownloads: true });
      const page = await ctx.newPage();
      try {
        await load(page);
        await page.getByRole("combobox", { name: "New slide" }).selectOption("content");
        await page.getByRole("button", { name: "Slide 1", exact: true }).click();
        const start = page.getByRole("button", { name: "Present", exact: true });
        const show = page.locator(".sl-show");
        await start.click();
        await show.waitFor();
        await page.waitForFunction(() => document.activeElement?.matches(".sl-show"));
        await page.keyboard.press("ArrowRight");
        if (await show.getAttribute("aria-label") !== "Presenting slide 2 of 2") throw new Error("arrow shortcut didn't advance from the show surface");

        const stop = show.getByRole("button", { name: "Stop presenting" });
        await page.keyboard.press("Shift+Tab");
        if (!(await stop.evaluate((el) => el === document.activeElement))) throw new Error("Shift+Tab from show surface missed Stop presenting");
        await page.keyboard.press("Tab");
        if (!(await stop.evaluate((el) => el === document.activeElement))) throw new Error("Tab escaped the presentation");
        await stop.press("Space");
        await show.waitFor({ state: "detached", timeout: 5000 });
        if (!(await start.evaluate((el) => el === document.activeElement))) throw new Error("Space on Stop didn't restore focus to Present");

        await page.waitForFunction(() => !document.fullscreenElement && !document.webkitFullscreenElement);
        await start.press("Enter");
        await show.waitFor();
        await stop.press("Enter");
        await show.waitFor({ state: "detached", timeout: 5000 });
        if (!(await start.evaluate((el) => el === document.activeElement))) throw new Error("Enter on Stop didn't restore focus to Present");
        const pdf = await PDFDocument.load(await save(page, "pdf"));
        if (pdf.getPageCount() !== 2) throw new Error("expected a two-page presentation export after exiting");
        return "native Stop activated by Space and Enter; focus restored; two PDF pages";
      } finally { await ctx.close(); }
    });
  }

  await test("saves PowerPoint with text and notes, opens it again and others, saves PDF", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    try {
      await load(page);
      await page.getByRole("button", { name: "New", exact: true }).click();
      await page.getByRole("button", { name: "Pitch" }).click();
      await page.getByRole("textbox", { name: "Speaker notes" }).fill("Smile and breathe");
      const pptx = await save(page, "pptx");
      const zip = await JSZip.loadAsync(pptx);
      const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
      if (slides.length !== 5) throw new Error(`${slides.length} slides`);
      const s1 = await zip.file("ppt/slides/slide1.xml").async("string");
      if (!s1.includes("Your company")) throw new Error("title text missing from slide 1");
      const notes = (await Promise.all(Object.keys(zip.files).filter((f) => /notesSlide\d+\.xml$/.test(f)).map((f) => zip.file(f).async("string")))).join("");
      if (!notes.includes("Smile and breathe")) throw new Error("speaker notes missing");
      // What was saved opens again.
      await page.locator("input[aria-label='Open a presentation']").setInputFiles({ name: "Saved.pptx", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", buffer: pptx });
      await page.waitForFunction(() => document.querySelector("input[aria-label='Presentation name']")?.value === "Saved", null, { timeout: 15000 });
      if (!(await page.evaluate(() => [...document.querySelectorAll(".sl-stage .sl-tx")].some((e) => e.textContent === "Your company")))) throw new Error("reopened deck lost its title");
      const n = await page.getByRole("button", { name: /^Slide \d+$/ }).count();
      if (n !== 5) throw new Error(`reopened ${n} slides`);
      // A PowerPoint from elsewhere, then PDF.
      await page.locator("input[aria-label='Open a presentation']").setInputFiles(fixture("plan.pptx"));
      await page.waitForFunction(() => document.querySelector("input[aria-label='Presentation name']")?.value === "plan", null, { timeout: 15000 });
      const other = await page.getByRole("button", { name: /^Slide \d+$/ }).count();
      const pdf = await PDFDocument.load(await save(page, "pdf"));
      if (pdf.getPageCount() !== other) throw new Error(`PDF has ${pdf.getPageCount()} pages for ${other} slides`);
      return `pptx: 5 slides, title and notes; reopened; plan.pptx ${other} slide(s) → PDF ${pdf.getPageCount()} page(s)`;
    } finally { await ctx.close(); }
  });

  await test("on a phone the slide fits and two taps start typing", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    try {
      const { st, at, texts } = await load(page);
      const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth }));
      if (r.sw > r.vw) throw new Error(`scrolls sideways: ${r.sw} > ${r.vw}`);
      const w = (await st.boundingBox()).width;
      if (w < 320) throw new Error(`slide only ${w} px wide`);
      const p = await at(480, 230);
      await page.touchscreen.tap(...p);
      await page.touchscreen.tap(...p);
      await page.locator(".sl-stage [contenteditable]").waitFor({ timeout: 5000 });
      await page.keyboard.type("On the go");
      if (!(await texts()).includes("On the go")) throw new Error(`typed ${(await texts()).join("|")}`);
      return `slide ${Math.round(w)} px wide, no sideways scroll, tap-tap-type works`;
    } finally { await ctx.close(); }
  });
});
