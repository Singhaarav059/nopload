"use client";

import { useI18n } from "../I18n";
import type { WordReport } from "@/lib/pdf/wordfidelity";

// PDF to Word: how much of the PDF the Word file kept, checked by reading the
// DOCX back (src/lib/pdf/wordfidelity.ts), and what the optional page re-render
// made of it. A batch shows its weakest file.
export function WordFidelity({ reports }: { reports: WordReport[] }) {
  const { t } = useI18n();
  const r = reports.reduce((a, b) => (b.score < a.score ? b : a));
  const f = r.fonts;
  const fontsTotal = f.embedded.length + f.system.length + f.other.length;
  const tone = r.score >= 85 ? "text-success" : r.score >= 60 ? "text-ink" : "text-danger";
  return (
    <section data-word-fidelity data-score={r.score} className="mx-auto mt-6 flex max-w-[560px] items-center gap-4 rounded-xl border border-line bg-surface p-4 text-start text-[14px]">
      <p className={`text-[34px] font-semibold leading-none tabular ${tone}`} aria-label={t("wfid.score", { n: r.score })}>{r.score}%</p>
      <div className="min-w-0">
        <h3 className="text-[15px] font-medium">{t(reports.length > 1 ? "wfid.titleLowest" : "wfid.title")}</h3>
        <ul className="mt-1 space-y-0.5 text-ink-2">
          <li>{t("wfid.words", { n: r.text })}</li>
          {fontsTotal > 0 && <li>{t("wfid.fonts", { kept: f.embedded.length, system: f.system.length, other: f.other.length })}</li>}
          {(r.pictures[0] > 0 || r.pictures[1] > 0) && <li>{t("wfid.pictures", { a: r.pictures[0], b: r.pictures[1] })}</li>}
          {(r.tables[0] > 0 || r.tables[1] > 0) && <li>{t("wfid.tables", { a: r.tables[0], b: r.tables[1] })}</li>}
          {r.rerender === "unavailable" && <li className="text-muted">{t("wfid.noRerender")}</li>}
          {typeof r.rerender === "object" && <li>{t("wfid.rerender", { n: r.rerender.score, a: r.rerender.pages[0], b: r.rerender.pages[1] })}</li>}
        </ul>
      </div>
    </section>
  );
}
