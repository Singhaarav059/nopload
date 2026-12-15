// Batch 11 "Data and dev", in Node on the engines' own code: join and lookup on a key
// (fuzzy company names, unmatched report), the pivot table, and the regex explainer + diagram.
//
//   node tests/data-dev.mjs
import assert from "node:assert/strict";
import { moduleForNode } from "./qa/lib/bundle.mjs";

const csv = await moduleForNode("src/lib/kit/lib/csv.ts", "dd-csv");
const rx = await moduleForNode("src/lib/kit/lib/regexplain.ts", "dd-rx");
const { KIT } = await moduleForNode("src/lib/kit/index.ts", "dd-kit");

const rowsWithDelimiters = [["City", "Note"], ["Oslo, Norway", 'with "quotes" and\ta tab'], ["Tokyo", "first line\nsecond line"]];
assert.deepEqual(csv.parseCsv(csv.toCsv(rowsWithDelimiters, "\t"), "\t"), rowsWithDelimiters, "TSV copy must preserve literal commas, tabs and newlines");

// ---- join ----
const A = csv.table("company,city\nInfosys Ltd,Bengaluru\nTata Consultancy,Mumbai\nWipro,Pune\nZomato,Gurugram");
const B = csv.table("name,revenue\nInfosys Limited,18000\nTATA CONSULTANCY,27000\nWipro,10000\nSwiggy,500");
const j = csv.joinTables(A, B, { key: 0, keyOther: 0, kind: "left", fuzzy: true, all: false });
assert.deepEqual(j.head, ["company", "city", "revenue"]);
assert.equal(j.rows.length, 4);
assert.deepEqual(j.rows[0], ["Infosys Ltd", "Bengaluru", "18000"]);
assert.deepEqual(j.rows[1], ["Tata Consultancy", "Mumbai", "27000"]);
assert.deepEqual(j.rows[3], ["Zomato", "Gurugram", ""]);
assert.equal(j.unmatched.length, 1);
assert.equal(j.unused.length, 1); // Swiggy
assert.equal(j.fuzzyPairs.length, 1); // only Infosys needed the fuzzy rule
const strict = csv.joinTables(A, B, { key: 0, keyOther: 0, kind: "left", fuzzy: false, all: false });
assert.equal(strict.unmatched.length, 2);
assert.equal(csv.joinTables(A, B, { key: 0, keyOther: 0, kind: "inner", fuzzy: true, all: false }).rows.length, 3);
assert.equal(csv.joinTables(A, B, { key: 0, keyOther: 0, kind: "full", fuzzy: true, all: false }).rows.length, 5);
const dup = csv.table("name,x\nWipro,1\nWipro,2");
assert.equal(csv.joinTables(csv.table("c\nwipro"), dup, { key: 0, keyOther: 0, kind: "left", fuzzy: false, all: true }).rows.length, 2);
assert.equal(csv.joinTables(csv.table("c\nwipro"), dup, { key: 0, keyOther: 0, kind: "left", fuzzy: false, all: false }).rows.length, 1);

// the tool itself
const tool = KIT.find((t) => t.slug === "csv-merge-files");
const file = (n, s) => new File([s], n, { type: "text/csv" });
const out = await tool.run({ text: "", text2: "", files: [file("a.csv", "company,city\nInfosys Ltd,Bengaluru\nZomato,Gurugram"), file("b.csv", "company,revenue\nInfosys Limited,18000")], o: { mode: "join", key: "company", key2: "", kind: "left", fuzzy: true, all: false, delim: "," }, progress() {} });
const text = JSON.stringify(out);
assert.ok(text.includes("Infosys Ltd,Bengaluru,18000"), "joined row");
assert.ok(text.includes("not-matched.csv"), "report of what did not match");
const stacked = await tool.run({ text: "", text2: "", files: [file("a.csv", "a,b\n1,2"), file("b.csv", "a,b\n3,4")], o: { mode: "stack", match: "name", src: false, dupes: false, delim: "," }, progress() {} });
assert.ok(JSON.stringify(stacked).includes("merged.csv"));
const mergeOptions = { mode: "join", key: "id", key2: "", kind: "left", delim: "," };
const runMerge = (left, right, o = {}) => tool.run({
  text: "", text2: "", files: [file("left.csv", left), file("right.csv", right)], o: { ...mergeOptions, ...o }, progress() {},
});
const duplicate = await runMerge("id,name\n001,Ada", "id,revenue\n001,30\n001,40");
assert.ok(JSON.stringify(duplicate).includes("join-conflicts.csv"), "asks the user how to handle duplicate matching keys");
assert.ok(!JSON.stringify(duplicate).includes("joined.csv"), "doesn't offer a misleading joined file while paused");
const first = await runMerge("id,name\n001,Ada", "id,revenue\n001,30\n001,40", { duplicates: "first" });
assert.ok(JSON.stringify(first).includes("001,Ada,30"), "first match is opt-in");
const all = await runMerge("id,name\n001,Ada", "id,revenue\n001,30\n001,40", { duplicates: "all" });
assert.ok(JSON.stringify(all).includes("001,Ada,40"), "all repeats are opt-in");
const exact = await runMerge("id,name\nA-B,Ada", "id,revenue\nA B,30");
assert.ok(JSON.stringify(exact).includes("not-matched.csv"), "punctuation no longer disappears by default");
const normalized = await runMerge("id,name\nA-B,Ada", "id,revenue\nA B,30", { keyMatch: "normalized" });
assert.ok(JSON.stringify(normalized).includes("A-B,Ada,30"), "normalized matching remains available");
const tie = await runMerge("id,name\ncat,Ada", "id,revenue\nbat,30\nmat,40", { keyMatch: "fuzzy", confidence: 60 });
assert.ok(JSON.stringify(tie).includes("Equal similarity scores"), "a fuzzy tie is never picked by file order");
assert.ok(!JSON.stringify(tie).includes("joined.csv"));
const capped = csv.joinTables(csv.table("id\n1\n1"), csv.table("id,x\n1,A\n1,B"), {
  key: 0, keyOther: 0, kind: "left", fuzzy: false, all: true, maxRows: 3,
});
assert.equal(capped.rowLimitExceeded, true);
assert.equal(capped.rows.length, 0, "caps growth without returning a partial merge");

