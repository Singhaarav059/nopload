import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await c.addInitScript(() => localStorage.setItem("nopload:welcomed", "1"));
const p = await c.newPage();
const seen = [];
p.on("requestfinished", async (r) => { const s = await r.sizes().catch(() => ({ responseBodySize: 0 })); seen.push([r.url().replace("http://localhost:3202", ""), s.responseBodySize, r.resourceType()]); });
await p.goto("http://localhost:3202" + process.argv[2], { waitUntil: "load" }); await p.waitForTimeout(4000);
const kinds = {};
for (const [u, s, t] of seen) { const k = t + " " + (u.match(/\.(\w+)(\?|$)/)?.[1] ?? (u.includes("_rsc") ? "rsc" : "?")); kinds[k] = kinds[k] || [0, 0]; kinds[k][0]++; kinds[k][1] += s; }
console.log(Object.entries(kinds).map(([k, [n, s]]) => `${k}: ${n} (${Math.round(s / 1024)} KB)`).join("\n"));
console.log(seen.filter(([u]) => /\.txt|_rsc/.test(u)).slice(0, 6).map((x) => x[0]).join("\n"));
await b.close();
