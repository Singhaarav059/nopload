"use client";

// The OCR language picker: a searchable list of every language, of which
// up to `max` can be ticked. The value is the ticked codes joined with "+".
// The choice is remembered on this device for the next document: with
// `restore` (the workspace), a fresh picker starts from it. A workflow step
// keeps the language it was saved with.
//
// Each language shows its download size, or a tick when it's already on this
// device, and what the ticked ones still need is given under the list, with a
// way to keep them for offline use (src/lib/ocr-packs.ts). With `accurate`
// (OCR's high-accuracy engine, which reads without Tesseract's models), that
// is the engine's download instead.

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { useI18n } from "../I18n";
import { ocrLangName, ocrLangs, rememberedOcrLang, rememberOcrLang } from "@/lib/ocr-langs";
import { downloadSize, keepOcr, keptOcr, packBytes, PADDLE_BYTES, type Kept } from "@/lib/ocr-packs";

export function LangPicker({
  id, choices, max, value, fallback, restore = false, accurate = false, onChange,
}: { id: string; choices: string[]; max: number; value: string; fallback: string; restore?: boolean; accurate?: boolean; onChange: (v: string) => void }) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState("");
  const picked = ocrLangs(value, choices);
  // What's on this device, once storage has been read (never on the server).
  const [kept, setKept] = useState<Kept | null>(null);
  // Keeping the ticked languages: the share downloaded so far, in percent.
  const [keeping, setKeeping] = useState<number | null>(null);
  const [keepFailed, setKeepFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void keptOcr().then((k) => live && setKept(k));
    return () => {
      live = false;
    };
  }, []);

  // Names in the page's language and in their own, sorted for this language.
  const langs = useMemo(() => {
    const collator = new Intl.Collator(locale);
    return choices
      .map((code) => {
        const { name, native, tag, variant } = ocrLangName(code, locale);
        const label = variant ? t(`ocr.variant.${variant}`, { lang: name }) : name;
        return { code, tag, label, native: native !== name ? native : "" };
      })
      .sort((a, b) => collator.compare(a.label, b.label));
  }, [choices, locale, t]);
  const byCode = useMemo(() => new Map(langs.map((l) => [l.code, l])), [langs]);

  // A fresh document starts from the last choice.
  const restored = useRef(false);
  useEffect(() => {
    if (!restore || restored.current) return;
    restored.current = true;
    const saved = rememberedOcrLang();
    if (saved && value === fallback) {
      const v = ocrLangs(saved, choices).join("+");
      if (v !== value) onChange(v);
    }
  }, [choices, fallback, onChange, restore, value]);

  const set = (codes: string[]) => {
    const v = codes.join("+");
    rememberOcrLang(v);
    onChange(v);
  };
  const toggle = (code: string) =>
    set(picked.includes(code) ? picked.filter((c) => c !== code) : [...picked, code]);

  const q = query.trim().toLocaleLowerCase(locale);
  const shown = q
    ? langs.filter((l) => l.label.toLocaleLowerCase(locale).includes(q) || l.native.toLocaleLowerCase().includes(q) || l.code.startsWith(q))
    : langs;
  const full = picked.length >= max;
  const has = (code: string) => !!kept?.packs.has(code);
  // Still to download for what's ticked.
  const left = accurate ? (kept?.paddle ? 0 : PADDLE_BYTES) : picked.reduce((s, c) => s + (has(c) ? 0 : packBytes(c)), 0);
  const keep = async () => {
    if (keeping !== null) return;
    setKeeping(0);
    setKeepFailed(false);
    try {
      await keepOcr(picked, accurate, (d, n) => setKeeping(n ? Math.min(100, Math.floor((d / n) * 100)) : 100));
    } catch {
      setKeepFailed(true);
    }
    setKeeping(null);
    setKept(await keptOcr());
  };

  return (
    <div>
      <ul className="mb-2 flex flex-wrap gap-1.5" aria-live="polite">
        {picked.map((code) => (
          <li key={code} className="inline-flex items-center gap-1 rounded-full border border-brand bg-[color-mix(in_oklab,var(--brand)_8%,var(--surface))] py-0.5 ps-3 pe-1 text-[13px] text-ink">
            {byCode.get(code)?.label ?? code}
            {picked.length > 1 && (
              <button
                type="button"
                className="grid h-7 w-7 place-items-center rounded-full text-muted hover:text-ink"
                aria-label={t("ocr.remove", { lang: byCode.get(code)?.label ?? code })}
                onClick={() => toggle(code)}
              >
                <X size={14} />
              </button>
            )}
          </li>
        ))}
      </ul>
      <input
        id={id}
        type="search"
        className="field"
        placeholder={t("ocr.search")}
        value={query}
        autoComplete="off"
        onChange={(e) => setQuery(e.target.value)}
      />
      <div role="group" aria-labelledby={`${id}-label`} className="mt-1.5 max-h-56 overflow-y-auto rounded-lg border border-line">
        {shown.map((l) => {
          const on = picked.includes(l.code);
          // The last language can't be unticked: OCR needs one.
          const disabled = on ? picked.length === 1 : full;
          return (
            <label
              key={l.code}
              className={`flex items-baseline gap-2 px-3 py-2 text-[14px] ${disabled && !on ? "text-muted" : "cursor-pointer text-ink-2 hover:bg-[color-mix(in_oklab,var(--ink)_4%,transparent)]"}`}
            >
              <input type="checkbox" className="translate-y-0.5 accent-[var(--brand)]" checked={on} disabled={disabled} onChange={() => toggle(l.code)} />
              <span className={on ? "font-medium text-ink" : undefined}>{l.label}</span>
              {l.native && <span lang={l.tag} className="min-w-0 truncate text-[13px] text-muted">{l.native}</span>}
              <span className="tabular ms-auto shrink-0 ps-1 text-[12px] text-muted">
                {has(l.code) ? (
                  <Check size={14} className="inline text-brand" role="img" aria-label={t("ocr.kept")}><title>{t("ocr.kept")}</title></Check>
                ) : downloadSize(packBytes(l.code), locale)}
              </span>
            </label>
          );
        })}
        {!shown.length && <p className="px-3 py-2 text-[14px] text-muted">{t("ocr.none")}</p>}
      </div>
      <p className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] text-muted">
        <span className="tabular">
          {keeping !== null ? t("ocr.keeping", { pct: keeping })
            : left ? t(accurate ? "ocr.sizeAccurate" : "ocr.size", { size: downloadSize(left, locale) })
            : t("ocr.ready")}
        </span>
        {kept?.canKeep && left > 0 && keeping === null && (
          <button type="button" className="font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink [@media(pointer:coarse)]:min-h-11" onClick={() => void keep()}>
            {t("ocr.keep")}
          </button>
        )}
      </p>
      {keepFailed && <p role="alert" className="mt-1 text-[13px] text-ink-2">{t("ocr.keepFailed")}</p>}
      <p className="mt-1.5 text-[13px] text-muted">{t("ocr.limit", { n: max })}</p>
    </div>
  );
}
