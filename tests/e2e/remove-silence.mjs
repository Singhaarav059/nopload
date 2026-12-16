// Compare the actual preview playback buffer with decoded WAV export.
import { open, suite } from "./kit.mjs";

const rate = 16000, seconds = 5;
function recording() {
  const wav = Buffer.alloc(44 + rate * seconds * 2);
  wav.write("RIFF"); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < rate * seconds; i++) {
    const t = i / rate;
    const amplitude = 0.05 * Math.sin(2 * Math.PI * 50 * t) + (t >= 1.5 && t < 3.5 ? 0.25 * Math.sin(2 * Math.PI * 400 * t) : 0);
    wav.writeInt16LE(Math.round(amplitude * 32767), 44 + i * 2);
  }
  return wav;
}
const close = (got, wanted, tolerance, label) => { if (!(Math.abs(got - wanted) < tolerance)) throw new Error(`${label}: ${got} != ${wanted}`); };

await suite(async ({ browser, test }) => {
  await test("Remove Silence preview matches the cleaned WAV", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    try {
      await page.addInitScript(() => {
        const original = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...args) {
          if (this.context instanceof AudioContext && this.buffer) {
            let peak = 0;
            for (const n of this.buffer.getChannelData(0)) peak = Math.max(peak, Math.abs(n));
            window.previewPCM = { duration: this.buffer.duration, peak };
          }
          return original.apply(this, args);
        };
      });
      await open(page, "/en/remove-silence");
      await page.locator("[data-tray] input[type=file]").first().setInputFiles({ name: "hum.wav", mimeType: "audio/wav", buffer: recording() });
      await page.waitForFunction(() => document.querySelector("[data-wave-pauses]")?.textContent?.includes("Nothing to cut"));
      const hum = page.locator("select#opt-hum");
      const group = page.locator("details.kw-acc").filter({ has: hum });
      if (await group.count() && (await group.getAttribute("open")) === null) await group.locator("summary").click();
      await hum.selectOption("50");
      await page.locator("select#opt-norm").selectOption("peak");
      await page.waitForFunction(() => /cut \(shaded\)/.test(document.querySelector("[data-wave-pauses]")?.textContent ?? ""));
      await page.locator("[data-wave-play]").click();
      const preview = await page.evaluate(() => window.previewPCM);
      if (!(preview?.duration > 2 && preview.duration < 4)) throw new Error(`hum still fills the pauses: ${JSON.stringify(preview)}`);
      close(preview.peak, 10 ** (-1 / 20), 0.001, "preview peak");
      await page.locator("[data-wave-stop]").click();
      await page.locator("[data-wave-play-all]").click();
      const original = await page.evaluate(() => window.previewPCM);
      close(original.duration, seconds, 0.002, "original length");
      if (original.peak > 0.31) throw new Error("the cleanup mutated the original");
      await page.locator("[data-wave-stop]").click();
      const player = page.locator(".kw-out audio");
      await page.waitForFunction(() => { const x = document.querySelector(".kw-out audio"); return x && x.duration > 2 && x.duration < 4; });
      const saved = await player.evaluate(async (el) => {
        const ctx = new AudioContext();
        try {
          const decoded = await ctx.decodeAudioData(await (await fetch(el.src)).arrayBuffer());
          let peak = 0;
          for (const n of decoded.getChannelData(0)) peak = Math.max(peak, Math.abs(n));
          return { duration: decoded.duration, peak };
        } finally { await ctx.close(); }
      });
      close(saved.duration, preview.duration, 0.002, "preview/export length");
      close(saved.peak, preview.peak, 0.002, "preview/export peak");
      return `${seconds}s source → ${saved.duration.toFixed(2)}s preview/WAV, same peak`;
    } finally { await page.close(); }
  });
});
