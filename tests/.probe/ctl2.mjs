import pw from "playwright-core"; const { chromium } = pw;
const [path] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const p = await b.newPage();
await p.goto(`${process.env.BASE || "http://localhost:3202"}${path}`); await p.waitForTimeout(2500);
await p.locator(`input[type=file]:not([webkitdirectory])`).first().setInputFiles("tests/fixtures/statement.pdf"); await p.waitForTimeout(3000);
console.log(p.url());
console.log(await p.evaluate(() => (document.querySelector("h1")?.textContent ?? "") + "\n" + [...document.querySelectorAll("main select, main input, main [role=radio]")].map((e) => `${e.tagName} ${e.id} ${e.type}`).join("\n") + "\n---\n" + document.querySelector("main").innerText.slice(0, 600)));
await b.close();
