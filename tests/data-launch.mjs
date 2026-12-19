// Benign launch regressions for options that used to misread or lose data.
// Run: node --test tests/data-launch.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import ExcelJS from "exceljs";
import { moduleForNode } from "./qa/lib/bundle.mjs";

// The Node-only fixture runner bundles the lazy CommonJS ExcelJS dependency.
globalThis.require = createRequire(import.meta.url);
const { DATA_TOOLS } = await moduleForNode("src/lib/kit/data.ts", "data-launch");
const { parseCsv, toCsv } = await moduleForNode("src/lib/kit/lib/csv.ts", "data-launch-csv");
const csv = (text, name = "records.csv") => new File([text], name, { type: "text/csv" });
const run = (slug, { text = "", files = [], opts = {} } = {}) => {
  const tool = DATA_TOOLS.find((t) => t.slug === slug);
  assert.ok(tool, slug);
  return tool.run({
    text, text2: "", files, progress() {},
    o: { ...Object.fromEntries((tool.opts ?? []).map((op) => [op.key, op.default])), ...opts },
  });
};
function part(out, predicate) {
  assert.ok(!out.error, out.error);
  if (predicate(out)) return out;
  for (const p of out.parts ?? []) {
    if (predicate(p)) return p;
    if (p.parts) { try { return part(p, predicate); } catch { /* try the next part */ } }
  }
  throw new Error("Expected output part missing");
}
const textOf = (out) => part(out, (o) => typeof o.text === "string").text;
const filesOf = (out) => part(out, (o) => Array.isArray(o.files)).files;
const statsOf = (out) => Object.fromEntries(part(out, (o) => Array.isArray(o.stats)).stats);
const workbookFile = async (wb) => new File([await wb.xlsx.writeBuffer()], "launch.xlsx");
const readExcel = async (out) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await filesOf(out)[0].blob.arrayBuffer());
  return wb.worksheets[0];
};

await test("custom multi-character delimiter respects literal quoted separators and line breaks", async () => {
  const input = 'id::city::note\r\n01::"A::B"::"first\nsecond"\r\n02::Oslo::""';
  for (const to of [",", ";", "\t", "|"]) {
    const out = await run("csv-delimiter-converter", { text: input, opts: { delim: "::", odelim: to } });
    assert.deepEqual(parseCsv(textOf(out), to), [["id", "city", "note"], ["01", "A::B", "first\nsecond"], ["02", "Oslo", ""]]);
  }
});

await test("auto delimiter scans logical records and keeps intentional one-cell empty rows", () => {
  const expected = [["display, name", "notes"], ["Ada", "a,b,c\nwith, commas"], ["Lin", "e,f"]];
  assert.deepEqual(parseCsv('"display, name";notes\r\nAda;"a,b,c\nwith, commas"\r\nLin;"e,f"'), expected);
  assert.deepEqual(parseCsv('name\n""\n\nAda'), [["name"], [""], ["Ada"]]);
  assert.deepEqual(parseCsv(toCsv([["name"], [""], ["Ada"]])), [["name"], [""], ["Ada"]]);
  assert.deepEqual(parseCsv('""'), [[""]]);
});

await test("CSV Validator detects misplaced, unclosed and properly escaped quotes", async () => {
  for (const [value, expected] of [
    ['"first"tail;"a""b"', /Unexpected/],
    ['un"quoted;"a""b"', /Unexpected/],
    ['"first"";second', /never closes/],
    ['"a""b";"x\ny"', /Balanced/],
  ]) {
    const out = await run("csv-validator", { text: "a;b\n" + value, opts: { delim: ";" } });
    assert.match(statsOf(out).Quotes, expected);
  }
});

await test("CSV row split, equal parts and optional headers keep every source row in order", async () => {
  const rows = Array.from({ length: 12 }, (_, i) => [String(i + 1), "city"]);
  const input = csv(toCsv([["id", "name"], ...rows]));
  for (const [opts, sizes] of [
    [{ by: "parts", k: 5, header: true }, [3, 3, 2, 2, 2]],
    [{ by: "parts", k: 5, header: false }, [3, 3, 2, 2, 2]],
    [{ by: "parts", k: 20, header: false }, Array(12).fill(1)],
    [{ by: "rows", n: 5, header: true }, [5, 5, 2]],
    [{ by: "rows", n: 5, header: false }, [5, 5, 2]],
  ]) {
    const out = await run("csv-split-file", { files: [input], opts });
    const chunks = await Promise.all(filesOf(out).map(async ({ blob }) => parseCsv(await blob.text())));
    if (opts.header) for (const chunk of chunks) assert.deepEqual(chunk.shift(), ["id", "name"]);
    assert.deepEqual(chunks.map((c) => c.length), sizes);
    assert.deepEqual(chunks.flat(), rows);
  }
});

