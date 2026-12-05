// PDF to Excel's tables and checks (src/lib/pdf/sheets.ts): numbers read the
// way statements print them, totals and running balances checked, tables
// joined across pages; and a two-page bank statement converted end to end,
// one wrong balance in it found and marked.
//
//   node tests/sheets.mjs
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { load, check, eq, openPdf } from "./lib/load.mjs";

const { cellNumber, checkTable, joinTables, readDates, readStatement, statedBalance, parseRules, categoryOf } = await load("sheets");
const { pdfToExcel, readStatementFile, statementsToExcel } = await load("convert");
const ExcelJS = (await import("exceljs")).default;
// pdf.js sets its worker up in Node on the first document it opens.
await openPdf(await (await PDFDocument.create()).save().then((b) => b.slice()));
const results = { failed: 0 };
const test = check(results);
const ok = (c, what) => {
  if (!c) throw new Error(what);
};

await test("numbers as statements print them", async () => {
  const cases = { "1,234.56": 1234.56, "1.234,56": 1234.56, "(12.00)": -12, "-7": -7, "12.00 Dr": -12, "12.00 CR": 12, "5%": 0.05, "₹ 1,20,000.50": 120000.5, "$3,000": 3000, "1'250.00": 1250, "100-": -100, "abc": null, "": null, "12/03/2024": null };
  for (const [k, v] of Object.entries(cases)) eq(cellNumber(k), v, k);
  return `${Object.keys(cases).length} cases`;
});

await test("a total that adds up and one that doesn't", async () => {
  const rows = [["Item", "Qty", "Amount"], ["Pens", "2", "10.00"], ["Paper", "1", "5.50"], ["Total", "3", "15.50"]];
  eq(checkTable(rows, 0).filter((c) => !c.ok).length, 0, "all add up");
  const bad = checkTable([...rows.slice(0, 3), ["Total", "3", "16.50"]], 0);
  const wrong = bad.find((c) => !c.ok);
  ok(wrong && wrong.col === 2 && wrong.computed === 15.5, JSON.stringify(bad));
  return `${bad.length} checks`;
});

await test("subtotals, and a grand total of them", async () => {
  const rows = [["Region", "Sales"], ["North", "100"], ["South", "50"], ["Subtotal", "150"], ["East", "20"], ["West", "30"], ["Subtotal", "50"], ["Grand total", "200"]];
  const cs = checkTable(rows, 0);
  eq(cs.length, 3, "three totals");
  ok(cs.every((c) => c.ok), JSON.stringify(cs));
  return "ok";
});

await test("a running balance, oldest first and newest first", async () => {
  const head = ["Date", "Description", "Debit", "Credit", "Balance"];
  const down = [head, ["01/03", "Opening", "", "", "1,000.00"], ["02/03", "Rent", "400.00", "", "600.00"], ["03/03", "Salary", "", "2,000.00", "2,600.00"], ["04/03", "Shop", "50.00", "", "2,500.00"]];
  const cs = checkTable(down, 0).filter((c) => c.kind === "balance");
  eq(cs.length, 3, "balances checked");
  eq(cs.filter((c) => !c.ok).length, 1, "the wrong one");
  eq(cs.find((c) => !c.ok).computed, 2550, "what it should be");
  const up = [head, ...down.slice(1).reverse()];
  const cu = checkTable(up, 0).filter((c) => c.kind === "balance");
  eq(cu.filter((c) => !c.ok).length, 1, "newest first: the same wrong one");
  return "ok";
});

await test("a table split over pages is one table, its header once", async () => {
  const head = ["Date", "Amount"];
  const t = joinTables([
    { page: 0, rows: [["Statement"]], first: true, last: false },
    { page: 0, rows: [head, ["1", "2"]], first: false, last: true },
    { page: 1, rows: [head, ["3", "4"]], first: true, last: true },
    { page: 2, rows: [["x", "y", "z"]], first: true, last: true },
  ]);
  eq(t.length, 3, "tables");
  eq(JSON.stringify(t[1].rows), JSON.stringify([head, ["1", "2"], ["3", "4"]]), "joined rows");
  eq(t[1].pages.join(), "0,1", "pages");
  return "ok";
});

