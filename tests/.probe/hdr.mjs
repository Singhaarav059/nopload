import pw from "playwright-core"; const { chromium } = pw;
import { writeFileSync } from "node:fs";
const BASE = process.env.BASE || "http://localhost:3000", OUT = process.argv[2];
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const rows = [];
for (const lang of ["en", "ar"]) for (const [vw, vh] of [[1280, 800], [820, 900], [360, 700]]) for (const scheme of ["light", "dark"]) {
  const ctx = await b.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
  await ctx.addInitScript((t) => { try { localStorage.setItem("theme", t); localStorage.setItem("nopload:welcomed", "1"); } catch {} }, scheme);
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(`${BASE}/${lang}/merge-pdf`); await p.waitForTimeout(2500);
  const tag = `${lang}-${vw}-${scheme}`;
  await p.locator("header").first().screenshot({ path: `${OUT}/${tag}-h.png` });
  if (await p.locator(".side-foot").isVisible()) await p.locator(".side-foot").screenshot({ path: `${OUT}/${tag}-s.png` });
  const info = await p.evaluate(() => {
    const c = document.querySelector('[data-coffee="header"]'); const r = c.getBoundingClientRect();
    const inHeader = !!document.querySelector("header [data-install-button]");
    return { coffee: [Math.round(r.left), Math.round(r.right), Math.round(r.width)], visible: r.width > 0 && getComputedStyle(c).visibility !== "hidden", name: c.textContent.trim(), installInHeader: inHeader, overflow: document.documentElement.scrollWidth > innerWidth, vw: innerWidth };
  });
  // the phone menu has the install button
  if (vw < 768) { await p.locator('header button[aria-haspopup="dialog"]').click(); await p.waitForTimeout(400); info.menuInstall = await p.locator('[role=dialog] [data-install-button]').count(); }
  rows.push({ tag, ...info, errs: errs.length }); await ctx.close();
}
await b.close();
const img = (f) => `<img src="${f}" onerror="this.remove()" style="max-width:860px">`;
writeFileSync(`${OUT}/sheet.html`, `<body style="margin:0;padding:8px;font:11px sans-serif;background:#888;display:grid;gap:6px">${rows.map((r) => `<div><b>${r.tag}</b><br>${img(r.tag + "-h.png")} ${img(r.tag + "-s.png")}</div>`).join("")}</body>`);
console.log(rows.map((r) => JSON.stringify(r)).join("\n"));
