import { moduleForNode } from "../qa/lib/bundle.mjs";
const { KIT, KIT_LISTED } = await moduleForNode("src/lib/kit/index.ts", "kit-index-probe");
const t = KIT.find((x) => x.slug === "media-converter");
console.log(t.opts.map((x) => `${x.key}${x.when ? `[${x.when.key}=${x.when.is.slice(0, 3)}]` : ""}`).join(" "));
console.log("to:", t.opts[1].choices.map((c) => c[0]).join(","));
console.log("pairs:", KIT.filter((k) => k.under).length, "listed:", KIT_LISTED.length, "all:", KIT.length);
for (const f of ["images", "media", "data", "developer", "text", "design", "utilities"]) console.log(f, KIT.filter((k) => k.family === f && k.convert && !k.under).map((k) => k.slug));
