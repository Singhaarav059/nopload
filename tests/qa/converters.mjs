// The family converters (Convert Data, Text & Codes, Text Formats, Unit Converter): what QA
// found in them and fixed, kept fixed. The engines are checked directly in Node; Swap in a browser.
//
//   node tests/qa/converters.mjs [--browsers chromium,webkit]
import { engines, ensureServer, launch, base, recorder, must } from "./lib/common.mjs";
import { moduleForNode } from "./lib/bundle.mjs";
import { join } from "node:path";
import { FX, makeFixtures } from "./fixtures.mjs";

const R = recorder("converters");
await makeFixtures();
const server = await ensureServer();
const data = await moduleForNode("src/lib/kit/data.ts", "qa-data");
const dev = await moduleForNode("src/lib/kit/developer.ts", "qa-dev");
const text = await moduleForNode("src/lib/kit/text.ts", "qa-text");
const util = await moduleForNode("src/lib/kit/utilities.ts", "qa-util");
const tool = (list, slug) => list.find((t) => t.slug === slug);
const runWith = async (t, input, o) => t.run({ text: input, text2: "", files: [], progress: () => {}, o: { ...Object.fromEntries((t.opts ?? []).map((x) => [x.key, x.default])), ...o } });
const textOf = (r) => (typeof r === "string" ? r : r?.text ?? JSON.stringify(r));

await R.test("node", "Convert Data: Detect reads YAML with a comment, or a comma in a value, as YAML", async () => {
  const cases = [["# config\nname: x\nport: 80", "yaml"], ["title: Hello, world\nport: 80", "yaml"], ["- a\n- b", "yaml"], ["name,city\nAda,London", "csv"], ["time: start,end\n1,2", "csv"], ["name\tcity\nA\tB", "tsv"]];
  const bad = cases.filter(([t, want]) => data.sniff(t) !== want).map(([t, want]) => `${JSON.stringify(t)} → ${data.sniff(t)} (want ${want})`);
  must(!bad.length, bad.join("; "));
  const conv = tool(data.DATA_TOOLS, "data-converter");
  const out = textOf(await runWith(conv, "# config\nname: x\nport: 80", { from: "auto", to: "json" }));
  must(JSON.stringify(JSON.parse(out)) === '{"name":"x","port":80}', `YAML with a comment to JSON: ${out}`);
  return `${cases.length} inputs detected; ${out.replace(/\s+/g, "")}`;
});

await R.test("node", "Convert Text & Codes: every binary it writes reads back (0b, UTF-16, code points)", async () => {
  const conv = tool(dev.DEV_TOOLS, "text-code-converter");
  const bad = [];
  for (const s of ["Hi", "A", "éè", "Hi ✓ 😀", "日本"]) for (const unit of ["8", "16", "cp"]) for (const prefix of [false, true]) {
    const enc = textOf(await runWith(conv, s, { from: "text", to: "binary", unit, prefix, bsep: " " }));
    const back = textOf(await runWith(conv, enc, { from: "binary", to: "text" }));
    if (back !== s) bad.push(`${JSON.stringify(s)} as ${unit}${prefix ? " 0b" : ""}: ${JSON.stringify(back)}`);
  }
  must(!bad.length, bad.slice(0, 4).join("; "));
  return "5 texts × 3 groupings × with and without 0b";
});

await R.test("node", "Convert Text Formats: Markdown with a <br> is Markdown; plain text escapes once", async () => {
  const conv = tool(text.TEXT_TOOLS, "text-format-converter");
  const html = textOf(await runWith(conv, "# Title\n\nline<br>next", { from: "auto", to: "html" }));
  must(/<h1[^>]*>Title<\/h1>/.test(html), `Markdown with an inline tag wasn't converted: ${html.slice(0, 80)}`);
  const md = textOf(await runWith(conv, "* item\n1. one\n<b>x</b> & y", { from: "text", to: "md" }));
  must(md === "\\* item\n1\\. one\n\\<b\\>x\\</b\\> \\& y", `plain text as Markdown: ${JSON.stringify(md)}`);
  return JSON.stringify(md);
});

