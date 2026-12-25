import { base, launch, recorder, must, engines } from "./lib/common.mjs";
import { FX, makeFixtures } from "./fixtures.mjs";
import { join } from "node:path";
await makeFixtures();
const R = recorder("preflight");
for (const engine of engines()) {
  const browser = await launch(engine);
  for (const width of [1280, 390]) {
    for (const [slug, file, expect] of [
      ["image-converter", "alpha.png", /transparen/i],
      ["image-converter", "anim.gif", /Animation detected/],
      ["audio-converter", "tone.wav", /1 audio tracks/],
      ["video-converter", "clip.mp4", /1 video tracks/],
      ["percentage-calculator", null, /Percentage of value = 20 ÷ 100 × 150/],
    ]) {
      await R.test(engine, slug + " " + (file || "formula") + " " + width, async () => {
        const page = await browser.newPage({
          viewport: { width, height: 844 },
          hasTouch: width === 390,
          isMobile: width === 390,
        });
        page.setDefaultTimeout(15000);
        try {
          await page.goto(base + "/en/" + slug, { waitUntil: "networkidle" });
          if (file) await page.locator("[data-tray] input[type=file]").first().setInputFiles(join(FX, file));
          const group = page
            .locator("details")
            .filter({
              has: page.locator("summary", {
                hasText: file ? "Check source files before converting" : "Inputs and result",
              }),
            })
            .first();
          await group.locator("summary").click();
          if (file) await group.getByRole("button", { name: "Inspect " + file }).click();
          await group
            .getByText(expect)
            .first()
            .waitFor({ timeout: 8000 })
            .catch(() => {});
          const result = await group.innerText();
          must(expect.test(result), result.slice(-175));
          return result.replace(/\s+/g, " ").slice(-115);
        } finally {
          await page.close();
        }
      });
    }
  }
  await browser.close();
}
process.exitCode = R.finish() ? 1 : 0;
