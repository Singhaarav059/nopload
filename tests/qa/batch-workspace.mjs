import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { unzipSync, zipSync } from "fflate";
import sharp from "sharp";
import { dict, open, suite } from "../e2e/kit.mjs";
const t = dict("en"), dir = mkdtempSync(join(tmpdir(), "batch-workspace-"));
const png = await sharp({ create: { width: 32, height: 24, channels: 3, background: "#4080b0" } }).png().toBuffer();
const media = join(dir, "short.mp4");
execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=blue:s=160x96:r=15:d=0.6", "-c:v", "libx264", "-pix_fmt", "yuv420p", media]);

const must = (ok, msg) => { if (!ok) throw new Error(msg); };
try {
  await suite(async ({ browser, test }) => {
    await test("image batches keep source folders in ZIPs, with a flat option", async () => {
      const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1140, height: 850 } });
      try {
        const page = await context.newPage();
        await open(page, "/en/image-compressor");
        const files = { "project/front/cover.png": png, "project/back/cover.png": png };
        await page.locator("[data-tray] input[type=file]:not([webkitdirectory])").first().setInputFiles({ name: "batch.zip", mimeType: "application/zip", buffer: Buffer.from(zipSync(files)) });
        await page.locator("[data-tray-folder]").nth(1).waitFor();
        must((await page.locator("[data-tray-folder]").allTextContents()).sort().join("|") === "project/back|project/front", "source folders missing from input rows");
        const run = page.locator("[data-kit-run]");
        if (await run.count() && await run.isEnabled()) await run.click();
        const gallery = page.locator("[data-result-gallery]");
        await gallery.locator("[data-result-folder]").nth(1).waitFor({ timeout: 30000 });
        const zip = async () => {
          const [dl] = await Promise.all([page.waitForEvent("download"), gallery.locator("[data-gallery-zip]").click()]);
          return Object.keys(unzipSync(readFileSync(await dl.path()))).sort();
        };
        const nested = await zip();
        must(nested.length === 2 && nested[0].startsWith("project/back/") && nested[1].startsWith("project/front/"), JSON.stringify(nested));
        await gallery.locator("details summary").click();
        await gallery.getByRole("checkbox", { name: t["gal.folders"], exact: true }).uncheck();
        const flat = await zip();
        must(flat.length === 2 && flat.every((name) => !name.includes("/")) && new Set(flat).size === 2, JSON.stringify(flat));
        return "both same-named inputs kept, with or without folders";
      } finally { await context.close(); }
    });

    await test("Retry unfinished preserves the completed image and retries only selected failures", async () => {
      const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1140, height: 850 } });
      try {
        const page = await context.newPage();
        await open(page, "/en/image-compressor");
        await page.locator("[data-tray] input[type=file]:not([webkitdirectory])").first().setInputFiles([
          { name: "good.png", mimeType: "image/png", buffer: png },
          { name: "bad-one.png", mimeType: "image/png", buffer: Buffer.from("Unreadable photo") },
          { name: "bad-two.png", mimeType: "image/png", buffer: Buffer.from("Unreadable photo") },
        ]);
        const run = page.locator("[data-kit-run]");
        if (await run.count() && await run.isEnabled()) await run.click();
        const retry = page.locator("[data-kit-batch-retry]");
        await retry.waitFor({ timeout: 30000 });
        must((await retry.innerText()).includes("2 unfinished files"), `wrong proposed batch: ${await retry.innerText()}`);
        await page.locator("[data-gallery-item]").first().waitFor();
        await retry.click();
        await retry.waitFor({ timeout: 30000 });
        must(await page.locator("[data-gallery-item]").count() === 1, "completed image was lost or duplicated");
        const states = await page.locator("[data-tray-status]").evaluateAll((els) => els.map((el) => el.getAttribute("data-tray-status")));
        must(states.join(",") === "done,failed,failed", JSON.stringify(states));
        const [download] = await Promise.all([page.waitForEvent("download"), page.locator("[data-kit-batch-report]").click()]);
        const report = JSON.parse(readFileSync(await download.path(), "utf8"));
        must(report.files.map((f) => f.status).join(",") === "completed,failed,failed", JSON.stringify(report));
        must(report.files[0].outputs.length === 1 && !("settings" in report) && report.files.every((f) => !("error" in f)), "report contains error details or loses output mappings");

        return "one completed image retained, only the two unfinished files can be retried";
      } finally { await context.close(); }
    });

    await test("phone Settings and Run stay put while only long options scroll", async () => {
      const context = await browser.newContext({ viewport: { width: 360, height: 550 } });
      try {
        const page = await context.newPage();
        await open(page, "/en/video-compressor");
        await page.locator("[data-tray] input[type=file]").first().setInputFiles(media);
        const panel = page.locator(".kw-panel"), grab = panel.locator(".tk-grab"), run = panel.locator("[data-kit-run]");
        await grab.click();
        const body = panel.locator(".kw-panel-body");
        await body.waitFor();
        must((await grab.getAttribute("aria-controls")) === (await body.getAttribute("id")), "Settings button does not identify its controls");
        await panel.scrollIntoViewIfNeeded();
        const before = [await grab.boundingBox(), await run.boundingBox()];
        const position = await body.evaluate((el) => { el.scrollTop = el.scrollHeight; return el.scrollTop; });
        const after = [await grab.boundingBox(), await run.boundingBox()];
        must(position > 0, "the options did not have their own scroll area");
        must(before.every((b, i) => b && after[i] && b.y === after[i].y && b.y >= 0 && b.y + b.height <= 550), "the header or action moved out of reach");
        await grab.click();
        await body.waitFor({ state: "hidden" });
        must(await run.isVisible() && await run.isEnabled(), "collapsed sheet lost the Run action");
        await page.setViewportSize({ width: 1280, height: 800 });
        await body.waitFor({ state: "visible" });
        must(!(await grab.isVisible()), "mobile-only toggle shown on desktop");
        return "360px phone and 1280px desktop";
      } finally { await context.close(); }
    });
  });
} finally { rmSync(dir, { recursive: true, force: true }); }
