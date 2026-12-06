// The Screenshot & Image Editor (components/kit/custom/image-editor, lib/kit/lib/layers.ts):
// text already in a screenshot is read on the device and retyped in place, in the same weight
// and colour, light text on dark as well as dark on light; shapes, arrows and steps are layers
// that undo, redo, delete and drag into a new order; turning the whole picture keeps them;
// size and canvas changes wait for Apply; export says the file's size before saving; the
// editor is one screen (nothing moves when something is chosen) and on a phone the picture
// comes first with the settings in a sheet.
//
//   node tests/e2e/image-editor.mjs chromium
import { open, suite } from "./kit.mjs";

// A made-up screenshot: a bold title on a light gradient, and regular light text on a dark bar.
async function screenshot(browser) {
  const p = await browser.newPage({ viewport: { width: 1000, height: 600 }, deviceScaleFactor: 1 });
  await p.setContent(`<div id=s style="width:760px;padding:28px;background:linear-gradient(90deg,#f8fafc,#e2e8f0);font:22px Arial">
    <div style="font-weight:700;font-size:30px;color:#0f172a">Invoice total: $1,250.00</div>
    <div style="color:#475569;margin-top:10px">Due on 12 December 2026</div>
    <div style="background:#1e293b;color:#f1f5f9;padding:14px;margin-top:18px;border-radius:8px">Pay now with card ending 4242</div></div>`);
  const buffer = await p.locator("#s").screenshot();
  await p.close();
  return { name: "shot.png", mimeType: "image/png", buffer };
}

async function load(page, browser) {
  await open(page, "/en/image-editor");
  await page.locator("input[type=file]").first().setInputFiles(await screenshot(browser));
  const cv = page.locator("canvas[aria-label='Picture being edited']");
  await cv.waitFor();
  await page.waitForTimeout(300);
  return cv;
}

const tab = (page, name) => page.getByRole("tab", { name, exact: true }).click();
const layers = async (page) => { await tab(page, "Layers"); return page.locator("ul[aria-label=Layers] li[data-id] .ied-name").allTextContents(); };
const pickLayer = async (page, label) => { await tab(page, "Layers"); await page.locator("ul[aria-label=Layers] li[data-id] .ied-name", { hasText: label }).click(); };
const hexDist = (a, b) => Math.hypot(...[1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));
// Where the editor's parts are, to check nothing moved.
const boxes = (page) => page.evaluate(() => [...document.querySelectorAll(".ied-top, .ied-tools, .ied-pane, .ied-stage, .ied-side, .ied-status")].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(","); }).join(" "));