await test("CSV grouping does not create colliding filenames or merge groups", async () => {
  const groups = ["", "blank", "Case", "case", "A/B", "A?B", "東京", "東京"];
  const input = csv(toCsv([["id", "Group"], ...groups.map((k, i) => [String(i + 1), k])]));
  for (const col of ["  grOUP ", "2"]) {
    const out = await run("csv-split-file", { files: [input], opts: { by: "col", col } });
    const blobs = filesOf(out);
    assert.equal(blobs.length, 7);
    assert.equal(new Set(blobs.map((f) => f.name.normalize("NFC").toLowerCase())).size, 7);
    assert.ok(blobs.some((f) => f.name.includes("東京")));
    const kept = (await Promise.all(blobs.map(async ({ blob }) => parseCsv(await blob.text()).slice(1)))).flat();
    assert.deepEqual(kept.map((r) => r[1]), groups);
  }
});

await test("Excel CSV delimiter, BOM, empty tabs and sheet selection retain intended bytes", async () => {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("Empty");
  wb.addWorksheet("Third").addRow(["header", "東京"]);
  wb.addWorksheet("1").addRow(["numericSheetName", "first"]);
  wb.addWorksheet("Case").addRow(["upper", "value"]);
  wb.addWorksheet("東京").addRow(["Japanese", "value"]);
  const input = await workbookFile(wb);
  for (const delim of [",", ";", "\t"]) {
    for (const bom of [false, true]) {
      const options = { sheet: "Third", odelim: delim, bom };
      assert.equal(textOf(await run("excel-to-csv", { files: [input], opts: options })), `${bom ? "\ufeff" : ""}header${delim}東京`);
    }
  }
  assert.equal(textOf(await run("excel-to-csv", { files: [input], opts: { sheet: "1" } })), "numericSheetName,first");
  assert.equal(textOf(await run("excel-to-csv", { files: [input], opts: { sheet: "2" } })), "header,東京");
  assert.match((await run("excel-to-csv", { files: [input], opts: { sheet: "Not here" } })).error, /No sheet called/);
  assert.match((await run("excel-to-csv", { files: [input], opts: { sheet: "Empty" } })).error, /empty/i);
  assert.equal(textOf(await run("excel-to-csv", { files: [input], opts: { sheet: "Empty", skipEmpty: false } })), "");
  const all = filesOf(await run("excel-to-csv", { files: [input], opts: { skipEmpty: false, bom: true } }));
  assert.deepEqual(all.map((x) => x.name), ["Empty.csv", "Third.csv", "1.csv", "Case.csv", "東京.csv"]);
  for (const f of all) assert.deepEqual([...new Uint8Array(await f.blob.slice(0, 3).arrayBuffer())], [0xef, 0xbb, 0xbf]);
});

await test("Excel export preserves blank row positions and honors trim/quote/header controls", async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Invoices");
  ws.getRow(1).values = ["name", "quantity"];
  ws.getRow(2).values = ["  Ada  ", 3];
  ws.getRow(5).values = ["Lin", 4];
  const input = await workbookFile(wb);
  const out = await run("excel-to-csv", { files: [input], opts: { all: true, headRow: false, trim: true, odelim: ";" } });
  assert.equal(textOf(out), '"Ada";"3"\n""\n""\n"Lin";"4"');
});

await test("unified Excel import picks the first populated tab, even next to a tab literally named 1", async () => {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("Empty");
  wb.addWorksheet("Population").addRows([["name", "n"], ["Ada", 3]]);
  wb.addWorksheet("1").addRows([["name", "n"], ["wrong", 9]]);
  const input = await workbookFile(wb);
  assert.equal(textOf(await run("data-converter", { files: [input], opts: { from: "xlsx", to: "json" } })), JSON.stringify([{ name: "Ada", n: 3 }], null, 2));
});

