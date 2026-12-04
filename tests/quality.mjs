// Data Quality Report (src/lib/kit/lib/quality.ts): every check finds what a
// person would point at, on the lines they'd point at, and the cleaned copy
// applies only the fixes that are on.
//
//   node tests/quality.mjs
import { loadLib, eq } from "./lib/load.mjs";

const { quality } = await loadLib("kit/lib/quality");
let failed = 0;
const test = async (name, fn) => {
  try {
    const note = await fn();
    console.log(`ok    ${name}${note ? `  (${note})` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n      ${e.message}`);
  }
};
const ok = (c, m) => { if (!c) throw new Error(m); };
const NONE = { trim: false, placeholders: false, variants: false, dupes: false, empty: false, missing: "keep", outliers: "keep", flag: false };
const CSV = `id,name,city,age,salary,joined
1,Ada Lovelace,London,36,82000,2021-03-14
2,Lin Mei,Oslo,29,N/A,2022-07-01
3,Mo Salah,Rome,41,91000,2019-11-23
4, Priya Shah ,Mumbai,33,64000,2023-01-09
2,Lin Mei,Oslo,29,N/A,2022-07-01
5,Diego Silva,,27,58000,2024-05-30
6,Yuki Tanaka,tokyo,thirty,99000,17/02/2020
7,Sara Ali,Tokyo,35,990000,2020-06-01
7,Omar Khan,london,31,61000,2021-09-12
,,,,,`;
const find = (r, issue, column = "") => r.issues.find((i) => i.issue.startsWith(issue) && i.column === column);

await test("the report finds each problem on its own lines", () => {
  const r = quality(CSV, { header: true, fixes: NONE });
  eq(r.rows, 10, "rows");
  eq(JSON.stringify(find(r, "Duplicate rows")?.lines), "[6]", "duplicate is line 6, a copy of line 3");
  eq(JSON.stringify(find(r, "Empty rows")?.lines), "[11]", "empty row");
  eq(JSON.stringify(find(r, "Missing values", "city")?.lines), "[7]", "missing city");
  eq(JSON.stringify(find(r, "“No value” written as text", "salary")?.lines), "[3,6]", "N/A salaries");
  eq(JSON.stringify(find(r, "Extra spaces", "name")?.lines), "[5]", "spaced name");
  eq(JSON.stringify(find(r, "Not a number", "age")?.lines), "[8]", "age written in words");
  eq(find(r, "Not a number", "age").example, "thirty", "example");
  eq(JSON.stringify(find(r, "Mixed date formats", "joined")?.lines), "[8]", "one date the other way round");
  eq(JSON.stringify(find(r, "Outliers", "salary")?.lines), "[9]", "990000 is an outlier");
  const sp = r.issues.filter((i) => i.issue === "Spelled more than one way" && i.column === "city");
  eq(sp.length, 2, "tokyo/Tokyo and london/London");
  eq(JSON.stringify(find(r, "Repeated ID", "id")?.lines), "[10]", "id 7 twice (the duplicate row isn't counted again)");
  const age = r.columns.find((c) => c.column === "age");
  eq(`${age.type} ${age.mismatches}`, "number 1", "age column");
  ok(r.clean > 0.7 && r.clean < 1, `clean share ${r.clean}`);
  return `${r.issues.length} problems, ${(r.clean * 100).toFixed(1)}% clean`;
});

await test("with every fix off the copy is the input, row for row", () => {
  const r = quality(CSV, { header: true, fixes: NONE });
  eq(r.changes, 0, "changes");
  eq(r.fixed.rows.length, 10, "rows kept");
  eq(r.fixed.rows[3][1], " Priya Shah ", "spaces kept");
});

