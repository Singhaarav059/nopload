import pw from "playwright-core"; import { PDFDocument } from "pdf-lib";
const doc = await PDFDocument.create(); for (let i = 0; i < 40; i++) doc.addPage([595, 842]);
const b = await pw.chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-US",
  userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" });
await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, "deviceMemory", { get: () => 1, configurable: true }));
const p = await ctx.newPage(); p.setDefaultTimeout(60000);
await p.goto("http://localhost:3000/en/pdf-to-jpg", { waitUntil: "networkidle" });
await p.locator("input[type=file]").first().setInputFiles({ name: "forty.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) });
await p.getByLabel("Image format", { exact: true }).first().selectOption("png");
await p.getByLabel("Resolution (DPI)", { exact: true }).first().selectOption("300");
const n = p.locator("[data-heavy-job]"); await n.waitFor(); await n.scrollIntoViewIfNeeded();
console.log("sw", await p.evaluate(() => document.documentElement.scrollWidth));
await p.screenshot({ path: process.argv[2] + "/ph-heavy.png", scale: "css" });
await b.close();
