// Text to Speech, end to end in real Chrome (its built-in on-device Translator):
//   node tests/qa/tts-translate.mjs <profile dir> [base URL]
// The profile keeps the language packs between runs. Text in one language + a voice in another = the translation, spoken in the voice's language.
import pw from "playwright-core";
const [prof, base = "http://localhost:3000"] = process.argv.slice(2);
const ctx = await pw.chromium.launchPersistentContext(prof, { executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: false, ignoreDefaultArgs: ["--disable-component-update", "--disable-background-networking"] });
await ctx.addInitScript(() => {
  window.__said = [];
  const ss = window.speechSynthesis;
  ss.speak = (u) => {
    window.__said.push({ text: u.text, lang: u.lang, voice: u.voice?.lang ?? null });
    setTimeout(() => { u.dispatchEvent(new SpeechSynthesisEvent("start", { utterance: u })); setTimeout(() => u.dispatchEvent(new SpeechSynthesisEvent("end", { utterance: u })), 30); }, 10);
  };
  ss.cancel = () => {};
});
const page = ctx.pages()[0] ?? await ctx.newPage();
const cases = [
  { name: "English text → Dutch voice", text: "Good morning. The weather is beautiful today, and we are going to the park with the children.", voice: "nl" },
  { name: "English text → French voice", text: "Good morning. The weather is beautiful today, and we are going to the park with the children.", voice: "fr" },
  { name: "English text → Hindi voice", text: "Good morning. The weather is beautiful today, and we are going to the park with the children.", voice: "hi" },
  { name: "Dutch text → English voice", text: "Goedemorgen. Het weer is vandaag erg mooi en we gaan met de kinderen naar het park.", voice: "en" },
  { name: "German text → Spanish voice", text: "Guten Morgen. Das Wetter ist heute sehr schön und wir gehen mit den Kindern in den Park.", voice: "es" },
  { name: "Translation off: English text, Dutch voice", text: "Good morning. The weather is beautiful today.", voice: "nl", off: true },
];
let fail = 0;
for (const c of cases.filter((c) => !process.env.ONLY || c.name.includes(process.env.ONLY))) {
  await page.goto(`${base}/en/text-to-speech`);
  await page.evaluate(() => localStorage.removeItem("nopload:tts"));
  await page.reload();
  await page.waitForFunction(() => speechSynthesis.getVoices().length > 0, null, { timeout: 15000 }).catch(() => {});
  await page.fill("#tts-text", c.text);
  const voiceLang = page.locator("aside select").first();
  await voiceLang.selectOption(c.voice);
  if (c.off) await page.getByLabel("Translate the text into the voice's language").uncheck();
  await page.waitForTimeout(900);
  await page.evaluate(() => (window.__said = []));
  const t0 = Date.now();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  console.log(`      clicked after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await page.waitForFunction(() => window.__said.length > 0, null, { timeout: 180000 }).catch(() => {});
  const t1 = Date.now();
  // Played to the end: the Play button is back.
  await page.getByRole("button", { name: "Play", exact: true }).waitFor({ timeout: 60000 }).catch(() => {});
  console.log(`      first sentence after ${((t1 - t0) / 1000).toFixed(1)} s, done after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const said = await page.evaluate(() => window.__said);
  const shown = await page.locator("#tts-spoken").inputValue().catch(() => null);
  const status = await page.locator("[data-tts-translation] .kw-count").textContent().catch(() => null);
  const err = await page.locator("[role=alert]").textContent().catch(() => null);
  const spokenText = said.map((s) => s.text).join("");
  const langOk = said.length > 0 && said.every((s) => (s.voice ?? s.lang).toLowerCase().startsWith(c.voice));
  const translated = c.off ? spokenText.trim() === c.text.trim() : !!spokenText && spokenText.replace(/\s/g, "") !== c.text.replace(/\s/g, "") && (!shown || shown.replace(/\s/g, "") === spokenText.replace(/\s/g, ""));
  const ok = langOk && translated;
  if (!ok) fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${c.name}  (${((Date.now() - t0) / 1000).toFixed(1)} s)\n      voice: ${[...new Set(said.map((s) => s.voice ?? s.lang))].join(", ") || "-"}\n      said:  ${spokenText.slice(0, 140) || "-"}\n      status: ${status ?? "-"}${err ? `\n      error: ${err}` : ""}`);
}
console.log(fail ? `${fail} failed` : "all passed");
await ctx.close();
process.exit(fail ? 1 : 0);
