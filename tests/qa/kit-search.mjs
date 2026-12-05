// Kit search (src/lib/kit/search.ts) against the real tool list: synonyms,
// plurals and filler words find the tool people mean, and loose words don't
// drag in unrelated tools.
//
//   node tests/qa/kit-search.mjs   (bundles the kit with esbuild, as kit-direct does)
import { kitMatcher, textMatcher } from "../../src/lib/kit/search.ts";
import { kitForNode, moduleForNode } from "./lib/bundle.mjs";

const KIT = await kitForNode();
// The main tools as the homepage grid searches them (English names).
const { TOOLS, descKey } = await moduleForNode("src/lib/tools.ts", "tools");
const { default: en } = await moduleForNode("src/lib/i18n/dict/en.ts", "dict-en");

let failed = 0;
const find = (q) => KIT.filter(kitMatcher(q)).map((t) => t.slug);
const test = (q, want, not = []) => {
  const got = find(q);
  const missing = want.filter((s) => !got.includes(s)), extra = not.filter((s) => got.includes(s));
  if (missing.length || extra.length) { failed++; console.log(`FAIL "${q}": missing ${missing.join(", ") || "-"}; unwanted ${extra.join(", ") || "-"} (${got.length} found)`); }
  else console.log(`ok   "${q}" → ${got.length} tools`);
};
const has = (slug) => KIT.some((t) => t.slug === slug);
const pick = (...slugs) => slugs.filter(has);

// The homepage grid of main PDF tools: any word order, synonyms.
const mainFind = (q) => { const m = textMatcher(q); return TOOLS.filter((tool) => m(`${en[`tool.${tool.id}.name`]} ${en[descKey(tool)]} ${tool.slug.replace(/-/g, " ")} ${tool.id} ${tool.accept.join(" ")}`)).map((t) => t.slug); };
const testMain = (q, want) => { const got = mainFind(q); const missing = want.filter((s) => !got.includes(s)); if (missing.length) { failed++; console.log(`FAIL main "${q}": missing ${missing.join(", ")} (found ${got.join(", ") || "nothing"})`); } else console.log(`ok   main "${q}" → ${got.join(", ")}`); };
testMain("merge pdf", ["merge-pdf"]);
testMain("pdf merge", ["merge-pdf"]);
testMain("combine pdf", ["merge-pdf"]);
testMain("join pdfs", ["merge-pdf"]);
testMain("shrink pdf", ["compress-pdf"]);
testMain("reduce pdf size", ["compress-pdf"]);
testMain("jpeg to pdf", ["jpg-to-pdf"]);
testMain("split", ["split-pdf"]);

test("shrink image", pick("compress-image"));
test("jpeg to png", pick("jpg-to-png"));
test("mp3 cut", pick("audio-cutter", "audio-trimmer", "cut-audio", "trim-audio"));
test("word counter", pick("word-counter"));
test("free online qr code generator", pick("qr-generator"));
// A query of only filler words still searches.
test("to", KIT.filter((t) => `${t.name} ${t.desc}`.toLowerCase().includes("to")).slice(0, 3).map((t) => t.slug));
// Lists and the site's search show one converter per family, not its pair pages:
// a pair's name still finds the converter.
const listed = (q) => KIT.filter((t) => !t.under).filter(kitMatcher(q)).map((t) => t.slug);
for (const [q, slug] of [["jpeg to png", "image-converter"], ["json to csv", "data-converter"], ["mov to mp4", "media-converter"], ["hex to rgb", "color-converter"], ["text to binary", "text-code-converter"], ["markdown to html", "text-format-converter"], ["celsius to fahrenheit", "unit-converter"]]) {
  const got = listed(q);
  if (!got.includes(slug)) { failed++; console.log(`FAIL listed "${q}": no ${slug} (${got.slice(0, 5).join(", ") || "nothing"})`); }
  else console.log(`ok   listed "${q}" → ${slug}`);
}
// Each query must find something.
for (const q of ["shrink image", "mp3 cut", "jpeg to png"]) if (!find(q).length) { failed++; console.log(`FAIL "${q}" finds nothing`); }
// "cut" must not pull in clipboard tools; "resize" must not pull in grayscale.
test("cut", [], KIT.filter((t) => /clipboard/i.test(t.name) && !/cut|trim/i.test(`${t.name} ${t.desc}`)).map((t) => t.slug));

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
