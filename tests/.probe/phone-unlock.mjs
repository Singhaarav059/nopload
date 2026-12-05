import pw from "playwright-core"; const { chromium } = pw;
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const OUT = process.argv[2];
const b = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-US",
  userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" });
const p = await ctx.newPage(); p.setDefaultTimeout(60000);
await p.goto(`${BASE}/en/unlock-pdf`, { waitUntil: "networkidle" });
console.log("os", await p.evaluate(() => document.documentElement.dataset.os));
await p.locator("input[type=file]").first().setInputFiles("tests/fixtures/locked-report.pdf");
const pwIn = p.locator("input[type=password]").first(); await pwIn.waitFor();
await p.waitForTimeout(800);
const r = await p.evaluate(() => {
  const i = document.querySelector("input[type=password]"), e = document.querySelector("[data-show-password]");
  const a = i.getBoundingClientRect(), c = e.getBoundingClientRect();
  const vis = (s) => { const el = document.querySelector(s); return el ? getComputedStyle(el).display !== "none" && el.getBoundingClientRect().height > 0 : null; };
  return { input: [a.top, a.bottom, a.right].map(Math.round), eye: [c.top, c.bottom, c.right].map(Math.round), eyeInside: c.top >= a.top - 1 && c.bottom <= a.bottom + 1 && c.right <= a.right + 1,
    badges: vis(".tp-badges"), strip: vis(".tp-strip"), tip: !!document.querySelector('[role="note"]'), sw: document.documentElement.scrollWidth, workTop: Math.round(document.querySelector(".tp-work").getBoundingClientRect().top) };
});
console.log(JSON.stringify(r));
await p.screenshot({ path: `${OUT}/unlock-top.png` });
await pwIn.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${OUT}/unlock-pw.png` });
// empty page: header + chip
await p.goto(`${BASE}/en/unlock-pdf`, { waitUntil: "networkidle" });
await p.waitForTimeout(1500);
console.log(JSON.stringify(await p.evaluate(() => { const c = document.querySelector("[data-privacy-chip]"); const r = c?.getBoundingClientRect(); return { chip: c ? [Math.round(r.width), Math.round(r.height), c.innerText] : null, plainBadge: [...document.querySelectorAll(".tp-badges > p.tp-badge")].map((x) => getComputedStyle(x).display) }; })));
await p.screenshot({ path: `${OUT}/unlock-empty.png` });
// Lightbox: a multi-page result from Rotate
await p.goto(`${BASE}/en/rotate-pdf`, { waitUntil: "networkidle" });
await p.locator("input[type=file]").first().setInputFiles("tests/fixtures/statement.pdf");
await p.locator("[data-ws-run], button:has-text('Rotate PDF')").last().click();
const all = p.getByRole("button", { name: /See all \d+ pages/ }); await all.waitFor({ timeout: 90000 }); await all.click();
await p.getByRole("button", { name: "Page 1", exact: true }).click();
const dlg = p.getByRole("dialog"); await dlg.waitFor();
await p.waitForTimeout(2500);
console.log(JSON.stringify(await p.evaluate(() => { const v = document.querySelector("[data-page-view]"); const img = v.querySelector("img"); const r = img?.getBoundingClientRect(); return { vw: innerWidth, img: r ? [Math.round(r.left), Math.round(r.width)] : null, natural: img?.naturalWidth }; })));
await p.screenshot({ path: `${OUT}/lightbox.png` });
const box = await p.locator("[data-page-view]").boundingBox();
await p.touchscreen.tap(box.x + 5, box.y + 5).catch(() => {});
await b.close();
