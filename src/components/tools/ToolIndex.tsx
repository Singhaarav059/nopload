"use client";

// The home page's list of every tool: the site itself. PDF is one family
// among twelve (images, data, developer, text, design, files, utilities,
// business, social, security, media), each with its own heading at the top of
// its section. A strip of families says at a glance what is here; one search
// covers all of it. No 3D here: a tool's object appears only while it works.

import { useEffect, useRef, useState, ViewTransition } from "react";
import { ArrowRight, Cloud, Search, X } from "lucide-react";
import { IntentLink } from "@/components/IntentLink";
import { useI18n } from "@/components/I18n";
import { CATEGORIES, TOOLS, byRank, descKey, type CategoryId } from "@/lib/tools";
import { textMatcher, kitMatcher } from "@/lib/kit/search";
import type { Family } from "@/lib/kit/types";
import type { KitMeta } from "@/lib/kit";
import { kui, type KitStrings, type KitUiKey } from "@/lib/kit/i18n";
import type { Locale } from "@/lib/i18n/locales";
// rows a family shows before "all N tools", when nobody is searching
const PREVIEW = 12;

// `kit` and `families` come already in the page's language (lib/kit/i18n.ts), with `kitUi` its
// "@page." wording and `kitAt` the language their pages are in (kitLang: /en in the static build).
type Props = { kit: KitMeta[]; families: Pick<Family, "id" | "slug" | "name" | "blurb">[]; kitUi?: KitStrings; kitAt?: Locale };

