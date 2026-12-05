import { chromium } from "playwright-core";
const S = process.env.S;
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const page = await (await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })).newPage();
page.on("pageerror", (e) => console.log("pageerror:", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console:", m.text().slice(0, 200)));
await page.goto(process.env.BASE_URL + "/en/spreadsheet-editor");
const g = page.getByRole("application", { name: /Spreadsheet/ });
await g.waitFor(); await page.waitForTimeout(1200);
const box = await g.boundingBox();
await page.mouse.click(box.x + 44 + 20, box.y + 24 + 10); // A1
const type = async (t) => { await page.keyboard.type(t); await page.keyboard.press("Enter"); };
for (const t of ["Item", "Pen", "Book", "Bag"]) await type(t);
await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowUp");
await page.keyboard.press("ArrowRight");
for (const t of ["Price", "1.5", "12", "30"]) await type(t);
await type("=SUM(B2:B4)");
await page.waitForTimeout(300);
const txt = await page.evaluate(() => [...document.querySelectorAll(".sx-cell")].map((e) => e.textContent).join("|"));
console.log("cells:", txt);
console.log("bar:", await page.getByRole("textbox", { name: "Formula bar" }).inputValue(), "| cell:", await page.getByLabel("Cell").textContent());
await page.keyboard.press("ArrowUp");
console.log("B5 raw:", await page.getByRole("textbox", { name: "Formula bar" }).inputValue());
// undo the sum
await page.keyboard.press("ControlOrMeta+z");
console.log("after undo:", await page.evaluate(() => [...document.querySelectorAll(".sx-cell")].map((e) => e.textContent).join("|")));
await page.keyboard.press("ControlOrMeta+Shift+z");
await page.screenshot({ path: `${S}/sheet-1.png` });
// save xlsx
await page.getByRole("button", { name: "Save", exact: true }).click();
const dl = page.locator("section[aria-live]").last().getByRole("button", { name: /download/i }).first();
await dl.waitFor({ timeout: 30000 });
const [d] = await Promise.all([page.waitForEvent("download"), dl.click()]);
await d.saveAs(`${S}/sheet-out.xlsx`);
console.log("saved", d.suggestedFilename());
await b.close();
