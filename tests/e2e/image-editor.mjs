// The Image Editor (components/kit/custom/ImageEditor.tsx, lib/kit/lib/layers.ts):
// text already in a screenshot is read on the device and retyped in place, in the
// same weight and colour, light text on dark as well as dark on light; shapes,
// arrows and steps are layers that undo, redo and delete; turning the whole picture
// keeps them; and it all fits a phone.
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
  await page.waitForTimeout(200);
  return cv;
}

const layers = (page) => page.locator("ol[aria-label^=Layers] li").allTextContents();
const hexDist = (a, b) => Math.hypot(...[1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));

await suite(async ({ name, browser, test }) => {
  await test("text in a screenshot is read and retyped in place, same weight and colour", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      await load(page, browser);
      await page.getByRole("button", { name: "Edit text in picture" }).click();
      await page.locator(".ie-found").nth(2).waitFor({ timeout: 120000 });
      const titles = await page.locator(".ie-found").evaluateAll((els) => els.map((e) => e.title));
      if (!/1,250\.00/.test(titles[0]) || !/4242/.test(titles[2])) throw new Error(`read ${JSON.stringify(titles)}`);
      const retype = async (i, words) => {
        // The boxes let clicks through to the picture, which finds the line under the pointer.
        const b = await page.locator(".ie-found").nth(i).boundingBox();
        await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
        const ta = page.locator("textarea.ie-type");
        await ta.waitFor();
        await page.keyboard.type(words);
        await page.keyboard.press("Escape");
        await ta.waitFor({ state: "detached" });
      };
      await retype(2, "Paid with card ending 1881");
      await retype(0, "Invoice total: $980.00");
      const names = await layers(page);
      if (names.join("|") !== "Invoice total: $980.00|Paid with card ending 1881") throw new Error(`layers ${names}`);
      // The title is bold and dark; the bar's words regular and light.
      const look = async (label) => {
        await page.locator("ol[aria-label^=Layers] li button", { hasText: label }).click();
        return { bold: await page.getByRole("button", { name: "Bold", exact: true }).getAttribute("aria-pressed"), colour: await page.locator("input[aria-label='Colour: any colour']").inputValue() };
      };
      const title = await look("Invoice"), bar = await look("Paid");
      if (title.bold !== "true" || hexDist(title.colour, "#0f172a") > 40) throw new Error(`title ${JSON.stringify(title)}`);
      if (bar.bold !== "false" || hexDist(bar.colour, "#f1f5f9") > 40) throw new Error(`bar ${JSON.stringify(bar)}`);
      await page.getByRole("button", { name: "Save picture" }).click();
      await page.locator("section[aria-live] img").first().waitFor({ timeout: 20000 });
      return `read ${titles.length} lines; title bold ${title.colour}, bar regular ${bar.colour}`;
    } finally { await page.close(); }
  });

  await test("shapes, arrows and steps are layers: undo, redo, delete, and turning the picture keeps them", async () => {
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
      await page.locator("textarea.ie-type").waitFor();
      await page.keyboard.type("Look here"); await page.keyboard.press("Escape");
      let names = await layers(page);
      if (names.join("|") !== "Look here|Step 2|Step 1|Arrow|Rectangle") throw new Error(`layers ${names}`);
      await page.locator("ol[aria-label^=Layers] li button", { hasText: "Look here" }).click();
      await page.keyboard.press("Delete");
      names = await layers(page);
      if (names.join("|") !== "Step 2|Step 1|Arrow|Rectangle") throw new Error(`layers ${names}`);
      await page.keyboard.press("ControlOrMeta+z");
      if ((await layers(page)).join("|") !== "Look here|Step 2|Step 1|Arrow|Rectangle") throw new Error("undo didn't bring the text back");
      await page.keyboard.press("ControlOrMeta+Shift+z");
      if ((await layers(page)).length !== 4) throw new Error("redo");
      await page.locator("ol[aria-label^=Layers] li button", { hasText: "Step 2" }).click();
      await page.keyboard.press("Delete");
      names = await layers(page);
      if (names.join("|") !== "Step 1|Arrow|Rectangle") throw new Error(`after delete ${names}`);
      const size = page.locator(".ie-bar span.tabular");
      const before = await size.textContent();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Rotate right" }).click();
      const after = await size.textContent();
      if (before.split(" × ").reverse().join(" × ") !== after) throw new Error(`${before} → ${after}`);
      if ((await layers(page)).length !== 3) throw new Error("rotating lost layers");
      return `typed text, 4 layers, undo/redo/delete; ${before} → ${after} with the layers kept`;
    } finally { await page.close(); }
  });

  await test("on a phone: the editor fits and a rectangle can be drawn", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, ...(name === "firefox" ? {} : { hasTouch: false }) });
    const page = await ctx.newPage();
    try {
      const cv = await load(page, browser);
      const c = await cv.boundingBox();
      await page.keyboard.press("r");
      await page.mouse.move(c.x + 10, c.y + 10); await page.mouse.down(); await page.mouse.move(c.x + c.width * 0.6, c.y + c.height * 0.6, { steps: 4 }); await page.mouse.up();
      const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth }));
      if (r.sw > r.vw) throw new Error(`scrolls sideways: ${r.sw} > ${r.vw}`);
      if (c.width < 300) throw new Error(`picture only ${c.width} px wide`);
      if ((await layers(page)).join() !== "Rectangle") throw new Error("no rectangle");
      return `picture ${Math.round(c.width)} px wide, no sideways scroll`;
    } finally { await ctx.close(); }
  });
});