export function ToolIndex({ kit, families, kitUi, kitAt = "en" }: Props) {
  const { t, href, locale } = useI18n();
  const w = (k: KitUiKey, v?: Record<string, string | number>) => kui(kitUi, k, v, locale);
  // The kit's words are in this language once it has them; until then they're English.
  const kitLang = kitUi && Object.keys(kitUi).length ? undefined : "en";
  const kitHref = (slug: string) => `/${kitAt}/${slug}`;
  const [q, setQ] = useState("");
  const input = useRef<HTMLInputElement>(null);

  // "/" jumps to the search field unless already typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      e.preventDefault();
      input.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const needle = q.trim().toLowerCase();
  const match = textMatcher(needle);
  const kitMatch = kitMatcher(needle);
  const shows = (id: string) => {
    if (!needle) return true;
    const tool = TOOLS.find((x) => x.id === id)!;
    return match(`${t(`tool.${tool.id}.name`)} ${t(descKey(tool))} ${tool.slug.replace(/-/g, " ")} ${tool.id} ${tool.accept.join(" ")} pdf`);
  };
  const pdfGroups = CATEGORIES.map((c) => ({ id: c.id as CategoryId, tools: byRank(TOOLS.filter((x) => x.category === c.id)) }));
  const pdfShown = pdfGroups.map((g) => g.tools.filter((x) => shows(x.id)).length);
  // the kit's own "PDF extras" sit inside the PDF section
  const pdfExtras = kit.filter((x) => x.family === "pdf" && kitMatch(x));
  const pdfCount = TOOLS.length + kit.filter((x) => x.family === "pdf").length;
  const pdfN = pdfShown.reduce((a, b) => a + b, 0) + pdfExtras.length;

  const others = families.filter((f) => f.id !== "pdf").map((f) => {
    const all = kit.filter((x) => x.family === f.id);
    const hits = all.filter(kitMatch);
    // featured first, so the preview shows each family's best-known tools
    const list = needle ? hits : [...hits.filter((x) => x.featured), ...hits.filter((x) => !x.featured)].slice(0, PREVIEW);
    return { f, total: all.length, n: hits.length, list };
  });
  const total = TOOLS.length + kit.length;
  const none = pdfN === 0 && others.every((o) => o.n === 0);

  return (
    <div id="tools" className="dir">
      <header className="dir-head">
        <div>
          <h2 className="dir-title">{t("nav.allTools")}</h2>
          <p className="dir-sub">{total} · {t("home.privateBadge")}</p>
        </div>
        <label className="dir-search">
          <span className="sr-only">{t("home.searchPlaceholder")}</span>
          <Search size={17} strokeWidth={1.75} aria-hidden className="dir-search-icon" />
          <input ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`${t("home.searchPlaceholder")} (${total})`} className="dir-search-field" />
          {q ? (
            <button type="button" onClick={() => setQ("")} aria-label={t("nav.close")} className="dir-search-clear"><X size={15} aria-hidden /></button>
          ) : (
            <kbd aria-hidden className="dir-kbd">/</kbd>
          )}
        </label>
      </header>

      <nav aria-label={t("nav.allTools")} className="dir-jump" lang={kitLang}>
        <a href="#family-pdf" data-empty={pdfN === 0 ? "" : undefined}>PDF <span>{needle ? pdfN : pdfCount}</span></a>
        {others.map((o) => (
          <a key={o.f.id} href={`#family-${o.f.id}`} data-empty={o.n === 0 ? "" : undefined}>{o.f.name} <span>{needle ? o.n : o.total}</span></a>
        ))}
      </nav>

      {none && <p className="index-none" role="status">{t("home.noResults")}</p>}

      {/* PDF: every tool, in its six groups */}
      <section id="family-pdf" aria-labelledby="family-pdf-title" className="dir-pdf" hidden={pdfN === 0}>
        <h3 id="family-pdf-title" className="dir-fam-title">PDF <span>{pdfCount}</span></h3>
        <div className="dir-pdf-cols">
          {pdfGroups.map((g, gi) => (
            <div key={g.id} id={`family-${g.id}`} className="dir-col" hidden={pdfShown[gi] === 0}>
              <h4 className="dir-col-title">{t(`cat.${g.id}`)}</h4>
              <ul>
                {g.tools.map((tool) => (
                  <li key={tool.id} hidden={!shows(tool.id)}>
                    <IntentLink href={href(`/${tool.slug}`)} data-tool={tool.id} className="dir-link">
                      <ViewTransition name={`tool-${tool.id}`} share="morph" default="none">
                        <span>{t(`tool.${tool.id}.name`)}</span>
                      </ViewTransition>
                      {(tool.ai || tool.runtime === "server") && <Cloud size={12} aria-label={tool.ai ? t("home.aiBadge") : t("home.serverBadge")} className="dir-cloud" />}
                    </IntentLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {pdfExtras.length > 0 && (
            <div className="dir-col" lang={kitLang}>
              <h4 className="dir-col-title">{w("index.morePdf")}</h4>
              <KitRows list={needle ? pdfExtras : pdfExtras.slice(0, 10)} href={kitHref} />
            </div>
          )}
        </div>
      </section>

      {/* everything else: a column per family */}
      <div className="dir-fams" lang={kitLang}>
        {others.map(({ f, total: n, n: hits, list }) => (
          <section key={f.id} id={`family-${f.id}`} aria-labelledby={`family-${f.id}-title`} className="dir-col" hidden={hits === 0}>
            <h3 id={`family-${f.id}-title`} className="dir-col-title dir-col-title-lg">{f.name} <span>{n}</span></h3>
            <KitRows list={needle ? list : list.slice(0, 6)} href={kitHref} />
            {!needle && <a href={kitHref(f.slug)} className="dir-all">{w("page.all", { n, family: locale === "en" ? f.name.toLowerCase() : f.name })} <ArrowRight size={13} aria-hidden className="rtl:rotate-180" /></a>}
          </section>
        ))}
      </div>
    </div>
  );
}

function KitRows({ list, href: kitHref }: { list: KitMeta[]; href: (slug: string) => string }) {
  return (
    <ul>
      {list.map((x) => (
        <li key={x.slug}>
          <a href={kitHref(x.slug)} className="dir-link" title={x.desc}>{x.name}</a>
        </li>
      ))}
    </ul>
  );
}