// A bank statement over two pages, ruled, its header repeated on page 2, one balance
// wrong (or all right, a narration wrapped onto a second row and the closing balance printed below).
async function statement(right = false) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const cols = [50, 120, 300, 380, 460, 545];
  const head = ["Date", "Description", "Debit", "Credit", "Balance"];
  const pages = [
    [head, ["01/03/2026", "Opening balance", "", "", "1,000.00"], ["02/03/2026", "Rent", "400.00", "", "600.00"], ...(right ? [["", "UPI/0042/landlord", "", "", ""]] : []), ["03/03/2026", "Salary", "", "2,000.00", "2,600.00"]],
    [head, ["04/03/2026", "Groceries", "50.00", "", right ? "2,550.00" : "2,500.00"], ["05/03/2026", "Refund", "", "25.00", right ? "2,575.00" : "2,525.00"]],
  ];
  for (const rows of pages) {
    const p = doc.addPage([595, 842]);
    p.drawText("Example Bank - Account statement", { x: 50, y: 790, size: 14, font });
    const top = 740, h = 22;
    rows.forEach((r, i) => r.forEach((c, k) => c && p.drawText(c, { x: cols[k] + 4, y: top - i * h - 15, size: 10, font })));
    for (let i = 0; i <= rows.length; i++) p.drawLine({ start: { x: cols[0], y: top - i * h }, end: { x: cols[5], y: top - i * h }, thickness: 0.8, color: rgb(0, 0, 0) });
    for (const x of cols) p.drawLine({ start: { x, y: top }, end: { x, y: top - rows.length * h }, thickness: 0.8, color: rgb(0, 0, 0) });
    if (right && rows === pages[1]) p.drawText("Closing balance: 2,575.00", { x: 50, y: top - rows.length * h - 40, size: 11, font });
  }
  return new File([await doc.save()], "statement.pdf", { type: "application/pdf" });
}

await test("a two-page statement: one table, the wrong balance marked and listed", async () => {
  const [out] = await pdfToExcel(await statement(), { sheetPer: "page", excelMode: "tables", excelFormat: "xlsx", totalsCheck: true });
  eq(out.note, "totals:4:1", "note");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await out.blob.arrayBuffer());
  const names = wb.worksheets.map((w) => w.name);
  ok(names.includes("Checks") && names.some((n) => /^Table 1 \(p1-2\)$/.test(n)), names.join());
  const ws = wb.worksheets.find((w) => w.name.startsWith("Table 1"));
  eq(ws.rowCount, 6, "header once and five rows");
  eq(ws.getCell("E5").value, 2500, "the balance as a number");
  eq(ws.getCell("E5").fill?.fgColor?.argb, "FFFAD4D4", "marked red");
  ok(String(ws.getCell("E5").note?.texts?.[0]?.text ?? ws.getCell("E5").note).includes("2550"), "the right figure in its note");
  const csv = await pdfToExcel(await statement(), { sheetPer: "page", excelMode: "tables", excelFormat: "csv", totalsCheck: true });
  eq(csv.length, 2, "a CSV for the table and one for the checks");
  ok((await csv[0].blob.text()).includes("Groceries"), "CSV rows");
  return names.join(", ");
});

await test("layout mode still writes pages, and checks its tables", async () => {
  const [out] = await pdfToExcel(await statement(), { sheetPer: "page", excelMode: "layout", excelFormat: "xlsx", totalsCheck: true });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await out.blob.arrayBuffer());
  ok(wb.worksheets.map((w) => w.name).join() === "Page 1,Page 2,Checks", wb.worksheets.map((w) => w.name).join());
  ok(/^totals:\d+:\d+$/.test(out.note), out.note);
  const off = await pdfToExcel(await statement(), { sheetPer: "page", excelMode: "layout", excelFormat: "xlsx", totalsCheck: false });
  eq(off[0].note, undefined, "no checks when off");
  return out.note;
});


await test("dates: day first unless a date says otherwise; names and ISO; dotted dates aren't numbers", async () => {
  const iso = (d) => d?.toISOString().slice(0, 10) ?? null;
  eq(readDates(["03/04/2026", "13/04/2026"]).dates.map(iso).join(), "2026-04-03,2026-04-13", "day first");
  const us = readDates(["03/04/2026", "12/31/2026"]);
  eq(us.dayFirst, false, "month first");
  eq(iso(us.dates[0]), "2026-03-04", "month first read");
  eq(readDates(["01-Apr-24", "2026-03-04", "5 Jan 2026", "Feb 7, 2026", "31/02/2026", "Rent"]).dates.map(iso).join(), "2024-04-01,2026-03-04,2026-01-05,2026-02-07,,", "forms");
  eq(cellNumber("01.03.2026"), null, "dotted date");
  return "ok";
});

