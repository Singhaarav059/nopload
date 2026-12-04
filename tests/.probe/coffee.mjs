// Looks at every "Buy me a coffee" spot: en/ar, desktop/phone, light/dark.
import pw from "playwright-core"; const { chromium } = pw;
import { writeFileSync } from "node:fs";
const BASE = process.env.BASE || "http://localhost:3000", OUT = process.argv[2];
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const rows = [];
for (const lang of ["en", "ar"]) for (const [vw, vh] of [[1280, 900], [360, 700]]) for (const scheme of ["light", "dark"]) {
  const ctx = await b.newContext({ viewport: { width: vw, height: vh }, colorScheme: scheme, deviceScaleFactor: 1 });
  await ctx.addInitScript((t) => { try { localStorage.setItem("theme", t); } catch {} }, scheme);
  const p = await ctx.newPage();
  const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(`${BASE}/${lang}/rotate-pdf`); await p.waitForTimeout(2500);
  await p.locator("input[type=file]:not([webkitdirectory])").first().setInputFiles("tests/fixtures/report.pdf"); await p.waitForTimeout(2000);
  await p.locator("aside button.btn-primary:visible, main button.btn-primary:visible").first().click();
  await p.locator("[data-coffee-nudge]").waitFor({ timeout: 60000 });
  const tag = `${lang}-${vw}-${scheme}`;
  const n = p.locator("[data-coffee-nudge]"); await n.scrollIntoViewIfNeeded();
  await n.screenshot({ path: `${OUT}/${tag}-result.png` });
  const f = p.locator('[data-coffee="footer"]'); await f.scrollIntoViewIfNeeded();
  await f.locator("xpath=../..").screenshot({ path: `${OUT}/${tag}-footer.png` });
  const side = p.locator('[data-coffee="sidebar"]');
  const sideVis = await side.isVisible();
  if (sideVis) await p.locator(".side-foot").screenshot({ path: `${OUT}/${tag}-side.png` });
  const info = await p.evaluate(() => ({
    dir: document.documentElement.dir, theme: getComputedStyle(document.body).backgroundColor,
    overflow: document.documentElement.scrollWidth > innerWidth,
    links: [...document.querySelectorAll("[data-coffee]")].map((a) => [a.dataset.coffee, a.getAttribute("href"), a.target, a.rel, a.getBoundingClientRect().width | 0]),
  }));
  rows.push({ tag, sideVis, ...info, errs });
  await ctx.close();
}
await b.close();
writeFileSync(`${OUT}/info.json`, JSON.stringify(rows, null, 1));
const img = (f) => `<img src="${f}" onerror="this.remove()">`;
writeFileSync(`${OUT}/sheet.html`, `<body style="margin:0;padding:10px;font:12px sans-serif;background:#888;display:grid;grid-template-columns:repeat(2,1fr);gap:10px">${rows.map((r) => `<div style="background:#ccc;padding:6px"><b>${r.tag}</b><br>${img(r.tag + "-result.png")}<br>${img(r.tag + "-footer.png")}<br>${img(r.tag + "-side.png")}</div>`).join("")}</body>`);
console.log(rows.map((r) => `${r.tag} dir=${r.dir} side=${r.sideVis} overflow=${r.overflow} errs=${r.errs.length} ${JSON.stringify(r.links)}`).join("\n"));
