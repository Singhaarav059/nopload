"use client";

import { ChevronDown, ChevronUp, Pencil, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useI18n } from "../I18n";

// Read-only search of the current PDF.js document, not an edit operation.
// Closing or changing the document cancels indexing between pages. Typing
// searches the index without restarting the PDF reader. PDF.js text fragments
// are separated conservatively, so visually adjacent styled fragments are
// not guaranteed to match as a single word. Search does not OCR image scans.
const searchable = (s: string) => s.normalize("NFKC").replace(/\s+/gu, " ").trim();

export function Find({ doc, go, close, editAction }: { doc: PDFDocumentProxy; go: (page: number) => void; close: () => void; editAction?: (page: number, query: string, matchCase: boolean, wholeWords: boolean) => (() => void) | null }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState<{ doc: PDFDocumentProxy; pages: string[] | null } | null>(null);
  const [selected, setSelected] = useState(0);
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWords, setWholeWords] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const pages: string[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        if (cancelled) return;
        const content = await page.getTextContent();
        if (cancelled) return;
        pages.push(searchable(content.items.flatMap((item) => "str" in item ? [item.str] : []).join(" ")));
      }
      setIndex({ doc, pages });
    })().catch(() => { if (!cancelled) setIndex({ doc, pages: null }); });
    return () => { cancelled = true; };
  }, [doc]);

  const normalized = searchable(query);
  const term = matchCase ? normalized : normalized.toLowerCase();
  const current = index?.doc === doc ? index : null;
  const hits = useMemo(() => {
    if (!term || !current?.pages) return [];
    const boundary = "[^\\p{L}\\p{M}\\p{N}_]";
    const quoted = term.replace(/[.*+?^$}{()|[\]\\]/g, "\\$&");
    const pattern = wholeWords ? new RegExp("(?:^|" + boundary + ")" + quoted + "(?=$|" + boundary + ")", "u") : null;
    return current.pages.flatMap((text, i) => {
      const candidate = matchCase ? text : text.toLowerCase();
      return (pattern ? pattern.test(candidate) : candidate.includes(term)) ? [i] : [];
    });
  }, [term, current, matchCase, wholeWords]);
  const active = Math.min(selected, hits.length - 1);
  const page = hits[active];
  const edit = page === undefined ? null : editAction?.(page, query, matchCase, wholeWords);
  useEffect(() => { if (page !== undefined) go(page); }, [go, page]);

  const step = (by: number) => {
    if (hits.length) setSelected((active + by + hits.length) % hits.length);
  };

  return (
    <div className="pe2-find" role="search" aria-label={t("viewer.searchPlaceholder")} onKeyDown={(event) => {
      if (event.key === "Escape") { event.stopPropagation(); close(); }
    }}>
      <input autoFocus type="search" aria-label={t("viewer.searchPlaceholder")} placeholder={t("viewer.searchPlaceholder")} value={query}
        onChange={(event) => { setQuery(event.target.value); setSelected(0); }}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); step(event.shiftKey ? -1 : 1); } }} />
      <details className="pe2-find-options">
        <summary>{t("pe2.options")}</summary>
        <div>
          <label><input type="checkbox" checked={matchCase} onChange={(event) => { setMatchCase(event.target.checked); setSelected(0); }} /> {t("ed.redactMatchCase")}</label>
          <label><input type="checkbox" checked={wholeWords} onChange={(event) => { setWholeWords(event.target.checked); setSelected(0); }} /> {t("ed.redactWholeWords")}</label>
        </div>
      </details>
      <span role="status" className="pe2-find-status">
        {term && (current === null ? t("viewer.loading") : current.pages === null ? t("res.error") :
          page === undefined ? t("viewer.noMatches") : t("pe2.page") + " " + (page + 1) + " · " + t("viewer.matches", { n: active + 1, total: hits.length }))}
      </span>
      <button type="button" className="pe2-btn" aria-label={t("viewer.prevMatch")} title={t("viewer.prevMatch")} disabled={!hits.length} onClick={() => step(-1)}><ChevronUp size={17} aria-hidden /></button>
      <button type="button" className="pe2-btn" aria-label={t("viewer.nextMatch")} title={t("viewer.nextMatch")} disabled={!hits.length} onClick={() => step(1)}><ChevronDown size={17} aria-hidden /></button>
      {edit && <button type="button" className="pe2-btn" data-find-edit aria-label={t("ed.editText")} title={t("ed.editText")} onClick={edit}><Pencil size={17} aria-hidden /></button>}
      <button type="button" className="pe2-btn" aria-label={t("pe2.closePanel")} title={t("pe2.closePanel")} onClick={close}><X size={17} aria-hidden /></button>
    </div>
  );
}
