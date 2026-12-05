// Text to Speech's voices: the device's voices narrowed to female or male
// (read from their names), and the named studio voices (Aura-2 on the
// server: English and Spanish, female and male, by accent) picked, previewed,
// spoken and saved with the chosen voice; their own daily limit said plainly.
// The server is the stand-in (./ai-standin.mjs); speech synthesis is faked.
//
//   node tests/e2e/tts-voices.mjs [chromium] [webkit]
import { readFileSync } from "node:fs";
import { open, suite } from "./kit.mjs";
import { aiStandIn } from "./ai-standin.mjs";

const fakeSpeech = () => {
  const said = [];
  window.__said = said;
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  const synth = {
    getVoices: () => [
      { name: "Microsoft Aria Online (Natural) - English (United States)", lang: "en-US", voiceURI: "aria", localService: false },
      { name: "Microsoft Guy Online (Natural) - English (United States)", lang: "en-US", voiceURI: "guy", localService: false },
      { name: "Google UK English Female", lang: "en-GB", voiceURI: "gb-f", localService: false },
      { name: "Google UK English Male", lang: "en-GB", voiceURI: "gb-m", localService: false },
      { name: "Eddy (English (United States))", lang: "en-US", voiceURI: "eddy", localService: true },
      { name: "English Robot", lang: "en-US", voiceURI: "robot", localService: true },
    ],
    addEventListener() {}, removeEventListener() {},
    speak(u) { said.push({ text: u.text, voice: u.voice?.voiceURI }); setTimeout(() => u.onend?.(), 30); },
    pause() {}, resume() {}, cancel() {},
  };
  Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
};
const tone = readFileSync(new URL("../fixtures/tone.mp3", import.meta.url));
const options = (page, sel) => page.locator(`${sel} option`).evaluateAll((os) => os.map((o) => o.textContent));

await suite(async ({ browser, test }) => {
  const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 1000 }, acceptDownloads: true });
  await ctx.addInitScript(fakeSpeech);
  const ai = await aiStandIn(ctx);
  ai.speak = () => ({ status: 200, contentType: "audio/mpeg", body: tone });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);

  await test("device voices: Female and Male narrow the list by name", async () => {
    await open(page, "/en/text-to-speech");
    await page.locator("#tts-voice option").nth(3).waitFor({ state: "attached" });
    const filter = page.locator("[data-tts-gender]");
    await filter.getByText("Female", { exact: true }).click();
    const f = await options(page, "#tts-voice");
    if (f.length !== 2 || !f.every((x) => /female/.test(x))) throw new Error(`female: ${f.join(" | ")}`);
    await filter.getByText("Male", { exact: true }).click();
    const m = await options(page, "#tts-voice");
    if (m.length !== 3 || !m.every((x) => / male/.test(x))) throw new Error(`male: ${m.join(" | ")}`);
    await filter.getByText("Any", { exact: true }).click();
    const any = await options(page, "#tts-voice");
    if (any.length !== 6) throw new Error(`any: ${any.length}`);
    return `female ${f.length}, male ${m.length}, any ${any.length} (the robot only under Any)`;
  });

  await test("studio voices: 40 English, filtered, previewed, spoken and saved in the chosen voice", async () => {
    await page.locator("[data-tts-gender]").getByText("Any", { exact: true }).click();
    await page.getByText("Studio voice", { exact: true }).click();
    const sel = page.locator("#tts-studio-voice");
    await sel.waitFor();
    const all = (await options(page, "#tts-studio-voice")).filter((x) => x !== "Standard");
    if (all.length !== 40) throw new Error(`${all.length} English studio voices`);
    const groups = await page.locator("#tts-studio-voice optgroup").evaluateAll((g) => g.map((x) => x.label));
    if (groups.length !== 4) throw new Error(`accents ${groups.join(", ")}`);
    await page.locator("[data-tts-gender]").getByText("Male", { exact: true }).click();
    const male = await options(page, "#tts-studio-voice");
    if (male.length !== 16 || !male.every((x) => / · male · /.test(x))) throw new Error(`male ${male.length}: ${male.slice(0, 3).join(" | ")}`);
    await sel.selectOption("draco");
    ai.posts.length = 0;
    await page.getByRole("button", { name: "Hear this voice" }).click();
    for (let i = 0; i < 50 && !ai.posts.length; i++) await page.waitForTimeout(100);
    const hello = ai.posts.at(-1)?.body;
    if (hello?.voice !== "draco" || !/Draco/.test(hello.text)) throw new Error(`preview sent ${JSON.stringify(hello)}`);
    ai.posts.length = 0;
    await page.getByRole("button", { name: "Play", exact: true }).click();
    for (let i = 0; i < 50 && !ai.posts.length; i++) await page.waitForTimeout(100);
    if (!ai.posts.every((p) => p.body.voice === "draco" && p.body.language === "en")) throw new Error(`play sent ${JSON.stringify(ai.posts[0]?.body)}`);
    await page.getByRole("button", { name: /^Stop$/ }).click();
    ai.posts.length = 0;
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("button", { name: /Download WAV/ }).click()]);
    if (!ai.posts.length || !ai.posts.every((p) => p.body.voice === "draco")) throw new Error("download not in Draco's voice");
    return `40 voices in ${groups.length} accents; 16 male; preview, play and ${dl.suggestedFilename()} as Draco`;
  });

  await test("studio voices: Spanish has its own, and the daily limit is said plainly", async () => {
    await page.locator("[data-tts-gender]").getByText("Any", { exact: true }).click();
    // The English sample read as written, so no translation stands in the way.
    await page.getByLabel("Translate the text into the voice's language").uncheck();
    await page.getByLabel("Voice language").selectOption("es");
    const es = (await options(page, "#tts-studio-voice")).filter((x) => x !== "Standard");
    if (es.length !== 10) throw new Error(`${es.length} Spanish voices`);
    await page.locator("#tts-studio-voice").selectOption("javier");
    ai.speak = () => ({ status: 429, json: { error: "today's named voices are used up", limit: "voices" } });
    await page.getByRole("button", { name: "Play", exact: true }).click();
    const alert = page.getByRole("alert").filter({ hasText: /\S/ }).first();
    await alert.waitFor();
    const said = await alert.innerText();
    if (!/named studio voices is used up/.test(said)) throw new Error(`said: ${said}`);
    ai.speak = () => ({ status: 200, contentType: "audio/mpeg", body: tone });
    return `10 Spanish voices; limit: "${said.slice(0, 60)}…"`;
  });
  await ctx.close();
});