// ---- pivot ----
const S = csv.table("region,product,sales\nN,a,10\nN,b,20\nS,a,5\nS,a,7\nS,b,x\n,b,1");
const p = csv.pivotTable(S, [0], 1, 2, "sum");
assert.deepEqual(p.head, ["region", "a", "b", "Total"]);
assert.deepEqual(p.rows[0], ["(blank)", NaN, 1, 1]);
assert.deepEqual(p.rows.find((r) => r[0] === "S"), ["S", 12, NaN, 12]);
assert.equal(p.total, 43);
assert.equal(csv.pivotTable(S, [0], -1, -1, "count").total, 6);
assert.equal(csv.pivotTable(S, [0], -1, 2, "avg").rows.find((r) => r[0] === "N")[1], 15);
assert.equal(csv.pivotTable(S, [0, 1], -1, 2, "max").rows.length, 5);

// ---- regex explainer ----
const email = rx.parseRegex("[\\w.+-]+@[\\w-]+\\.\\w+");
const words = rx.explainRegex(email).join("\n");
assert.match(words, /one or more times/);
assert.match(words, /“@”/);
assert.match(rx.explainRegex(rx.parseRegex("[\\w-]")).join(""), /letter, digit or underscore, “-”/);
assert.match(words, /a letter, digit or underscore/);
const g = rx.explainRegex(rx.parseRegex("(?<year>\\d{4})-(\\d\\d)?|x*?"), "").join("\n");
assert.match(g, /called “year”/);
assert.match(g, /exactly 4 times/);
assert.match(g, /one of these options/);
assert.match(g, /as few as possible/);
for (const src of ["abc", "(a|b)+c?", "^\\d{2,4}$", "(?<=\\$)\\d+(?!px)", "[^a-z\\d_]", "(\\w)\\1", "a|", "", "\\p{L}+", "[a-\\d]", "(?:foo|bar){3,}"]) {
  const svg = rx.railroadSvg(rx.parseRegex(src), "");
  assert.match(svg, /^<svg [^>]*width="\d+" height="\d+"/, src);
  assert.ok(!svg.includes("NaN") && !svg.includes("undefined"), "bad numbers in " + src);
  assert.ok(svg.endsWith("</svg>"));
}
// the tool adds both parts
const rt = KIT.find((t) => t.slug === "regex-tester");
const r = await rt.run({ text: "a@b.co", text2: "", files: [], o: { re: "\\w+@\\w+\\.\\w+", flags: "g", rep: "", explain: true }, progress() {} });
assert.ok(r.parts.some((x) => x.svg) && r.parts.some((x) => x.name === "regex-explained.txt"));
console.log("data-dev: all passed");

// NDJSON is multi-value text: preserve wrappers unless the user selects an array.
const dataConvert = (slug, text, o = {}) => {
  const t = KIT.find((tool) => tool.slug === slug);
  return t.run({ text, text2: "", files: [], progress() {}, o: { ...Object.fromEntries(t.opts.map((opt) => [opt.key, opt.default])), ...o } });
};
const wrapped = { data: { "rows/list": [1, { ok: true }, null] } };
const plainJsonl = await dataConvert("json-to-ndjson", JSON.stringify(wrapped));
assert.equal(plainJsonl.lang, "ndjson");
assert.equal(plainJsonl.name, "data.jsonl");
assert.deepEqual(JSON.parse(plainJsonl.text), wrapped);
const chosen = await dataConvert("json-to-ndjson", JSON.stringify(wrapped), { jsonlPath: "/data/rows~1list" });
assert.deepEqual(chosen.text.trim().split("\n").map(JSON.parse), [1, { ok: true }, null]);
assert.match((await dataConvert("json-to-ndjson", JSON.stringify(wrapped), { jsonlPath: "/data/missing" })).error, /No array/);
assert.equal((await dataConvert("json-to-ndjson", "[]")).text, "");
const readJsonl = await dataConvert("ndjson-to-json", chosen.text);
assert.deepEqual(JSON.parse(readJsonl.text), [1, { ok: true }, null]);
assert.match((await dataConvert("ndjson-to-json", '{}\n\n{broken}')).error, /Line 3/);
const detected = await dataConvert("data-converter", '[1]\n[2]', { from: "auto", to: "json" });
assert.deepEqual(JSON.parse(detected.text), [[1], [2]]);
