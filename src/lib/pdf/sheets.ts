// Tables as data, for PDF to Excel's "Tables" mode: the tables found on each
// page (tables.ts), joined where one runs on to the next page, and checked:
// rows that say they're a total must add up, and a statement's running
// balance must follow from its money in and out. Nothing here touches a
// file; pdfToExcel writes what it returns.

// One table: rows of cell texts, the first the header when it reads like one.
export type DataTable = { pages: number[]; rows: string[][] };

// A check on one cell: what the row says, what the rows above add up to.
export type Check = { table: number; row: number; col: number; kind: "total" | "balance" | "statement"; stated: number; computed: number; ok: boolean };

const TOTAL = /^(grand\s*)?(sub[-\s]?)?totals?\b|\b(sum|summe|gesamt|zwischensumme|totale?|totaal|somme|suma|итого|всего|toplam|jumlah|合計|合计|总计|小計|小计|कुल|योग|المجموع|الإجمالي|tổng|รวม|합계|razem|celkem|yhteensä|i alt|totalt|σύνολο)\b/iu;
const BALANCE = /\b(balance|saldo|solde|bilanz|остаток|bakiye|शेष|余额|残高|잔액)\b/iu;
const DEBIT = /\b(debits?|withdrawals?|dr|paid out|money out|débit|soll|abbuchung|списание|ऋण|निकासी|支出|出金|출금)\b/iu;
const CREDIT = /\b(credits?|deposits?|cr|paid in|money in|crédit|haben|gutschrift|зачисление|जमा|收入|入金|입금)\b/iu;

