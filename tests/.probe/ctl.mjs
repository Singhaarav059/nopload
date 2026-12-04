import pw from "playwright-core"; const { chromium } = pw;
const [path, key] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const p = await b.newPage();
await p.goto(`${process.env.BASE || "http://localhost:3202"}${path}`); await p.waitForTimeout(2500);
await p.locator(`input[type=file]:not([webkitdirectory])`).first().setInputFiles("tests/fixtures/statement.pdf"); await p.waitForTimeout(2500);
console.log(p.url());
console.log(await p.evaluate((k) => [...document.querySelectorAll(`[id$="-${k}"], [name$="${k}"]`)].map((e) => `${e.tagName} id=${e.id} name=${e.getAttribute("name")} type=${e.type}`).join("\n"), key));
await b.close();
