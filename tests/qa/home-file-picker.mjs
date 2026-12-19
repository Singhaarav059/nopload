// A single local picker must work from both homepage entry points, even after
// replacing a file. Exercise native keyboard activation and the actual dialog.
import { base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";

const server = process.env.BASE_URL ? null : await ensureServer();
const results = recorder("home-file-picker");
const file = (name, text) => ({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
try {
  for (const browser of engines()) {
    const instance = await launch(browser);
    try {
      for (const width of [320, 1280]) {
        await results.test(browser, `homepage file selection and replacement at ${width}px`, async () => {
          const page = await instance.newPage({ viewport: { width, height: 850 }, hasTouch: width === 320 });
          try {
            const response = await page.goto(`${base}/en`, { waitUntil: "networkidle", timeout: 120_000 });
            must(response?.ok(), `HTTP ${response?.status()}`);
            const hero = page.locator(".hs").getByRole("button");
            const desk = page.locator(".desk-file");
            const input = page.locator("#desk-file");
            must(await input.count() === 1, "one shared file input");
            await hero.focus();
            must(await hero.evaluate((button) => button === document.activeElement), "hero picker takes keyboard focus");
            const first = page.waitForEvent("filechooser");
            await hero.press("Enter");
            await (await first).setFiles(file("first.txt", "first text"));
            await desk.getByText("first.txt", { exact: true }).waitFor();
            must(await input.count() === 1, "picker stays mounted after a selection");
            const second = page.waitForEvent("filechooser");
            if (width === 320) await hero.tap();
            else await hero.press("Space");
            await (await second).setFiles(file("second.txt", "replacement text"));
            await desk.getByText("second.txt", { exact: true }).waitFor();
            must(!await desk.getByText("first.txt", { exact: true }).count(), "old selection replaced");
            await desk.getByRole("button").click();
            const deskPick = page.waitForEvent("filechooser");
            await desk.getByRole("button").press("Enter");
            await (await deskPick).setFiles(file("second.txt", "same file can be chosen again"));
            await desk.getByText("second.txt", { exact: true }).waitFor();
            must(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "page has no horizontal overflow");
            return "keyboard and touch, replacement, reset, repeated file, no page overflow";
          } finally { await page.close(); }
        });
      }
    } finally { await instance.close(); }
  }
} finally { server?.kill(); }
process.exitCode = results.finish() ? 1 : 0;
