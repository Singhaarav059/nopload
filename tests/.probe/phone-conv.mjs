import pw from "playwright-core";
const b = await pw.chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-US",
  userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" });
const p = await ctx.newPage();
await p.goto("http://localhost:3000/en/pdf-to-word", { waitUntil: "networkidle" });
await p.screenshot({ path: process.argv[2] + "/ph-conv.png", scale: "css" });
await b.close();