await suite(async ({ name, browser, test }) => {
  await test("text in a screenshot is read and retyped in place, same weight and colour", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      await load(page, browser);
      await page.getByRole("button", { name: "Edit text in picture" }).first().click();
      await page.locator(".ie-found").nth(2).waitFor({ timeout: 120000 });
      const titles = await page.locator(".ie-found").evaluateAll((els) => els.map((e) => e.title));
      if (!/1,250\.00/.test(titles[0]) || !/4242/.test(titles[2])) throw new Error(`read ${JSON.stringify(titles)}`);
      const retype = async (i, words) => {
        const at = await boxes(page);
        const b = await page.locator(".ie-found").nth(i).boundingBox();
        // Three clicks take the whole line (one places the caret, two take a word), as in a word processor.
        await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { clickCount: 3 });
        const ta = page.locator("textarea.ie-type");
        await ta.waitFor({ state: "attached" });
        // Choosing a line moves nothing.
        if ((await boxes(page)) !== at) throw new Error("the editor moved when a line was chosen");
        await page.keyboard.type(words);
        await page.keyboard.press("Escape");
        await ta.waitFor({ state: "detached" });
      };
      await retype(2, "Paid with card ending 1881");
      await retype(0, "Invoice total: $980.00");
      const names = await layers(page);
      // Each line lands when its look is matched, so the order between the two can vary.
      if ([...names].sort().join("|") !== "Invoice total: $980.00|Paid with card ending 1881") throw new Error(`layers ${names}`);
      // The title is bold and dark; the bar's words regular and light.
      const look = async (label) => {
        await pickLayer(page, label);
        await tab(page, "Edit");
        return { bold: await page.getByRole("button", { name: "Bold", exact: true }).getAttribute("aria-pressed"), colour: await page.locator("input[aria-label='Colour: any colour']").inputValue() };
      };
      const title = await look("Invoice"), bar = await look("Paid");
      if (title.bold !== "true" || hexDist(title.colour, "#0f172a") > 40) throw new Error(`title ${JSON.stringify(title)}`);
      if (bar.bold !== "false" || hexDist(bar.colour, "#f1f5f9") > 40) throw new Error(`bar ${JSON.stringify(bar)}`);
      await page.getByRole("button", { name: "Export" }).first().click();
      await page.locator("[data-size]").filter({ hasText: /KB|MB/ }).waitFor({ timeout: 30000 });
      // The button saves the file itself: no second download to find.
      const saved = page.waitForEvent("download", { timeout: 20000 });
      await page.getByRole("button", { name: "Save picture" }).click();
      const file = await saved;
      if (!/\.png$/i.test(file.suggestedFilename())) throw new Error(`saved ${file.suggestedFilename()}`);
      return `read ${titles.length} lines; title bold ${title.colour}, bar regular ${bar.colour}`;
    } finally { await page.close(); }
  });

  await test("shapes, arrows and steps are layers: undo, redo, delete, drag to reorder, and turning the picture keeps them", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      const cv = await load(page, browser);
      const c = await cv.boundingBox();
      const dragOn = async (key, x0, y0, x1, y1) => { await page.keyboard.press(key); await page.mouse.move(c.x + c.width * x0, c.y + c.height * y0); await page.mouse.down(); await page.mouse.move(c.x + c.width * x1, c.y + c.height * y1, { steps: 4 }); await page.mouse.up(); };
      await dragOn("r", 0.05, 0.1, 0.5, 0.4);
      await dragOn("a", 0.9, 0.2, 0.6, 0.3);
      await page.keyboard.press("n"); await page.mouse.click(c.x + 20, c.y + 20);
      await page.keyboard.press("n"); await page.mouse.click(c.x + 60, c.y + 20);
      // New text: click with the text tool and type.
      await page.keyboard.press("t"); await page.mouse.click(c.x + c.width * 0.3, c.y + c.height * 0.8);
      await page.locator("textarea.ie-type").waitFor({ state: "attached" });
      await page.keyboard.type("Look here"); await page.keyboard.press("Escape");
      let names = await layers(page);
      if (names.join("|") !== "Look here|Step 2|Step 1|Arrow|Rectangle") throw new Error(`layers ${names}`);
      await pickLayer(page, "Look here");
      await page.keyboard.press("Delete");
      names = await layers(page);
      if (names.join("|") !== "Step 2|Step 1|Arrow|Rectangle") throw new Error(`layers ${names}`);
      await page.keyboard.press("ControlOrMeta+z");
      if ((await layers(page)).join("|") !== "Look here|Step 2|Step 1|Arrow|Rectangle") throw new Error("undo didn't bring the text back");
      await page.keyboard.press("ControlOrMeta+Shift+z");
      if ((await layers(page)).length !== 4) throw new Error("redo");
      // Drag the rectangle (bottom) above step 2 (top) by its grip.
      const grip = await page.locator("ul[aria-label=Layers] li[data-id]", { hasText: "Rectangle" }).locator(".ied-grip").boundingBox();
      const top = await page.locator("ul[aria-label=Layers] li[data-id]").first().boundingBox();
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2); await page.mouse.down();
      await page.mouse.move(grip.x + grip.width / 2, top.y + 4, { steps: 6 }); await page.mouse.up();
      names = await layers(page);
      if (names.join("|") !== "Rectangle|Step 2|Step 1|Arrow") throw new Error(`after dragging ${names}`);
      await pickLayer(page, "Step 2");
      await page.keyboard.press("Delete");
      names = await layers(page);
      if (names.join("|") !== "Rectangle|Step 1|Arrow") throw new Error(`after delete ${names}`);
      const size = page.locator(".ied-title .ied-dim");
      const before = await size.textContent();
      await page.keyboard.press("Escape");
      await tab(page, "Canvas");
      await page.getByRole("button", { name: "Turn right" }).click();
      const after = await size.textContent();
      if (before.split(" × ").reverse().join(" × ") !== after) throw new Error(`${before} → ${after}`);
      if ((await layers(page)).length !== 3) throw new Error("rotating lost layers");
      return `typed text, 4 layers, undo/redo/delete/drag; ${before} → ${after} with the layers kept`;
    } finally { await page.close(); }
  });

  await test("size and canvas changes wait for Apply; one screen at 1000 × 650; export gives the size first", async () => {
    const page = await browser.newPage({ viewport: { width: 1000, height: 650 } });
    try {
      await load(page, browser);
      const size = page.locator(".ied-title .ied-dim");
      const was = await size.textContent();
      const [W, H] = was.split(" × ").map(Number);
      await tab(page, "Canvas");
      // Typing a width changes nothing until Apply.
      const canvasW = page.locator("section", { hasText: "Canvas size" }).getByLabel("Width");
      await canvasW.fill(String(W + 100));
      await page.waitForTimeout(300);
      if ((await size.textContent()) !== was) throw new Error("the canvas changed while typing");
      await page.getByRole("button", { name: "Apply canvas size" }).click();
      if ((await size.textContent()) !== `${W + 100} × ${H}`) throw new Error(`canvas → ${await size.textContent()}`);
      // Scale (like Straighten): the number waits for Enter.
      const sc = page.getByLabel("Scale value");
      await sc.fill("50");
      await page.waitForTimeout(300);
      if ((await size.textContent()) !== `${W + 100} × ${H}`) throw new Error("scaled while typing");
      await sc.press("Enter");
      if ((await size.textContent()) !== `${Math.round((W + 100) / 2)} × ${Math.round(H / 2)}`) throw new Error(`scale → ${await size.textContent()}`);
      // Everything is inside the screen; the page doesn't scroll.
      const out = await page.evaluate(() => [...document.querySelectorAll(".ied-top button, .ied-top label, .ied-tools, .ied-tab")].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > innerHeight + 1 || r.right > innerWidth + 1; }).map((e) => e.getAttribute("aria-label") ?? e.textContent));
      if (out.length) throw new Error(`outside the screen: ${out.join(", ")}`);
      await page.getByRole("button", { name: "Export" }).first().click();
      await page.getByRole("button", { name: "JPG", exact: true }).click();
      const est = await page.locator("[data-size]").filter({ hasText: /KB|MB/ }).textContent({ timeout: 30000 });
      return `canvas ${was} → ${W + 100} × ${H} on Apply only; JPG about ${est}`;
    } finally { await page.close(); }
  });

  await test("on a phone: the picture first, a rectangle can be drawn, settings in a sheet", async () => {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 700 }, ...(name === "firefox" ? {} : { hasTouch: false }) });
    const page = await ctx.newPage();
    try {
      const cv = await load(page, browser);
      const c = await cv.boundingBox();
      await page.keyboard.press("r");
      await page.mouse.move(c.x + 10, c.y + 10); await page.mouse.down(); await page.mouse.move(c.x + c.width * 0.6, c.y + c.height * 0.6, { steps: 4 }); await page.mouse.up();
      const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth }));
      if (r.sw > r.vw) throw new Error(`scrolls sideways: ${r.sw} > ${r.vw}`);
      if (c.width < 300) throw new Error(`picture only ${c.width} px wide`);
      if (await page.locator(".ied-side").isVisible()) throw new Error("the settings cover the picture before they're asked for");
      await page.getByRole("button", { name: "Settings and layers" }).dispatchEvent("click");
      if ((await layers(page)).join() !== "Rectangle") throw new Error("no rectangle");
      const sheet = await page.locator(".ied-side").boundingBox();
      if (sheet.y + sheet.height > 700 - 50 || sheet.y < 200) throw new Error(`sheet at ${sheet.y}–${sheet.y + sheet.height}`);
      return `picture ${Math.round(c.width)} px wide, no sideways scroll, sheet from ${Math.round(sheet.y)} px`;
    } finally { await ctx.close(); }
  });
});
