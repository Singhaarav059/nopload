import pw from "playwright-core"; const { chromium } = pw;
const [slug, out, ...files] = process.argv.slice(2);
const W = +(process.env.W || 1280), H = +(process.env.H || 900);
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const errs = []; p.on("pageerror", (e) => errs.push("pageerror " + e.message)); p.on("console", (m) => m.type() === "error" && errs.push("console " + m.text()));
await p.goto(`${process.env.BASE || "http://localhost:3202"}/en/${slug}`); await p.waitForTimeout(3000);
if (files.length) { await p.locator(`input[type=file]:not([webkitdirectory])`).first().setInputFiles(files); await p.waitForTimeout(4000); }
await p.screenshot({ path: out, fullPage: process.env.FULL === "1" });
console.log(await p.evaluate(() => document.querySelector("main").innerText.slice(0, 1500)));
console.log(errs.slice(0, 5).join("\n"));
await b.close();