// A cell's number: 1,234.56 / 1.234,56 / (12.00) / -12 / 12.00 CR / 5% / ₹ 1,20,000.
export function cellNumber(text: string): number | null {
  let t = text.replace(/[\s  ]/g, "");
  if (!t) return null;
  // 01.03.2026 is a date, not a number with stray dots.
  if (/^\d{1,2}[./-]\d{1,2}[./-](\d{2}|\d{4})$/.test(t)) return null;
  let neg = false;
  const dr = /(?:dr|cr)\.?$/i.exec(t);
  if (dr) {
    neg = /^dr/i.test(dr[0]);
    t = t.slice(0, dr.index);
  }
  if (!/^[-+−(]?[$€£¥₹]?(\d[\d,.']*)%?\)?-?$/.test(t)) return null;
  if (/^[-−(]/.test(t) || /-$/.test(t)) neg = !neg;
  let core = t.replace(/[^\d.,']/g, "").replace(/'/g, "");
  const lastDot = core.lastIndexOf("."), lastComma = core.lastIndexOf(",");
  // A comma followed by one or two digits at the end is the decimal mark (1.234,56); otherwise commas group thousands.
  if (lastComma > lastDot && /,\d{1,2}$/.test(core)) core = core.replace(/\./g, "").replace(",", ".");
  else core = core.replace(/,/g, "");
  if ((core.match(/\./g) ?? []).length > 1) core = core.replace(/\.(?=.*\.)/g, "");
  const n = Number(core);
  if (!Number.isFinite(n) || core === "") return null;
  const v = t.includes("%") ? n / 100 : n;
  return neg ? -v : v;
}

const blank = (r: string[]) => r.every((c) => !c.trim());
const mostlyText = (r: string[]) => r.filter((c) => c.trim()).every((c) => cellNumber(c) === null);
const same = (a: string[], b: string[]) => a.length === b.length && a.every((c, i) => c.trim().toLowerCase() === (b[i] ?? "").trim().toLowerCase());

// Tables in page order → joined: a table that starts a page continues the
// last one of the page before when it has as many columns, its repeated
// header row dropped.
export function joinTables(perPage: { page: number; rows: string[][]; first: boolean; last: boolean }[]): DataTable[] {
  const out: (DataTable & { lastPage: number; endsPage: boolean })[] = [];
  for (const t of perPage) {
    const rows = t.rows.filter((r) => !blank(r));
    if (!rows.length) continue;
    const prev = out[out.length - 1];
    const width = rows[0].length;
    if (prev && t.first && prev.endsPage && prev.lastPage === t.page - 1 && prev.rows[0].length === width) {
      const body = same(rows[0], prev.rows[0]) ? rows.slice(1) : rows;
      prev.rows.push(...body);
      prev.pages.push(t.page);
      prev.lastPage = t.page;
      prev.endsPage = t.last;
      continue;
    }
    out.push({ pages: [t.page], rows, lastPage: t.page, endsPage: t.last });
  }
  return out.map(({ pages, rows }) => ({ pages, rows }));
}

// Columns that hold numbers: at least half their filled body cells are (a
// statement's credit column may have only one).
function numericCols(rows: string[][]) {
  const width = Math.max(...rows.map((r) => r.length));
  const body = rows.slice(mostlyText(rows[0]) ? 1 : 0);
  return Array.from({ length: width }, (_, c) => {
    const filled = body.map((r) => r[c] ?? "").filter((v) => v.trim());
    return filled.length >= 1 && filled.filter((v) => cellNumber(v) !== null).length * 2 >= filled.length;
  });
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.005 + Math.abs(b) * 1e-9;

// Totals: each number in a "total" row against the numbers above it, back to
// the last total (a subtotal), or back to the top (a grand total, which may
// also be the sum of the subtotals).
// Balances: in a table with a balance column and money in and out (or one
// signed amount), each balance against the one before it.
export function checkTable(rows: string[][], table: number): Check[] {
  if (rows.length < 3) return [];
  const header = mostlyText(rows[0]) ? rows[0] : null;
  const nums = numericCols(rows);
  const out: Check[] = [];
  const isTotal = (r: string[]) => r.some((c, k) => !nums[k] && TOTAL.test(c.trim()));
  let since = header ? 1 : 0;
  const subtotals: number[] = [];
  for (let i = since; i < rows.length; i++) {
    if (!isTotal(rows[i])) continue;
    for (let c = 0; c < nums.length; c++) {
      if (!nums[c]) continue;
      const stated = cellNumber(rows[i][c] ?? "");
      if (stated === null) continue;
      const part = rows.slice(since, i).filter((r) => !isTotal(r)).map((r) => cellNumber(r[c] ?? "")).filter((v): v is number => v !== null);
      // Right after a subtotal (a grand total), only the whole column or the subtotals can be what it adds.
      if (!part.length && !subtotals.length) continue;
      const sum = part.reduce((a, b) => a + b, 0);
      const all = rows.slice(header ? 1 : 0, i).filter((r) => !isTotal(r)).map((r) => cellNumber(r[c] ?? "") ?? 0).reduce((a, b) => a + b, 0);
      const subs = subtotals.length ? rows.filter((_, k) => subtotals.includes(k)).map((r) => cellNumber(r[c] ?? "") ?? 0).reduce((a, b) => a + b, 0) : NaN;
      const ok = (part.length > 0 && near(stated, sum)) || near(stated, all) || near(stated, subs);
      out.push({ table, row: i, col: c, kind: "total", stated, computed: ok ? stated : part.length ? sum : all, ok });
    }
    subtotals.push(i);
    since = i + 1;
  }
  if (header) {
    const find = (re: RegExp) => header.findIndex((h, k) => nums[k] && re.test(h));
    const bal = find(BALANCE);
    const debit = find(DEBIT), credit = find(CREDIT);
    const amount = header.findIndex((h, k) => nums[k] && k !== bal && /\b(amount|betrag|montant|importe|сумма|राशि|金额|金額)\b/iu.test(h));
    if (bal >= 0 && ((debit >= 0 && credit >= 0) || amount >= 0)) {
      const move = (r: string[]) => amount >= 0 ? cellNumber(r[amount] ?? "") ?? 0
        : (cellNumber(r[credit] ?? "") ?? 0) - Math.abs(cellNumber(r[debit] ?? "") ?? 0);
      const lines = rows.map((r, i) => ({ r, i, b: cellNumber(r[bal] ?? "") })).filter((x) => x.i > 0 && x.b !== null && !isTotal(x.r));
      // Oldest first, each balance is the one above plus its row's movement;
      // newest first, the one below plus the row above's. Whichever fits more.
      const down = lines.slice(1).map((x, k) => ({ x, expected: lines[k].b! + move(x.r) }));
      const up = lines.slice(0, -1).map((x, k) => ({ x, expected: lines[k + 1].b! + move(x.r) }));
      const fits = (list: typeof down) => list.filter((c) => near(c.x.b!, c.expected)).length;
      for (const { x, expected } of fits(up) > fits(down) ? up : down) {
        out.push({ table, row: x.i, col: bal, kind: "balance", stated: x.b!, computed: expected, ok: near(x.b!, expected) });
      }
    }
  }
  return out;
}

// ── Statements
// A bank or card statement read as one list of transactions: rows a long
// narration wrapped onto put back into their transaction, dates as dates, and
// the whole checked: the opening balance plus money in, less money out, must
// come to the closing balance (and to the ones printed on the statement).

const DATE_HEAD = /\b(date|datum|fecha|data|дата|tarih|tanggal|ngày|तारीख|दिनांक|日付|日期|날짜)\b/iu;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const month = (s: string) => {
  const k = MONTHS.indexOf(s.slice(0, 3).toLowerCase());
  return k >= 0 && /^[a-z]{3,9}\.?$/i.test(s) ? k + 1 : 0;
};
const year = (y: string) => (y.length === 2 ? (Number(y) < 70 ? 2000 : 1900) + Number(y) : Number(y));

// A date's parts as printed. Numbers only (03/04/2026) leave day and month to
// the column: whichever reading every date in it allows.
type DateParts = { a: number; b: number; y: number; named: boolean };
export function dateParts(text: string): DateParts | null {
  const t = text.trim().replace(/\s+/g, " ");
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
  if (m) return { a: +m[1], b: +m[2], y: year(m[3]), named: false };
  m = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(t);
  if (m) return { a: +m[3], b: +m[2], y: +m[1], named: true };
  m = /^(\d{1,2})[ ./-]?([a-z]{3,9}\.?)[ ./,-]*(\d{2}|\d{4})$/i.exec(t);
  if (m && month(m[2])) return { a: +m[1], b: month(m[2]), y: year(m[3]), named: true };
  m = /^([a-z]{3,9}\.?) (\d{1,2}),? (\d{4})$/i.exec(t);
  if (m && month(m[1])) return { a: +m[2], b: month(m[1]), y: +m[3], named: true };
  return null;
}
const valid = (y: number, mo: number, d: number) => mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
// Day first unless a date in the column only reads month first (12/31/2026).
export function readDates(texts: string[]): { dates: (Date | null)[]; dayFirst: boolean } {
  const parts = texts.map(dateParts);
  const numeric = parts.filter((p): p is DateParts => !!p && !p.named);
  const dayFirst = !(numeric.some((p) => p.b > 12) && numeric.every((p) => p.a <= 12));
  const dates = parts.map((p) => {
    if (!p) return null;
    const [d, mo] = p.named || dayFirst ? [p.a, p.b] : [p.b, p.a];
    return valid(p.y, mo, d) ? new Date(Date.UTC(p.y, mo - 1, d)) : null;
  });
  return { dates, dayFirst };
}

export type StatementCols = { date: number; dates: number[]; balance: number; debit: number; credit: number; amount: number };
export type Statement = {
  rows: string[][]; // the header, then one row per transaction
  dates: (Date | null)[][]; // per row, per date column (index into cols.dates)
  cols: StatementCols;
  newestFirst: boolean;
  tx: number[]; // the rows that are transactions (not totals), as indices into rows
  summary: {
    from: Date | null; to: Date | null; count: number;
    opening: number; moneyIn: number; moneyOut: number; closing: number; computed: number; ok: boolean;
    statedOpening: number | null; statedClosing: number | null;
  };
};

// The balance printed beside a label anywhere on the statement: "Opening balance: 1,000.00 Cr".
export function statedBalance(lines: string[], which: "opening" | "closing"): number | null {
  const label = which === "opening"
    ? /\b(opening|brought forward|b\/f|previous|starting|beginning)\s*(balance|bal\.?)?/i
    : /\b(closing|carried forward|c\/f|ending|new|available)\s*(balance|bal\.?)/i;
  for (const line of lines) {
    const m = label.exec(line);
    if (!m) continue;
    const after = line.slice(m.index + m[0].length).replace(/^[\s:=-]+/, "");
    const num = /^[-−(]?[$€£¥₹]?\s?\d[\d,.' ]*\)?(\s?(cr|dr)\.?)?/i.exec(after);
    const v = num ? cellNumber(num[0]) : null;
    if (v !== null) return v;
  }
  return null;
}

export function readStatement(rows: string[][], context: string[] = []): Statement | null {
  if (rows.length < 3 || !mostlyText(rows[0])) return null;
  const header = rows[0];
  const width = Math.max(...rows.map((r) => r.length));
  const nums = numericCols(rows);
  const body = rows.slice(1);
  const dateLike = (k: number) => {
    const filled = body.map((r) => r[k] ?? "").filter((v) => v.trim());
    return filled.length > 0 && filled.filter((v) => dateParts(v)).length * 10 >= filled.length * 6;
  };
  // Every column of dates becomes dates; the transaction date is the first one headed as a date.
  const dateCols = Array.from({ length: width }, (_, k) => k).filter((k) => !nums[k] && dateLike(k));
  if (!dateCols.length) return null;
  const head = dateCols.find((k) => DATE_HEAD.test(header[k] ?? ""));
  if (head !== undefined) dateCols.unshift(...dateCols.splice(dateCols.indexOf(head), 1));
  const find = (re: RegExp) => header.findIndex((h, k) => nums[k] && re.test(h));
  const balance = find(BALANCE), debit = find(DEBIT), credit = find(CREDIT);
  const amount = header.findIndex((h, k) => nums[k] && k !== balance && /\b(amount|betrag|montant|importe|сумма|राशि|金额|金額)\b/iu.test(h));
  if (balance < 0 || !((debit >= 0 && credit >= 0) || amount >= 0)) return null;
  const moneyCols = [debit, credit, amount, balance].filter((k) => k >= 0);
  const isTotal = (r: string[]) => r.some((c, k) => !nums[k] && TOTAL.test(c.trim()));
  // A row with no date and no amount continues the transaction above it.
  const out: string[][] = [header.slice()];
  for (const r of body) {
    const prev = out[out.length - 1];
    const cont = out.length > 1 && !(r[dateCols[0]] ?? "").trim() && moneyCols.every((k) => cellNumber(r[k] ?? "") === null) && !isTotal(r) && !isTotal(prev);
    if (!cont) {
      out.push(Array.from({ length: width }, (_, k) => r[k] ?? ""));
      continue;
    }
    r.forEach((c, k) => c.trim() && (prev[k] = prev[k].trim() ? `${prev[k].trim()} ${c.trim()}` : c.trim()));
  }
  const tx = out.slice(1).filter((r) => !isTotal(r));
  const move = (r: string[]) => amount >= 0 ? cellNumber(r[amount] ?? "") ?? 0
    : (cellNumber(r[credit] ?? "") ?? 0) - Math.abs(cellNumber(r[debit] ?? "") ?? 0);
  const lines = tx.filter((r) => cellNumber(r[balance] ?? "") !== null);
  if (lines.length < 2) return null;
  const bal = (r: string[]) => cellNumber(r[balance] ?? "")!;
  const fits = (up: boolean) => lines.slice(1).filter((r, k) => near(up ? bal(lines[k]) : bal(r), up ? bal(r) + move(lines[k]) : bal(lines[k]) + move(r))).length;
  const newestFirst = fits(true) > fits(false);
  const ordered = newestFirst ? [...lines].reverse() : lines;
  const opening = bal(ordered[0]) - move(ordered[0]);
  const closing = bal(ordered[ordered.length - 1]);
  let moneyIn = 0, moneyOut = 0, count = 0;
  for (const r of tx) {
    const m = move(r);
    if (m > 0) moneyIn += m;
    else moneyOut -= m;
    if (m) count++;
  }
  const round = (v: number) => Math.round(v * 100) / 100;
  const computed = round(opening + moneyIn - moneyOut);
  const dateTexts = dateCols.map((k) => readDates(out.map((r, i) => (i ? r[k] ?? "" : ""))));
  const dates = out.map((_, i) => dateCols.map((_, j) => dateTexts[j].dates[i]));
  const when = dates.map((d) => d[0]).filter((d): d is Date => !!d).map((d) => d.getTime());
  const all = [...context, ...out.map((r) => r.join(" "))];
  const statedOpening = statedBalance(all, "opening"), statedClosing = statedBalance(all, "closing");
  const ok = near(computed, closing) && (statedOpening === null || near(statedOpening, opening)) && (statedClosing === null || near(statedClosing, closing));
  return {
    rows: out, dates, newestFirst, tx: out.flatMap((r, i) => (i && !isTotal(r) ? [i] : [])),
    cols: { date: dateCols[0], dates: dateCols, balance, debit, credit, amount },
    summary: {
      from: when.length ? new Date(Math.min(...when)) : null, to: when.length ? new Date(Math.max(...when)) : null, count,
      opening: round(opening), moneyIn: round(moneyIn), moneyOut: round(moneyOut), closing: round(closing), computed, ok, statedOpening, statedClosing,
    },
  };
}

// ── Many statements in one go
// Payee rules, typed one per line: "swiggy, zomato = Food" or "rent: Housing".
export type Rule = { words: string[]; category: string };
export function parseRules(text: string): Rule[] {
  const rules: Rule[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^(.+?)\s*(?:=>|->|=|:|>)\s*(.+)$/.exec(line.trim());
    if (!m) continue;
    const words = m[1].split(/[,;|]/).map((w) => w.trim().toLowerCase()).filter(Boolean);
    if (words.length && m[2].trim()) rules.push({ words, category: m[2].trim() });
  }
  return rules;
}
// The first rule with a word found in the narration wins; none matching is left blank.
export function categoryOf(text: string, rules: Rule[]): string {
  const low = text.toLowerCase();
  return rules.find((r) => r.words.some((w) => low.includes(w)))?.category ?? "";
}

export type Tx = { date: Date | null; text: string; moneyIn: number; moneyOut: number; balance: number | null; source: string };
// A statement's transactions in the one shape every statement shares, oldest first.
export function transactionsOf(st: Statement, source: string): Tx[] {
  const { cols } = st;
  const skip = new Set([cols.debit, cols.credit, cols.amount, cols.balance, ...cols.dates].filter((k) => k >= 0));
  const list = st.tx.map((i): Tx => {
    const r = st.rows[i];
    const c = (k: number) => (k >= 0 ? cellNumber(r[k] ?? "") : null);
    const amt = c(cols.amount);
    return {
      date: st.dates[i][0] ?? null,
      text: r.filter((_, k) => !skip.has(k)).map((x) => x.trim()).filter(Boolean).join(" "),
      moneyIn: amt !== null ? Math.max(amt, 0) : Math.max(c(cols.credit) ?? 0, 0),
      moneyOut: amt !== null ? Math.max(-amt, 0) : Math.abs(c(cols.debit) ?? 0),
      balance: c(cols.balance),
      source,
    };
  });
  return st.newestFirst ? list.reverse() : list;
}

export type Link = { from: string; to: string; closing: number; opening: number; ok: boolean; overlap: boolean };
export type Stated = { source: string; summary: Statement["summary"] };
// The statements in date order, and for each neighbouring pair whether the first one's
// closing balance is the second one's opening balance (a gap means a statement is missing).
export function chainStatements<T extends Stated>(items: T[]): { order: T[]; links: Link[] } {
  const at = (s: T) => s.summary.from?.getTime() ?? Infinity;
  const order = [...items].sort((a, b) => at(a) - at(b) || (a.summary.to?.getTime() ?? Infinity) - (b.summary.to?.getTime() ?? Infinity));
  const links = order.slice(1).map((next, k): Link => {
    const prev = order[k];
    return {
      from: prev.source, to: next.source, closing: prev.summary.closing, opening: next.summary.opening,
      ok: near(prev.summary.closing, next.summary.opening),
      overlap: !!(prev.summary.to && next.summary.from && next.summary.from <= prev.summary.to),
    };
  });
  return { order, links };
}

// All transactions by date (the order within a day is kept). A line two statements both
// carry, because their periods overlap, is kept once.
export function mergeTransactions(perStatement: Tx[][]): { rows: Tx[]; duplicates: number } {
  const seen = new Map<string, string>();
  let duplicates = 0;
  const all: { tx: Tx; n: number }[] = [];
  perStatement.flat().forEach((tx, n) => {
    const key = [tx.date?.getTime() ?? "", tx.text, tx.moneyIn, tx.moneyOut, tx.balance ?? ""].join("|");
    const owner = seen.get(key);
    if (owner !== undefined && owner !== tx.source) {
      duplicates++;
      return;
    }
    seen.set(key, tx.source);
    all.push({ tx, n });
  });
  all.sort((a, b) => (a.tx.date?.getTime() ?? Infinity) - (b.tx.date?.getTime() ?? Infinity) || a.n - b.n);
  return { rows: all.map((x) => x.tx), duplicates };
}
