import assert from "node:assert/strict";
import { chromium, webkit } from "playwright-core";
const engine = process.argv[2] ?? "chromium";
const browser = await { chromium, webkit }[engine].launch({ ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } } : {}), executablePath: process.env[engine === "chromium" ? "CHROME_PATH" : "WEBKIT_PATH"] });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 850 }, ignoreHTTPSErrors: true });
  await page.addInitScript(() => {
    const out = window.metro = { events: [], cut: 0, stopped: null };
    const { connect, disconnect } = AudioNode.prototype;
    AudioNode.prototype.connect = function (to, ...rest) {
      if (to === this.context.destination) this.metroDestination = true;
      return connect.call(this, to, ...rest);
    };
    AudioNode.prototype.disconnect = function (...args) {
      if (this.metroDestination) out.cut++;
      return disconnect.apply(this, args);
    };
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when) {
      out.context = this.context;
      out.events.push({when, now:this.context.currentTime, hz:this.frequency.value});
      return start.call(this, when);
    };
    document.addEventListener("click", (e) => {
      if (e.target.closest("button")?.textContent.trim() === "Stop") out.stopped = out.context?.currentTime;
    }, true);
  });
  await page.goto(`${process.env.BASE_URL ?? "http://localhost:3202"}/en/metronome`);
  const meter = page.getByRole("spinbutton", { name: "Beats per bar" });
  const tempo = page.getByRole("spinbutton", { name: "Tempo (BPM)" });
  const sub = page.getByRole("combobox", { name: "Subdivision" });
  const accent = page.getByRole("checkbox", { name: "Accent the first beat" });
  const start = page.getByRole("button", { name: "Start", exact: true });
  const stop = page.getByRole("button", { name: "Stop", exact: true });
  await meter.fill("32");
  await tempo.fill("300");
  const bounds = await page.evaluate(() => {
    const group = document.querySelector("main .card [aria-hidden]:has(>span.rounded-full)");
    return [...group.children].map(e => e.getBoundingClientRect().right);
  });
  console.log("Meter indicator right edge:", Math.max(...bounds));
  const overflow = bounds.some(right => right > 390);
  await meter.fill("2");
  for (const subdivisions of [1, 2, 3, 4]) {
    await sub.selectOption(String(subdivisions));
    await accent.setChecked(subdivisions !== 2);
    const offset = await page.evaluate(() => window.metro.events.length);
    await start.click();
    await page.waitForFunction(n => window.metro.events.length >= n, offset + subdivisions * 2 + 1);
    const events = await page.evaluate(([i,n]) => window.metro.events.slice(i,i+n), [offset, subdivisions * 2 + 1]);
    const expected = Array.from({length:subdivisions * 2 + 1}, (_,i) => i % subdivisions ? 700 : i === subdivisions || subdivisions === 2 ? 1000 : 1600);
    assert.deepEqual(events.map(x => x.hz), expected);
    for (let i = 1; i < events.length; i++) assert.ok(Math.abs(events[i].when - events[i-1].when - 0.2/subdivisions) < 0.00001);
    await stop.click();
  }
  const cuts = await page.evaluate(() => window.metro.cut);
  console.log(`${engine}: 4 subdivision schedules, accent on/off, stop disconnects=${cuts}, indicator overflow=${overflow}`);
  assert.equal(overflow, false, "32 beats must fit on a 390px screen");
  assert.equal(cuts, 4, "each Stop must disconnect its run's queued audio from the device graph");
} finally {
  await browser.close();
}
