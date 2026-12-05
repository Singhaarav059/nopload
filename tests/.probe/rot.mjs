import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const p = await (await b.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
await p.goto("http://localhost:3000/en/zz-scenes"); await p.waitForTimeout(6000);
console.log(await p.evaluate(() => { const g = document.querySelector(".sc-turn .sc-spin"); const an = g.getAnimations().map((a) => [a.animationName, a.currentTime, JSON.stringify(a.effect.getKeyframes().map((k) => [k.offset, k.opacity, k.rotate]))]); console.log(an); const cs = getComputedStyle(g); const bb = g.getBBox(); return { an, rotate: cs.rotate, opacity: cs.opacity, tf: cs.transform, origin: cs.transformOrigin, box: cs.transformBox, bb: [bb.x, bb.y, bb.width, bb.height].map(Math.round), rect: JSON.stringify(g.getBoundingClientRect()), paths: g.querySelectorAll("path").length, d: g.querySelector(".sc-ink")?.getAttribute("d")?.slice(0, 60) }; }));
await b.close();