await test("a statement: wrapped narration joined, newest first, money in and out, the printed closing balance", async () => {
  const rows = [
    ["Txn Date", "Narration", "Ref No", "Withdrawal", "Deposit", "Balance"],
    ["05/03/2026", "Refund", "000123", "", "25.00", "2,575.00 Cr"],
    ["04/03/2026", "Groceries", "000122", "50.00", "", "2,550.00 Cr"],
    ["02/03/2026", "UPI/0042/", "000121", "400.00", "", "2,600.00 Cr"],
    ["", "landlord rent", "", "", "", ""],
    ["01/03/2026", "Salary", "000120", "", "2,000.00", "3,000.00 Cr"],
  ];
  const st = readStatement(rows, ["Account summary", "Closing Balance : 2,575.00"]);
  ok(st, "read as a statement");
  eq(st.rows.length, 5, "the wrapped line joined");
  eq(st.rows[3][1], "UPI/0042/ landlord rent", "narration");
  eq(st.newestFirst, true, "newest first");
  const s = st.summary;
  eq([s.opening, s.moneyIn, s.moneyOut, s.closing, s.computed].join(), "1000,2025,450,2575,2575", "summary");
  eq(s.statedClosing, 2575, "printed closing");
  ok(s.ok, "adds up");
  eq(s.from.toISOString().slice(0, 10) + " " + s.to.toISOString().slice(0, 10), "2026-03-01 2026-03-05", "period");
  // A missing transaction: the summary no longer adds up to the printed closing balance.
  const short = readStatement(rows.filter((r) => r[1] !== "Groceries"), ["Closing balance 2,575.00"]);
  ok(short && !short.summary.ok, "a missing row is caught");
  eq(statedBalance(["Opening Bal: 1,000.00 Dr"], "opening"), -1000, "Dr opening");
  eq(readStatement([["Item", "Qty"], ["Pens", "2"], ["Paper", "1"]]), null, "not a statement");
  return `${s.count} transactions`;
});

await test("statement mode: Summary with formulas, Transactions with real dates, the wrong balance caught", async () => {
  const [good] = await pdfToExcel(await statement(true), { sheetPer: "page", excelMode: "statement", excelFormat: "xlsx", totalsCheck: true });
  ok(/;stmt:1000:2025:450:2575:1$/.test(good.note), good.note);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await good.blob.arrayBuffer());
  eq(wb.worksheets.map((w) => w.name).join(), "Summary,Transactions,Checks", "sheets");
  const tx = wb.getWorksheet("Transactions");
  eq(tx.rowCount, 6, "header and five transactions, the wrapped line joined");
  ok(tx.getCell("A2").value instanceof Date && tx.getCell("A2").value.toISOString().startsWith("2026-03-01"), `date: ${tx.getCell("A2").value}`);
  eq(tx.getCell("B3").value, "Rent UPI/0042/landlord", "narration joined");
  eq(tx.getCell("E6").value, 2575, "balance as a number");
  const sum = wb.getWorksheet("Summary");
  const cells = Object.fromEntries(sum.getSheetValues().filter(Boolean).map((r) => [r[1], r[2]]));
  ok(/ABS\(Transactions!C2:C6\)/.test(JSON.stringify(cells["Money out"])) && /SUM\(Transactions!D2:D6\)/.test(JSON.stringify(cells["Money in"])), JSON.stringify(cells["Money out"]));
  eq(cells["Closing balance printed on the statement"], 2575, "printed closing read");
  ok(/^Adds up/.test(cells.Result), cells.Result);
  const [bad] = await pdfToExcel(await statement(), { sheetPer: "page", excelMode: "statement", excelFormat: "xlsx", totalsCheck: true });
  ok(/^totals:\d+:2;stmt:1000:2025:450:2525:0$/.test(bad.note), bad.note);
  // A PDF with no statement in it: its tables still come out, and the result says so.
  const plain = await PDFDocument.create();
  plain.addPage().drawText("No tables here", { x: 50, y: 700, size: 12, font: await plain.embedFont(StandardFonts.Helvetica) });
  const [none] = await pdfToExcel(new File([await plain.save()], "plain.pdf"), { sheetPer: "page", excelMode: "statement", excelFormat: "xlsx", totalsCheck: true });
  eq(none.note, "stmt:none", "none found");
  return `${good.note} | ${bad.note}`;
});

