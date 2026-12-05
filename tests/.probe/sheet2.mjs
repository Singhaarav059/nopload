import { chromium } from "playwright-core";
const S = process.env.S;
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const page = await (await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })).newPage();
page.on("pageerror", (e) => console.log("pageerror:", e.message));
page.on("console", (m) => m.type() === "error" && console.log("console:", m.text().slice(0, 200)));
await page.goto(process.env.BASE_URL + "/en/spreadsheet-editor");
const g = page.getByRole("application", { name: /Spreadsheet/ });
await g.waitFor(); await page.waitForTimeout(1200);
const gb = await g.boundingBox();
const at = (c, r) => ({ x: gb.x + 44 + c * 96 + 48, y: gb.y + 24 + r * 24 + 12 });
const at2 = async (c, r) => { await page.evaluate(() => document.querySelector(".sx-grid").scrollIntoView({ block: "center" })); const q = await g.boundingBox(); return { x: q.x + 44 + c * 96 + 48, y: q.y + 24 + r * 24 + 12 }; };
const click = async (c, r, o) => { const p = await at2(c, r); await page.mouse.click(p.x, p.y, o); };
const cells = () => page.evaluate(() => [...document.querySelectorAll(".sx-cell")].map((e) => e.textContent).join("|"));
const bar = page.getByRole("textbox", { name: "Formula bar" });
const enter = async (t) => { await page.keyboard.type(t); await page.keyboard.press("Enter"); };
await click(0, 0);
for (const t of ["Name", "Cara", "Ann", "Bob"]) await enter(t);
await click(1, 0);
for (const t of ["Score", "30", "10", "20"]) await enter(t);
// point mode: =B2*2 by clicking B2
await click(2, 1); await page.keyboard.type("=");
await click(1, 1); await page.keyboard.type("*2"); await page.keyboard.press("Enter");
console.log("point:", await (async () => { await click(2, 1); return bar.inputValue(); })());
// fill handle: drag C2's handle to C4
const h = page.locator(".sx-handle"); const hb = await h.boundingBox();
await page.mouse.move(hb.x + 3, hb.y + 3); await page.mouse.down(); await page.mouse.move(hb.x + 3, (await at2(2, 3)).y, { steps: 5 }); await page.mouse.up();
await click(2, 3); console.log("filled C4:", await bar.inputValue());
console.log("cells:", await cells());
// sort by column A (cursor in A), header kept
await click(0, 2); await page.getByRole("button", { name: "Sort A to Z" }).click();
console.log("sorted:", await cells());
// insert a row above row 2: formulas move
await click(0, 1); await page.getByRole("button", { name: "Insert row" }).click();
await click(2, 2); console.log("after insert C3:", await bar.inputValue());
// total + currency format
await click(1, 5); await page.getByRole("combobox", { name: "Sum" }).selectOption("SUM");
await click(1, 5); console.log("autosum:", await bar.inputValue());
await page.getByRole("combobox", { name: "Number format" }).selectOption("currency");
console.log("currency:", await cells());
// second sheet referencing the first
await page.getByRole("button", { name: "Add sheet" }).click();
await click(0, 0); await enter("=Sheet1!B6*2");
console.log("sheet2:", await cells());
await page.getByRole("tab", { name: "Sheet1" }).click();
// chart of A1:B5
await click(0, 0); await page.keyboard.down("Shift"); await click(1, 4); await page.keyboard.up("Shift");
await page.getByRole("button", { name: "Chart" }).click(); await page.getByRole("button", { name: "Make chart" }).click();
await page.waitForTimeout(500);
console.log("chart:", await page.locator("section[aria-live]").last().innerHTML().then((h) => h.slice(0, 160)));
// PDF
await page.getByRole("combobox", { name: "Save as" }).selectOption("pdf");
await page.getByRole("button", { name: "Save", exact: true }).click();
const dl = page.locator("section[aria-live]").last().getByRole("button", { name: /download/i }).first();
await dl.waitFor({ timeout: 90000 });
const [d] = await Promise.all([page.waitForEvent("download"), dl.click()]);
await d.saveAs(`${S}/sheet-out.pdf`); console.log("pdf saved");
await page.screenshot({ path: `${S}/sheet-2.png` });
// phone
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500);
console.log("phone sw:", await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]));
await page.screenshot({ path: `${S}/sheet-phone.png` });
await b.close();