await test("CSV to XLSX keeps zero-padded identifiers and precision, while preserving numeric cells", async () => {
  const input = "label::value\nnormal::42.25\nzeroes::00123\nsigned::-00123\nlong::12345678901234567\nsmall::1e-400\nhuge::1e400\nexponent::1.2345e3";
  for (const bold of [false, true]) {
    const ws = await readExcel(await run("csv-to-excel", { text: input, opts: { sheetName: "Invoices", delim: "::", bold } }));
    assert.equal(ws.name, "Invoices");
    assert.deepEqual(Array.from({ length: 7 }, (_, i) => ws.getCell(i + 2, 2).value), [42.25, "00123", "-00123", "12345678901234567", "1e-400", "1e400", 1234.5]);
    assert.equal(Boolean(ws.getRow(1).font?.bold), bold);
    assert.equal(ws.views?.[0]?.state === "frozen", bold);
  }
});

await test("blank percentile input does not add phantom P0; explicit zero still works", async () => {
  const first = statsOf(await run("statistics-calculator", { text: "1 2 3 40", opts: { pct: "  ", outliers: false } }));
  assert.equal(first["Percentile 0"], undefined);
  assert.equal(first.Outliers, undefined);
  const second = statsOf(await run("statistics-calculator", { text: "1 2 3 40", opts: { pct: " 0, 50, 100, ", dp: 2 } }));
  assert.deepEqual(Object.entries(second).filter(([name]) => name.startsWith("Percentile")), [["Percentile 0", "1"], ["Percentile 50", "2.5"], ["Percentile 100", "40"]]);
});

await test("numeric CSV filters don't accept leading numeric text or a mistyped column index", async () => {
  const input = "name,n\nreal,20\ntext,30px\nlow,5";
  const out = await run("csv-sort-filter", { text: input, opts: { sort: "", fcol: "n", fval: "10", op: "gt" } });
  assert.equal(textOf(out), "name,n\nreal,20");
  await assert.rejects(async () => run("csv-sort-filter", { text: input, opts: { sort: "", fcol: "2foo", fval: "10", op: "gt" } }), /No column/);
});

await test("case converter keeps diacritics in prose and applies hidden settings only in their modes", async () => {
  const { TEXT_TOOLS } = await moduleForNode("src/lib/kit/text.ts", "data-launch-text");
  const tool = TEXT_TOOLS.find((t) => t.slug === "case-converter");
  const convert = (kind, opts = {}) => tool.run({
    text: "café and NASA", text2: "", files: [], progress() {},
    o: { ...Object.fromEntries(tool.opts.map((op) => [op.key, op.default])), kind, ...opts },
  });
  assert.equal(await convert("upper"), "CAFÉ AND NASA");
  assert.equal(await convert("lower"), "café and nasa");
  assert.equal(await convert("sentence"), "Café and nasa");
  assert.equal(await convert("snake"), "cafe_and_nasa");
  assert.equal(await convert("snake", { ascii: false }), "café_and_nasa");
});

await test("NATO round-trips X-ray, word boundaries, all letter separators and casing options", async () => {
  const { TEXT_TOOLS } = await moduleForNode("src/lib/kit/text.ts", "data-launch-text-nato");
  const tool = TEXT_TOOLS.find((t) => t.slug === "nato-alphabet");
  const convert = (text, opts) => tool.run({
    text, text2: "", files: [], progress() {},
    o: { ...Object.fromEntries(tool.opts.map((op) => [op.key, op.default])), ...opts },
  });
  const fixture = "ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789";
  for (const sep of [" ", "\n", " - "]) {
    for (const letterCase of ["title", "upper", "lower"]) {
      const encoded = await convert(fixture, { sep, case: letterCase });
      assert.match(encoded, /x-ray/i);
      assert.equal(await convert(encoded, { dir: "from" }), fixture, `separator ${JSON.stringify(sep)}, casing ${letterCase}`);
    }
  }
  assert.equal(await convert("alpha-X‑ray, juliet / nine", { dir: "from" }), "AXJ 9");
  assert.equal(await convert("Alfa\r\nBravo\r\n\r\nCharlie", { dir: "from" }), "AB C");
  assert.equal(await convert("Alfa unfamiliar Bravo!", { dir: "from" }), "A unfamiliar B!");
  assert.equal(await convert("unfamiliar text", { dir: "from" }), "unfamiliar text");
});