// Two months of one account as separate PDFs: March closes at 1,500.00, April opens there
// (or, if `gap`, at 1,400.00: a statement is missing between them).
async function month(name, rows) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const cols = [50, 120, 300, 380, 460, 545];
  const p = doc.addPage([595, 842]);
  p.drawText("Example Bank - Account statement", { x: 50, y: 790, size: 14, font });
  const all = [["Date", "Description", "Debit", "Credit", "Balance"], ...rows];
  all.forEach((r, i) => r.forEach((c, k) => c && p.drawText(c, { x: cols[k] + 4, y: 725 - i * 22, size: 10, font })));
  for (let i = 0; i <= all.length; i++) p.drawLine({ start: { x: cols[0], y: 740 - i * 22 }, end: { x: cols[5], y: 740 - i * 22 }, thickness: 0.8, color: rgb(0, 0, 0) });
  for (const x of cols) p.drawLine({ start: { x, y: 740 }, end: { x, y: 740 - all.length * 22 }, thickness: 0.8, color: rgb(0, 0, 0) });
  return new File([await doc.save()], name, { type: "application/pdf" });
}
const march = () => month("march.pdf", [["01/03/2026", "Salary", "", "2,000.00", "3,000.00"], ["05/03/2026", "Swiggy order", "300.00", "", "2,700.00"], ["20/03/2026", "House rent", "1,200.00", "", "1,500.00"]]);
const april = (open) => month("april.pdf", [["02/04/2026", "Zomato", "100.00", "", `${open - 100}.00`.replace(/(\d)(\d{3})\./, "$1,$2.")], ["10/04/2026", "Interest", "", "20.00", `${open - 80}.00`.replace(/(\d)(\d{3})\./, "$1,$2.")]]);

await test("payee rules: first match wins, lines without a category are ignored", async () => {
  const rules = parseRules("swiggy, Zomato = Food\nrent: Housing\nnonsense\n= nothing");
  eq(rules.length, 2, "two rules");
  eq(categoryOf("UPI/Swiggy order", rules), "Food", "food");
  eq(categoryOf("House RENT march", rules), "Housing", "housing");
  eq(categoryOf("Interest", rules), "", "none");
});

await test("several statements: one sheet by date, balances chained, categories and totals", async () => {
  const read = [];
  for (const f of [await april(1500), await march()]) {
    const r = await readStatementFile(f);
    ok(r.st, `${f.name} read`);
    read.push(r);
  }
  const [out] = await statementsToExcel(read, { payeeRules: "swiggy, zomato = Food\nrent = Housing" });
  eq(out.note, "stmts:2:0:0:0", "chained");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await out.blob.arrayBuffer());
  eq(wb.worksheets.map((w) => w.name).join(), "Summary,Transactions,Categories", "sheets");
  const tx = wb.getWorksheet("Transactions");
  const dates = tx.getSheetValues().slice(2).map((r) => r[1].toISOString().slice(0, 10));
  eq(dates.join(), "2026-03-01,2026-03-05,2026-03-20,2026-04-02,2026-04-10", "sorted by date across files");
  eq(tx.getCell("F3").value, "Food", "Swiggy categorised");
  eq(tx.getCell("F5").value, "Food", "Zomato categorised");
  eq(tx.getCell("G2").value, "march", "source named");
  const sum = wb.getWorksheet("Summary");
  eq(sum.getCell("A2").value, "march", "March first, though April came first");
  ok(/^Every statement adds up/.test(sum.getCell("B5").value), sum.getCell("B5").value);
  // A statement missing between them.
  const [gap] = await statementsToExcel([await readStatementFile(await march()), await readStatementFile(await april(1400))], {});
  eq(gap.note, "stmts:2:1:0:0", "a gap is found");
  // The same statement twice: its lines are kept once.
  const [twice] = await statementsToExcel([await readStatementFile(await march()), { ...(await readStatementFile(await march())), stem: "march-copy" }], {});
  ok(/:3$/.test(twice.note), twice.note);
});

console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);
