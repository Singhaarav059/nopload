import pw from "playwright-core"; const { chromium } = pw;
const [slug, ...files] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
await p.goto(`http://localhost:3202/en/${slug}`); await p.waitForTimeout(2500);
await p.locator(`input[type=file]:not([webkitdirectory])`).first().setInputFiles(files); await p.waitForTimeout(3000);
console.log(await p.evaluate(() => [...document.querySelectorAll("main button, main [role=button]")].map((b) => (b.getAttribute("aria-label") || b.textContent.trim()).slice(0, 40)).filter(Boolean).join(" | ")));
await b.close();
