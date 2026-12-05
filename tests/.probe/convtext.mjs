import { moduleForNode } from "../qa/lib/bundle.mjs";
const { KIT } = await moduleForNode("src/lib/kit/index.ts", "kit-index-probe");
const t = KIT.find((x) => x.slug === "text-format-converter");
const dflt = Object.fromEntries(t.opts.map((x) => [x.key, x.default]));
const run = (text, o) => t.run({ text, text2: "", files: [], o: { ...dflt, ...o }, progress() {} });
for (const [txt, o] of [["# Hi\n\nSome **bold** [x](https://e.com)", { to: "html" }], ["# Hi\n\nSome **bold**", { to: "text" }], ["<h1>Hi</h1><p>a <b>b</b></p>", { to: "text" }], ["Line one\nline two <x>\n\nPara 2", { to: "html" }], ["# not heading * star", { from: "text", to: "md" }], ["# Hi", { to: "md" }]])
  console.log(JSON.stringify(o), "→", JSON.stringify(await run(txt, o)).slice(0, 200));
