import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await c.addInitScript(() => {
  localStorage.setItem("nopload:welcomed", "1");
  window.__lt = []; window.__cls = 0; window.__lcp = 0;
  new PerformanceObserver((l) => l.getEntries().forEach((e) => __lt.push(Math.round(e.duration)))).observe({ type: "longtask", buffered: true });
  new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) __cls += e.value; })).observe({ type: "layout-shift", buffered: true });
  new PerformanceObserver((l) => l.getEntries().forEach((e) => (__lcp = Math.round(e.startTime)))).observe({ type: "largest-contentful-paint", buffered: true });
});
for (const u of process.argv.slice(2)) {
  const p = await c.newPage();
  const cdp = await c.newCDPSession(p);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  let js = 0, css = 0, n = 0;
  p.on("response", async (r) => { const t = r.headers()["content-type"] || ""; const len = +(r.headers()["content-length"] || 0); n++; if (/javascript/.test(t)) js += len; if (/css/.test(t)) css += len; });
  const t0 = Date.now();
  await p.goto("http://localhost:3202" + u, { waitUntil: "load" });
  const load = Date.now() - t0;
  await p.waitForTimeout(3000);
  // scroll through the page, counting long tasks while scrolling
  const before = await p.evaluate(() => __lt.length);
  for (let i = 0; i < 12; i++) { await p.mouse.wheel(0, 700); await p.waitForTimeout(120); }
  const r = await p.evaluate((before) => ({ lt: __lt.slice(0, before), scrollLt: __lt.slice(before), cls: +__cls.toFixed(3), lcp: __lcp, dom: document.querySelectorAll("*").length, h: document.documentElement.scrollHeight }), before);
  console.log(u, JSON.stringify({ load, js: Math.round(js / 1024) + "KB", css: Math.round(css / 1024) + "KB", req: n, ...r, tbt: r.lt.reduce((a, d) => a + Math.max(0, d - 50), 0) }));
  await p.close();
}
await b.close();
