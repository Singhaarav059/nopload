import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const page = await b.newPage();
await page.goto("http://localhost:3000/en/document-editor");
const doc = page.getByRole("textbox", { name: "Document text" });
await doc.waitFor(); await doc.click();
console.log("start:", (await doc.innerHTML()).slice(0, 120));
await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.press("Delete");
console.log("after delete:", await doc.innerHTML());
await page.keyboard.type("Quarterly report");

console.log("typed:", await doc.innerHTML(), await page.evaluate(() => { const s = getSelection(); return [s.anchorNode?.nodeName, s.anchorNode?.parentNode?.nodeName, s.anchorOffset]; }));
await page.getByRole("combobox", { name: "Style" }).selectOption("title");
console.log("styled:", await doc.innerHTML());
await b.close();