await R.test("node", "Unit Converter: kelvins are shown as K", async () => {
  const conv = tool(util.UTILITY_TOOLS, "unit-converter");
  const r = await runWith(conv, "", { kind: "temp", v: 37, f_temp: "c", t_temp: "k" });
  const shown = JSON.stringify(r);
  must(/310\.15 K/.test(shown) && !/310\.15°"/.test(shown), `37 °C in kelvins: ${shown.slice(0, 160)}`);
  return "37°C = 310.15 K";
});

for (const engine of engines()) {
  const browser = await launch(engine);
  await R.test(engine, "Swap: the result becomes the input, read the other way", async () => {
    const page = await browser.newPage();
    try {
      await page.goto(`${base}/en/json-to-csv`, { waitUntil: "networkidle" });
      const box = page.locator("main textarea").first();
      // The CSV result (a table and its text) is there.
      await page.waitForFunction(() => document.querySelectorAll("main textarea").length > 1 && /^id,name/.test(document.querySelectorAll("main textarea")[1].value), null, { timeout: 15000 });
      await page.locator(".kw-swap").click();
      await page.waitForTimeout(800);
      const input = await box.inputValue();
      must(/^id,name/.test(input), `after Swap the input isn't the CSV: ${input.slice(0, 60)}`);
      await page.waitForFunction(() => /^\s*\[\s*\{/.test(document.querySelectorAll("main textarea")[1]?.value ?? ""), null, { timeout: 15000 })
        .catch(async () => { throw new Error(`no JSON result after Swap: ${(await page.locator("main").innerText()).slice(0, 200)}`); });
      return `input now ${JSON.stringify(input.split("\n")[0])}`;
    } finally { await page.close(); }
  });
  await R.test(engine, "Pair page opens at its own pair after a Swap (remembered settings don't move it)", async () => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    try {
      await page.goto(`${base}/en/json-to-csv`, { waitUntil: "networkidle" });
      const sides = () => page.locator("[data-kit-convert] select").evaluateAll((s) => s.map((x) => x.value).join("→"));
      await page.waitForTimeout(500);
      await page.locator(".kw-swap").click();
      await page.waitForFunction(() => document.querySelector("[data-kit-convert] select")?.value === "csv");
      await page.waitForTimeout(500);
      await page.reload({ waitUntil: "networkidle" });
      await page.waitForTimeout(800);
      const now = await sides();
      must(now === "json→csv", `json-to-csv opened as ${now} after a Swap and a reload`);
      return `after Swap and reload: ${now}`;
    } finally { await ctx.close(); }
  });
  await R.test(engine, "Pair page: a file only \"Any\" takes switches From to Any, not left out", async () => {
    const page = await browser.newPage();
    try {
      await page.goto(`${base}/en/mov-to-mp4`, { waitUntil: "networkidle" });
      const from = page.locator("[data-kit-convert] select").first();
      must((await from.inputValue()) === "mov", `mov-to-mp4 From is ${await from.inputValue()}`);
      await page.waitForTimeout(500);
      await page.locator("[data-kit-tool] input[type=file]:not([webkitdirectory]):not([data-from-file])").first().setInputFiles(join(FX, "tone.wav"));
      await page.waitForFunction(() => document.querySelector("[data-kit-convert] select")?.value === "any", null, { timeout: 5000 })
        .catch(() => { throw new Error("From stayed MOV"); });
      const go = page.locator("button.kw-go").first();
      must(!(await go.isDisabled()), "the WAV wasn't added: Process stays disabled");
      const note = await page.locator("[data-kit-tool]").innerText();
      must(!/left out/.test(note) && /From set to/.test(note), `note: ${note.match(/.*(left out|From set).*/)?.[0]}`);
      return "tone.wav on mov-to-mp4: From → Any, file added";
    } finally { await page.close(); }
  });
  await browser.close();
}
server?.kill?.();
process.exit(R.finish() ? 1 : 0);
