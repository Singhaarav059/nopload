"use client";

import { useI18n } from "../I18n";
import type { TablePreview as Preview } from "@/lib/pdf/common";

// A spreadsheet result's first rows, before it's downloaded: what was read
// from the PDF, with the cells the totals check passed (green) or failed (red).
export function TablePreview({ table }: { table: Preview }) {
  const { t } = useI18n();
  const mark = new Map(table.marks.map((m) => [`${m.r}:${m.c}`, m.ok]));
  const more = table.total > table.rows.length;
  return (
    <figure data-table-preview className="mx-auto mt-6 max-w-full text-start">
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="tabular w-full border-collapse text-[12.5px]">
          <tbody>
            {table.rows.map((row, r) => (
              <tr key={r} className={r ? "border-t border-line" : undefined}>
                {row.map((cell, c) => {
                  const ok = mark.get(`${r}:${c}`);
                  const num = r > 0 && /^[-−(]?[\d.,\s]+\)?$/.test(cell.trim());
                  return (
                    <td key={c} data-mark={ok === undefined ? undefined : ok ? "ok" : "bad"}
                      className={`max-w-[16rem] truncate whitespace-nowrap px-3 py-1.5 ${num ? "text-end" : ""} ${ok === true ? "bg-[oklch(0.75_0.12_150/0.18)]" : ok === false ? "bg-[oklch(0.65_0.18_25/0.22)] font-medium" : ""}`}
                      title={cell.length > 30 ? cell : undefined}>
                      {cell}
                    </td>
                  );
                })}
              </tr>
            ))}
            {more && (
              <tr className="border-t border-line text-muted"><td colSpan={table.rows[0]?.length ?? 1} className="px-3 py-1.5">…</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <figcaption className="mt-2 text-center text-[13px] text-muted tabular">{t("res.tableRows", { sheet: table.sheet, n: table.total })}</figcaption>
    </figure>
  );
}
