import assert from "node:assert/strict";
import { moduleForNode } from "./lib/bundle.mjs";
const load = (path) => moduleForNode("src/lib/kit/" + path + ".ts", "review-" + path.replaceAll("/", "-"));
const { Engine } = await load("lib/sheet");
const cells = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => ["A" + (i + 1), { v: "=A" + (i + 2) }]));
cells.A5000.v = "=Two!B2";
const trace = new Engine({
  sheets: [
    { name: "One", cells },
    { name: "Two", cells: { B2: { v: "=One!A1" } } },
  ],
}).dependencies(0, 0, 0);
assert.equal(trace.rows.length, 5002);
assert(!trace.clipped);
assert(trace.rows.at(-1).cycle);
const { totals } = await load("business");
const us = totals(10.05, { cur: "USD", disc: 10, tax: 7.5, ship: 0.55 });
assert.deepEqual([us.pct, us.taxable, us.tax, us.total], [1.01, 9.04, 0.68, 10.27]);
assert.equal(totals(105, { cur: "JPY", disc: 10, tax: 10 }).total, 103);
assert.equal(totals(100, { cur: "INR", incl: true, tax: 18 }).tax, 15.25);
const { rowReview } = await load("lib/row-review");
const text = 'id,name\r\n1,"a\nb"\r\n2,C';
const compare = rowReview(text, 'id,name\n1,"a\nb"\n2,D', "csv", "csv");
assert.equal(compare.jumps.length, 1);
assert.equal(text.slice(compare.jumps[0].start, compare.jumps[0].end), "2,C");
const { SOCIAL_TOOLS } = await load("social");
const thread = SOCIAL_TOOLS.find((x) => x.slug === "thread-splitter");
const mixed = "नमस्ते👩🏽‍💻العربية".repeat(90);
const r = await thread.run({ text: mixed, o: { num: false, limit: 300, style: "slash" } });
const posts = r.parts[1].split("\n\n———\n\n");
const split = (s) => Array.from(new Intl.Segmenter().segment(s), (x) => x.segment);
assert.deepEqual(posts.flatMap(split), split(mixed));
assert(posts.every((s) => split(s).length <= 300));
const { SECURITY_TOOLS, encryptFile, decryptFile } = await load("security");
const input = new File([mixed], "local.txt");
const sealed = await encryptFile(input, "QA-local");
assert.equal(await (await decryptFile(sealed, "QA-local")).text(), mixed);
await assert.rejects(decryptFile(sealed, "different"), /wrong password/i);
for (const slug of ["encrypt-file", "decrypt-file"]) {
  const ctl = new AbortController();
  const test = SECURITY_TOOLS.find((x) => x.slug === slug);
  await assert.rejects(
    test.run({
      files: [slug === "encrypt-file" ? input : new File([sealed], "qa.allkit")],
      o: { pass: "QA-local", as: "allkit" },
      signal: ctl.signal,
      progress: () => ctl.abort(),
    }),
    { name: "AbortError" },
  );
}
console.log(
  "Passed dependency cycle, fractional totals, source positions, Unicode boundaries, encryption, wrong password and cancellation.",
);
const { missingFigures } = await moduleForNode("src/lib/ai/check-claims.ts", "review-claims");
assert.deepEqual(
  missingFigures(
    [
      { text: "Costs fell 15%", pages: [1] },
      { text: "Good 2024", pages: [2] },
    ],
    [
      { page: 1, text: "Costs fell 12%" },
      { page: 2, text: "Good 2024" },
    ],
  ),
  [{ missing: ["15%"], cited: [1] }],
);
const ordered = '[{"id":1,"item":"a"},{"id":2,"item":"b"}]';
const reversed = '[{"id":2,"item":"b"},{"id":1,"item":"a"}]';
assert.equal(rowReview(ordered, reversed, "json", "json").jumps.length, 0);
assert.equal(rowReview(ordered, reversed.replace('"b"', '"c"'), "json", "json").jumps.length, 1);
const lines = '{"id":1}\r\n\r\n{"id":2}';
const diff = rowReview(lines, '[{"id":1},{"id":3}]', "ndjson", "json");
assert.match(diff.summary,/Added: 1 · Missing: 1/);
assert.equal(lines.slice(diff.jumps[0].start,diff.jumps[0].end),'{"id":2}');
