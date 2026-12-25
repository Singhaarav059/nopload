import assert from "node:assert/strict";
import { chromium, webkit } from "playwright-core";

const engine = process.argv[2];
const browser = await { chromium, webkit }[engine].launch({
  executablePath: process.env[engine === "chromium" ? "CHROME_PATH" : "WEBKIT_PATH"],
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.clock.install({ time: new Date("2031-01-01T12:00:00Z") });
  await page.goto((process.env.BASE_URL ?? "http://localhost:3202") + "/en/pomodoro-timer");
  const r = (role, name) => page.getByRole(role, { name, exact: true });
  const b = name => r("button", name);
  await r("spinbutton", "Focus (min)").fill("1");
  await r("spinbutton", "Short break").fill("1");
  await r("spinbutton", "Long break every").fill("2");
  await r("checkbox", "Chime").uncheck();
  await b("Start").tap();
  await b("Pause").waitFor();
  await page.clock.runFor(250);
  const face = page.locator("[aria-live=off]").filter({ hasText: /^\d\d:\d\d$/ });
  assert.equal(await face.textContent(), "01:00", "the first fractional second must still show a full minute");
  assert.equal(await page.title(), "01:00 · Focus");
  await page.clock.fastForward(61_000);
  await r("tab", "Short break").and(page.locator('[aria-selected="true"]')).waitFor();
  await page.getByText("Short break · 1 focus session done today", { exact: true }).waitFor();
  await b("Pause").waitFor();
  await b("Pause").tap();
  await b("Resume").waitFor();
  await b("Reset").tap();
  assert.equal(await face.textContent(), "01:00");
  await b("Skip").tap();
  await r("tab", "Focus").and(page.locator('[aria-selected="true"]')).waitFor();
  await b("Skip").tap();
  await r("tab", "Long break").and(page.locator('[aria-selected="true"]')).waitFor();
  assert.equal(await face.textContent(), "15:00");
  console.log("PASS", engine, "Pomodoro rounding, focus expiry, active short break, reset, and long break selection");
} finally {
  await browser.close();
}
