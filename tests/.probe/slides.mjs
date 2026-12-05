import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("pageerror:", e.message));
page.on("console", (m) => { if (m.type() === "error") console.log("console:", m.text()); });
await page.goto(process.env.BASE_URL + "/en/slides-editor");
const st = page.getByRole("application", { name: /Slide \d/ });
await st.waitFor({ timeout: 30000 }); await page.waitForTimeout(600);
await st.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
const at = async (x, y) => { let q = null; for (let i = 0; i < 30; i++) { const n = await st.boundingBox(); if (q && n.y === q.y) break; q = n; await page.waitForTimeout(40); } const k = q.width / 960; return [q.x + x * k, q.y + y * k]; };
const click = async (x, y) => page.mouse.click(...(await at(x, y)));
await click(480, 230); await click(480, 230); await page.keyboard.type("Hello deck");
await click(480, 330); await click(480, 330); await page.keyboard.type("Subtitle here");
await click(10, 10);
console.log("texts:", await page.evaluate(() => [...document.querySelectorAll(".sl-stage .sl-tx")].map((e) => e.textContent)));
// A star, dragged right with snapping, then a picture-free content slide with bullets.
await page.getByRole("combobox", { name: "Shape" }).selectOption("star");
const [sx, sy] = await at(480, 270); await page.mouse.move(sx, sy); await page.mouse.down(); await page.mouse.move(sx + 150, sy + 5, { steps: 8 }); await page.mouse.up();
await page.getByRole("combobox", { name: "New slide" }).selectOption("content");
await click(480, 100); await click(480, 100); await page.keyboard.type("Agenda");
await click(480, 300); await click(480, 300); await page.keyboard.type("One"); await page.keyboard.press("Enter"); await page.keyboard.type("Two");
await click(950, 530);
console.log("slide 2:", await page.evaluate(() => document.querySelector(".sl-stage").innerHTML.match(/<ul>.*?<\/ul>/)?.[0]));
console.log("thumbs:", await page.getByRole("button", { name: /^Slide \d+$/ }).count());
await page.screenshot({ path: process.env.S + "/slides1.png", clip: { x: 256, y: 150, width: 1024, height: 700 } });
// Present.
await page.getByRole("button", { name: "Present", exact: true }).click();
await page.waitForTimeout(500);
console.log("present:", await page.getByRole("dialog").getAttribute("aria-label"));
await page.keyboard.press("ArrowLeft"); console.log("after left:", await page.getByRole("dialog").getAttribute("aria-label"));
await page.keyboard.press("Escape"); await page.waitForTimeout(300);
console.log("closed:", await page.getByRole("dialog").count());
// Save pptx and pdf.
const save = async (fmt) => {
  await page.getByRole("combobox", { name: "Save as" }).selectOption(fmt);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const dl = page.locator("section[aria-live]").last().getByRole("button", { name: /download/i }).first();
  await dl.waitFor({ timeout: 90000 });
  const [d] = await Promise.all([page.waitForEvent("download"), dl.click()]);
  const p = process.env.S + "/out." + fmt; await d.saveAs(p); return p;
};
console.log("pptx:", await save("pptx"));
console.log("pdf:", await save("pdf"));
// Reopen the pptx.
await page.locator("input[aria-label='Open a presentation']").setInputFiles(process.env.S + "/out.pptx");
await page.waitForTimeout(1500);
console.log("reopened texts:", await page.evaluate(() => [...document.querySelectorAll(".sl-stage .sl-tx")].map((e) => e.textContent)), "thumbs:", await page.getByRole("button", { name: /^Slide \d+$/ }).count());
await page.screenshot({ path: process.env.S + "/slides2.png", clip: { x: 256, y: 150, width: 1024, height: 700 } });
await b.close();
