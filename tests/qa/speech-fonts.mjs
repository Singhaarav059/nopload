import { base, launch, engines, recorder, must } from "./lib/common.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "kit-speech-"));
const audio = process.env.QA_SPEECH || join(dir, "voice.wav");
if (!process.env.QA_SPEECH)
  execFileSync("say", [
    "-o",
    audio,
    "--data-format=LEI16@16000",
    "Hello world. This is a test of local speech recognition.",
  ]);
const R = recorder(process.env.QA_VIDEO ? "video-fonts" : "speech-fonts");
for (const engine of engines()) {
  const browser = await launch(engine);
  for (const width of [1280, 390]) {
    const check = async (slug, fn) =>
      R.test(engine, slug + " " + width, async () => {
        const page = await browser.newPage({
          viewport: { width, height: 844 },
          isMobile: width === 390,
          hasTouch: width === 390,
        });
        page.setDefaultTimeout(15000);
        const errors = [],
          foreign = [];
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("request", (r) => {
          if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== new URL(base).origin)
            foreign.push(new URL(r.url()).hostname);
        });
        try {
          await page.goto(base + "/en/" + slug, { waitUntil: "networkidle" });
          const result = await fn(page, (name) => page.getByRole("button", { name, exact: true }).first());
          must(!foreign.length, "external requests " + foreign.join());
          must(!errors.length, errors.join());
          must(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "overflow");
          return result;
        } catch (e) {
          throw Error(
            e.message.replace(/\s+/g, " ").slice(0, 170) +
              " " +
              (
                await page
                  .locator("main")
                  .innerText()
                  .catch(() => "")
              )
                .slice(-150)
                .replace(/\s+/g, " "),
          );
        } finally {
          await page.close();
        }
      });
    const media = process.env.QA_VIDEO ? [["video-trimmer", process.env.QA_VIDEO]] : [["audio-trimmer", audio]];
    for (const [slug, path] of media)
      await check(slug, async (p, b) => {
        await p.locator("[data-tray] input[type=file]").first().setInputFiles(path);
        await p.getByText("Check input playback").click();
        await b("Transcribe audio").click();
        await b("Cancel transcription").click();
        await p.getByLabel("Speech language").selectOption("en");
        await b("Transcribe audio").click();
        await p
          .getByText(/speech recognition/i)
          .first()
          .waitFor({ timeout: 120000 });
        await p.getByText("Correct text", { exact: true }).first().click();
        await p.getByLabel("Line 1", { exact: true }).fill("Review complete.");
        await b("Set trim").click();
        const dl = p.waitForEvent("download");
        await b("Save transcript (.vtt)").click();
        const vtt = readFileSync(await (await dl).path(), "utf8");
        must(vtt.includes("Review complete.") && vtt.includes("-->"), "missing transcript");
        return "cancel, transcribe, correct, set trim, reopened VTT";
      });
    await check("document-editor", async (p, b) => {
      const input = p.getByRole("textbox", { name: "Document text" });
      await input.click();
      await p.keyboard.type("Testing the requested font");
      await p.keyboard.press("ControlOrMeta+a");
      const font = p.getByRole("combobox", { name: "Font", exact: true });
      if (await font.isVisible()) await font.selectOption({ label: "Arial" });
      await p.getByRole("combobox", { name: "Save as" }).selectOption("pdf");
      await b("Save").click();
      await p.getByText("Check page breaks and fonts").click({ timeout: 60000 });
      const report = await p.locator("[data-font-report]").innerText();
      must(report.includes("→"), report);
      return report.replace(/\s+/g, " ").slice(0, 110);
    });
  }
  await browser.close();
}
rmSync(dir, { recursive: true });
process.exitCode = R.finish() ? 1 : 0;