await test("the fixes do what they say, and only that", () => {
  const r = quality(CSV, { header: true, fixes: { ...NONE, trim: true, placeholders: true, variants: true, dupes: true, empty: true, missing: "median", outliers: "drop" } });
  const rows = r.fixed.rows;
  eq(rows.length, 7, "dropped the duplicate, the empty row and the outlier's row");
  ok(!rows.some((x) => x[1] === "Sara Ali"), "outlier row gone");
  eq(rows.find((x) => x[0] === "4")[1], "Priya Shah", "trimmed");
  // The median of 82000, 91000, 64000, 58000, 99000, 61000 (the outlier row dropped) = 73000.
  eq(rows.find((x) => x[0] === "2")[4], "73000", "N/A salary filled with the median");
  eq(rows.find((x) => x[1] === "Yuki Tanaka")[2], "Tokyo", "spelling unified");
  eq(rows.find((x) => x[1] === "Omar Khan")[2], "London", "spelling unified");
  // City has no numbers: the most common value fills it.
  ok(["London", "Tokyo"].includes(rows.find((x) => x[1] === "Diego Silva")[2]), "missing city filled with the most common");
  eq(rows.find((x) => x[1] === "Yuki Tanaka")[3], "thirty", "a wrong type is reported, never rewritten");
});

await test("the Issues column names each row's problems", () => {
  const r = quality(CSV, { header: true, fixes: { ...NONE, flag: true } });
  eq(r.fixed.head.at(-1), "Issues", "column");
  const yuki = r.fixed.rows.find((x) => x[1] === "Yuki Tanaka").at(-1);
  ok(/age not a number/.test(yuki) && /joined date format/.test(yuki) && /city spelling/.test(yuki), JSON.stringify(yuki)); // "tokyo" against "Tokyo": a tie goes to the capital
  ok(/city spelling/.test(r.fixed.rows.find((x) => x[1] === "Omar Khan").at(-1)), "london named");
  eq(r.fixed.rows.find((x) => x[0] === "1").at(-1), "", "a clean row says nothing");
});

await test("drop rows with missing values drops only those", () => {
  const r = quality(CSV, { header: true, fixes: { ...NONE, placeholders: true, missing: "drop" } });
  ok(!r.fixed.rows.some((x) => x[0] === "2" || x[0] === "5"), "rows 2 and 5 dropped");
  eq(r.fixed.rows.length, 6, "the empty row and three gappy rows gone");
});

await test("the Fix column names a switch only when the switches are shown", () => {
  const report = quality(CSV, { header: true, fixes: NONE });
  ok(find(report, "Extra spaces", "name").fix.startsWith("Fixable: choose a cleaned copy"), find(report, "Extra spaces", "name").fix);
  const off = quality(CSV, { header: true, fixes: NONE, clean: true });
  eq(find(off, "Extra spaces", "name").fix, "Turn on “Trim spaces”", "switch named");
  const on = quality(CSV, { header: true, fixes: { ...NONE, trim: true }, clean: true });
  eq(find(on, "Extra spaces", "name").fix, "Trimmed", "done");
});

await test("a clean table has nothing to report", () => {
  const r = quality("a,b\n1,x\n2,y\n3,z\n", { header: true, fixes: NONE });
  eq(r.issues.length, 0, JSON.stringify(r.issues));
  eq(r.clean, 1, "clean");
});

await test("a row with too many cells is named, not silently cut", () => {
  const r = quality("a,b\n1,2\n3,4,5\n6,7\n", { header: true, fixes: NONE });
  eq(JSON.stringify(find(r, "Wrong number of cells")?.lines), "[3]", "line 3");
});

await test("semicolons and no header", () => {
  const r = quality("1;x\n2;x\n2;x\n", { delim: ";", header: false, fixes: NONE });
  eq(JSON.stringify(find(r, "Duplicate rows")?.lines), "[3]", "line 3 with no header");
  eq(r.cols, 2, "columns");
});

await test("20,000 rows in reasonable time", () => {
  const big = "id,v,t\n" + Array.from({ length: 20000 }, (_, i) => `${i},${i % 97},${i % 3 ? "a" : "A"}`).join("\n");
  const t0 = Date.now();
  const r = quality(big, { header: true, fixes: { ...NONE, variants: true, dupes: true } });
  const ms = Date.now() - t0;
  ok(ms < 5000, `${ms} ms`);
  eq(r.fixed.rows.length, 20000, "rows");
  return `${ms} ms`;
});

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
