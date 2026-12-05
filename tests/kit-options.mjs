// The options added in the "every option on every tool" pass, run in Node on
// the tools' own code: case rules, minifier licences and shortening, JSON
// sort/escape and repeated keys, statistics percentiles and outliers, line
// endings, hashes in Base64 and SRI, hashtag and emoji counts, and the EXIF
// carried from one picture into another.
//
//   node tests/kit-options.mjs
import { readFileSync } from "node:fs";
import { moduleForNode } from "./qa/lib/bundle.mjs";

const { KIT } = await moduleForNode("src/lib/kit/index.ts", "kit-index");
const exif = await moduleForNode("src/lib/kit/lib/exif.ts", "kit-exif");
const tool = (slug) => KIT.find((t) => t.slug === slug) ?? (() => { throw new Error(`no ${slug}`); })();
const run = async (slug, text, o = {}, extra = {}) => {
  const t = tool(slug), vals = Object.fromEntries((t.opts ?? []).map((x) => [x.key, x.default]));
  return t.run({ text, o: { ...vals, ...o }, progress() {}, ...extra });
};
const textOf = (r) => (typeof r === "string" ? r : r.text ?? r.parts?.map((p) => (typeof p === "string" ? p : p.text ?? "")).join("\n") ?? "");
let failed = 0;
const check = async (name, fn) => { try { const r = await fn(); console.log(`ok   ${name}${r ? ` — ${r}` : ""}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); } };
const eq = (a, b, what) => { if (a !== b) throw new Error(`${what}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`); };

await check("lowercase keeps acronyms, but not in a shouted line", async () => {
  eq(textOf(await run("lowercase", "Send the URL to NASA", { acronyms: true })), "send the URL to NASA", "kept");
  eq(textOf(await run("lowercase", "SEND THE URL NOW", { acronyms: true })), "send the url now", "shouted");
});
await check("uppercase and lowercase follow Turkish and Greek rules", async () => {
  eq(textOf(await run("uppercase", "istanbul", { loc: "tr" })), "İSTANBUL", "tr upper");
  eq(textOf(await run("lowercase", "ILIK", { loc: "tr" })), "ılık", "tr lower");
  eq(textOf(await run("uppercase", "άλφα", { loc: "el" })), "ΑΛΦΑ", "el upper");
  eq(textOf(await run("uppercase", "istanbul")), "ISTANBUL", "standard");
});
await check("sentence case keeps acronyms by default", async () => eq(textOf(await run("sentence-case", "the API is down. call IT now")), "The API is down. Call IT now", "sentence"));
await check("CSS minifier keeps licences, shortens colours and zeros, leaves url() and strings", async () => {
  const m = textOf(await run("css-minifier", "/*! MIT */ a { color: #ffffff; margin: 0px; background: url(x#ffffff.png); content: \"a  b\" } /* gone */"));
  for (const want of ["/*! MIT */", "color:#fff", "margin:0", "url(x#ffffff.png)", "\"a  b\""]) if (!m.includes(want)) throw new Error(`missing ${want} in ${m}`);
  if (m.includes("gone")) throw new Error("plain comment kept");
  return m;
});
await check("JS minifier keeps /*! */ only when asked", async () => {
  if (!textOf(await run("js-minifier", "/*! MIT */\nlet a = 1; // x")).includes("/*! MIT */")) throw new Error("licence dropped");
  if (textOf(await run("js-minifier", "/*! MIT */\nlet a = 1;", { keep: false })).includes("MIT")) throw new Error("licence kept");
});
await check("JSON formatter sorts keys and escapes non-ASCII", async () => eq(textOf(await run("json-formatter", '{"b":"é","a":1}', { ind: "0", sort: true, ascii: true })), '{"a":1,"b":"\\u00e9"}', "json"));
await check("JSON validator names repeated keys with their lines", async () => {
  const r = await run("json-validator", '{"a": 1,\n "b": {"x": 1, "x": 2},\n "a": 3}');
  const rows = r.parts?.find((p) => p.table)?.table.rows ?? [];
  eq(rows.map((x) => `${x[2]}@${x[1]}`).join(" "), "b.x@2 a@3", "rows");
});
await check("statistics: percentiles, decimals and outliers", async () => {
  const s = Object.fromEntries((await run("statistics-calculator", "1 2 3 4 5 6 7 8 9 100", { pct: "50, 90", dp: 1 })).parts[0].stats);
  eq(s["Percentile 50"], "5.5", "P50"); eq(s.Mean, "14.5", "mean"); if (!String(s.Outliers).startsWith("1: 100")) throw new Error(`outliers ${s.Outliers}`);
});
await check("line endings: trims, adds the last line break, writes CRLF", async () => eq(textOf(await run("line-ending-converter", "a  \nb", { to: "crlf", end: "add", trim: true })), "a\r\nb\r\n", "crlf"));
await check("file hash: SRI and Base64, and a Base64 expected hash matches", async () => {
  const f = new File([new TextEncoder().encode("hello")], "h.txt");
  const sri = await run("file-hash", "", { algo: "SHA-384", enc: "sri" }, { files: [f] });
  const h = sri.table.rows[0][2];
  eq(h, "sha384-WeF0h3dEjGnea4ANejO7+5/xtGPkQ1TDVTvNucZm+pASWjx5+QOXvfX2oT3oKGhP", "sri");
  const m = await run("file-hash", "", { algo: "SHA-384", enc: "hex", expect: h }, { files: [f] });
  eq(m.table.rows[0][3], "✓ match", "match");
});
await check("hashtags once each, case folded", async () => {
  const r = await run("hashtag-counter", "#PDF and #pdf and #Fast @a @a", { list: "top" });
  eq(r.parts[1].table.rows.map((x) => `${x[1]}×${x[2]}`).join(" "), "#PDF×2 #Fast×1 @a×2", "rows");
});
await check("emoji: counted, and removal tidies the spaces", async () => {
  eq((await run("emoji-remover", "hi 😀 there 😀 !", { mode: "count" })).table.rows[0].join(" "), "😀 2", "count");
  eq(textOf(await run("emoji-remover", "hi 😀 there 😀 !")), "hi there!", "tidy");
});
await check("reverse PDF: only pages 2–4 turned round", async () => {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  [100, 200, 300, 400, 500].forEach((w) => doc.addPage([w, 100]));
  const f = new File([await doc.save()], "five.pdf", { type: "application/pdf" });
  const r = await run("reverse-pdf", "", { pages: "2-4" }, { files: [f] });
  const blob = r.pdf ?? r.blob ?? r.files?.[0]?.blob;
  if (!blob) throw new Error(`no PDF: ${Object.keys(r).join(",")}`);
  const back = await PDFDocument.load(await blob.arrayBuffer());
  eq(back.getPages().map((p) => p.getWidth()).join(" "), "100 400 300 200 500", "widths");
  eq((await run("reverse-pdf", "", { pages: "4-2" }, { files: [f] })).error?.startsWith("Choose at least two pages"), true, "bad range");
});
await check("EXIF carried into a JPEG, PNG and WebP: upright, no pixel size", async () => {
  const src = new Uint8Array(readFileSync(new URL("./fixtures/images/orient-6.jpg", import.meta.url)));
  const out = [];
  for (const f of ["orient-1.jpg", "bengali-scan.png", "photo.webp"]) {
    const r = exif.carryExif(src, new Uint8Array(readFileSync(new URL(`./fixtures/images/${f}`, import.meta.url))));
    const e = exif.readExif(r.slice().buffer);
    if (e.Orientation !== 1 || e.XResolution !== 25.4 || "PixelXDimension" in e) throw new Error(`${f}: ${JSON.stringify(e)}`);
    out.push(f.split(".").pop());
  }
  return out.join(", ");
});

await check("markdown formatter: bullet, numbering, indents and heading gaps", async () => {
  const src = "#Title\ntext\n* one\n\t+ nested\n3. a\n7. b";
  eq(textOf(await run("markdown-formatter", src, { headingGap: false })), "# Title\ntext\n- one\n\t- nested\n3. a\n7. b\n", "defaults keep numbers and indents");
  eq(textOf(await run("markdown-formatter", src, { bullet: "*", numbers: "renumber", indent: "2" })), "# Title\n\ntext\n* one\n  * nested\n1. a\n2. b\n", "options");
  eq(textOf(await run("markdown-formatter", "1. a\n2. b", { numbers: "ones" })), "1. a\n1. b\n", "all ones");
});
await check("duplicate finder matches by content, by name, or by name and size", async () => {
  const f = (name, body) => new File([body], name);
  const files = [f("a.txt", "same"), f("b.txt", "same"), f("A.TXT", "other!"), f("empty1", ""), f("empty2", "")];
  const groups = async (o) => (await run("duplicate-file-finder", "", o, { files })).parts[0].stats.find((r) => r[0] === "Duplicate groups")[1];
  eq(await groups({}), 1, "content (empty files skipped)");
  eq(await groups({ empty: false }), 2, "content with empty files");
  eq(await groups({ by: "name" }), 1, "names, any case");
  eq(await groups({ by: "name", ci: false }), 0, "names, case matters");
  eq(await groups({ by: "namesize" }), 0, "name and size");
});

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
