// PDF to Excel: the report's table in a sheet per page, or all in one sheet.
import { must } from "./lib.mjs";

const table = (r) => must(/North/.test(r.text) && /2,?210/.test(r.text), `text: ${r.text?.slice(0, 80)}`);
const spec = {
  slug: "pdf-to-excel",
  files: ["report.pdf"],
  variants: {
    defaults: {
      check: async (r, h) => {
        must(r.type === "xlsx" && r.sheets === 3, `${r.type} ${r.sheets} sheets, expected 3`);
        table(r);
        const shown = await h.page.locator("[data-table-preview] table").innerText();
        must(/North/.test(shown), `preview: ${shown.slice(0, 80)}`);
      },
    },
    "one sheet": {
      set: (h) => h.radio("sheetPer", 1),
      check: (r) => {
        must(r.type === "xlsx" && r.sheets === 1, `${r.type} ${r.sheets} sheets, expected 1`);
        table(r);
      },
    },
    // A two-page statement: one Transactions sheet, the wrapped narration joined, a Summary
    // that adds up to the printed closing balance, and the result says so in numbers.
    statement: {
      files: ["statement.pdf"],
      // A list when its labels are long (English), cards otherwise (Japanese): the third choice either way.
      set: async (h) => {
        const list = h.page.locator('main select[id$="-excelMode"]');
        if (await list.count()) await list.first().selectOption("statement");
        else await h.page.locator("main aside.card button").nth(2).click();
      },
      check: async (r, h) => {
        must(r.type === "xlsx" && r.sheets === 3, `${r.type} ${r.sheets} sheets, expected Summary, Transactions, Checks`);
        must(/UPI\/604211\/Grocer Mart Pvt Ltd/.test(r.text), `narration not joined: ${r.text?.slice(0, 120)}`);
        const line = h.page.locator("[data-statement]");
        must((await line.getAttribute("data-statement")) === "ok", `result: ${await line.innerText().catch(() => "none")}`);
        const said = await line.innerText();
        // Amounts as the language writes them (10,000.00, 10.000,00, ١٠٬٠٠٠٫٠٠): compared by their digits.
        const digits = said.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/(?<=\d)[^\d\s](?=\d)/g, "");
        must(["1000000", "5212140", "2156050", "4056090"].every((n) => digits.includes(n)), said);
        // Before download: the Transactions sheet's first rows, the checked balances marked, none failed.
        const preview = h.page.locator("[data-table-preview]");
        const cap = await preview.locator("figcaption").innerText();
        must(/^Transactions · /.test(cap), `preview caption: ${cap}`);
        must(/Grocer Mart/.test(await preview.locator("table").innerText()), "preview has no transactions");
        const ok = await preview.locator("td[data-mark=ok]").count(), bad = await preview.locator("td[data-mark=bad]").count();
        must(ok > 0 && bad === 0, `preview marks: ${ok} ok, ${bad} bad`);
        return `${said} · preview ${cap}, ${ok} cells marked`;
      },
    },
  },
};
export default spec;
