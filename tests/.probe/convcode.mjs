import { moduleForNode } from "../qa/lib/bundle.mjs";
const { KIT } = await moduleForNode("src/lib/kit/index.ts", "kit-index-probe");
const t = KIT.find((x) => x.slug === "text-code-converter");
const dflt = Object.fromEntries(t.opts.map((x) => [x.key, x.default]));
const run = (text, o) => t.run({ text, text2: "", files: [], o: { ...dflt, ...o }, progress() {} });
for (const [txt, o] of [["Hi ✓", { to: "binary" }], ["Hi ✓", { to: "hex" }], ["48 69", { from: "hex", to: "text" }], ["48 69", { from: "hex", to: "binary" }], ["01001000 01101001", { from: "binary", to: "dec" }], ["Hi", { to: "cp" }], ["Café", { to: "esc", efmt: "html" }], ["U+0041", { from: "cp", to: "octal" }], ["zz", { from: "binary", to: "text" }]])
  console.log(JSON.stringify(o), "→", JSON.stringify(await run(txt, o)));
console.log(KIT.filter((k) => k.under === "text-code-converter").map((k) => k.slug + ":" + k.sample).join(" | "));
