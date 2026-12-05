import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const p = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
await p.goto("http://localhost:3000/en/zz-scenes"); await p.waitForTimeout(6000);
console.log(await p.evaluate(() => {
  document.getAnimations().forEach((a) => a.pause());
  const out = {};
  for (const sel of [".sc-sound .sc-bar", ".sc-split .sc-scissors", ".sc-lock .sc-drop", ".sc-stamp .sc-press", ".sc-scan .sc-look", ".sc-machine .sc-gear"]) {
    const els = [...document.querySelectorAll(sel)].slice(0, 3);
    out[sel] = els.map((e) => { const bb = e.getBBox(); return [Math.round(bb.x), Math.round(bb.y), Math.round(bb.width), Math.round(bb.height), e.getAttribute("x")]; });
  }
  return JSON.stringify(out);
}));
await b.close();
