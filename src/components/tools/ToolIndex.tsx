"use client";

// Every tool on the home page, family by family, after Aarav's reference (a
// Jellykit redesign). A sticky bar holds the search and a pill per family (lit
// while its section is in view). PDF comes first: three featured tools on
// their 3D objects, then all its tools in their six groups, then the kit's PDF
// extras. Each other family is a lead card (its object, blurb, count) beside
// a grid of its best-known tools that ends in "All N tools". One search
// covers all of it; while searching, every hit shows and the featured cards
// step aside.

import { useEffect, useRef, useState, ViewTransition } from "react";
import { ArrowRight, Search, X } from "lucide-react";
import { IntentLink } from "@/components/IntentLink";
import { useI18n } from "@/components/I18n";
import { Glyph } from "@/components/Glyph";
import { CATEGORIES, TOOLS, byRank, descKey, type CategoryId } from "@/lib/tools";
import { CATEGORY_COLOUR } from "@/lib/palette";
import { rampOf } from "@/lib/ramps";
import { textMatcher, kitMatcher } from "@/lib/kit/search";
import { loadKitCatalog } from "@/lib/kit/catalog-client";
import type { KitMeta } from "@/lib/kit";
import { kui, type KitStrings, type KitUiKey } from "@/lib/kit/i18n";
import type { Locale } from "@/lib/i18n/locales";
import { fillAttrs, type FillBound } from "@/lib/fill";

// tools a family can show before "All N tools", when nobody is searching: whole rows only,
// two of them at most (8 on four columns, 10 on five, 6 on three or on a phone; lib/fill.ts)
const PREVIEW = 12;
const PREVIEW_ROWS: FillBound = { rows: 2, narrow: 6 };
// Tiles a PDF group shows on a phone before "Show all" (keep in step with studio.css).
const PHONE_PREVIEW = 6;

// `kit` and `families` come already in the page's language (lib/kit/i18n.ts), with `kitUi` its
// "@page." wording and `kitAt` the language their pages are in (kitLang: /en in the static build).
type Fam = { id: string; slug: string; name: string; blurb: string; colour: string; n: number };
// `kit` is only the tools the directory previews; `kitIndex` is the URL of the full list, fetched once on the first search.
type Props = { kit: KitMeta[]; families: Fam[]; kitUi?: KitStrings; kitAt?: Locale; kitIndex?: string };
const famStyle = (colour: string) => ({ "--fam": colour }) as React.CSSProperties;

export function ToolIndex({ kit: preview, families, kitUi, kitAt = "en", kitIndex }: Props) {
  const { t, href, locale } = useI18n();
  const w = (k: KitUiKey, v?: Record<string, string | number>) => kui(kitUi, k, v, locale);
  // The kit's words are in this language once it has them; until then they're English.
  const kitLang = kitUi && Object.keys(kitUi).length ? undefined : "en";
  const kitHref = (slug: string) => `/${kitAt}/${slug}`;
  const [q, setQ] = useState("");
  const [family, setFamily] = useState<string | null>(null);
  const [lit, setLit] = useState("pdf");
  // PDF groups opened past their phone preview (src/app/studio.css shows six on a phone).
  const [opened, setOpened] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const pills = useRef<HTMLElement>(null);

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

  // The pill of the section under the bar is lit, and kept in view in its row.
  useEffect(() => {
    const els = families.map((f) => document.getElementById(`family-${f.id}`)).filter((x): x is HTMLElement => !!x);
    const io = new IntersectionObserver((entries) => {
      const on = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (on) setLit(on.target.id.replace("family-", ""));
    }, { rootMargin: "-140px 0px -55% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [families]);
  useEffect(() => {
    const a = pills.current?.querySelector<HTMLElement>(`[data-fam="${lit}"]`);
    const row = pills.current;
    if (a && row) row.scrollTo({ left: a.offsetLeft - row.clientWidth / 2 + a.clientWidth / 2, behavior: "smooth" });
  }, [lit]);

  const needle = q.trim().toLowerCase();
  const searching = !!needle;
  const [full, setFull] = useState<KitMeta[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!searching || full || !kitIndex) return;
    let live = true;
    loadKitCatalog(kitIndex).then(
      (items) => { if (live) setFull(items); },
      () => { if (live) setFailed(true); },
    );
    return () => { live = false; };
  }, [searching, full, kitIndex, attempt]);
  const kit = full ?? preview;
  const match = textMatcher(needle);
  const kitMatch = kitMatcher(needle);
  const shows = (id: string) => {
    if (!needle) return true;
    const tool = TOOLS.find((x) => x.id === id)!;
    return match(`${t(`tool.${tool.id}.name`)} ${t(descKey(tool))} ${tool.slug.replace(/-/g, " ")} ${tool.id} ${tool.accept.join(" ")} pdf`);
  };
  const pdfGroups = CATEGORIES.map((c) => ({ id: c.id as CategoryId, tools: byRank(TOOLS.filter((x) => x.category === c.id)) }));
  const shownOf = (list: typeof TOOLS) => list.filter((x) => shows(x.id));
  const pdfShown = pdfGroups.map((g) => shownOf(g.tools).length);
  // the kit's own "PDF extras" sit inside the PDF section
  const pdfExtrasAll = kit.filter((x) => x.family === "pdf");
  const pdfExtras = pdfExtrasAll.filter(kitMatch);
  const pdfN = pdfShown.reduce((a, b) => a + b, 0) + pdfExtras.length;
  const pdfFam = families.find((f) => f.id === "pdf")!;

  const others = families.filter((f) => f.id !== "pdf").map((f) => {
    const all = kit.filter((x) => x.family === f.id);
    const hits = all.filter(kitMatch);
    // featured first, so the preview shows each family's best-known tools
    const list = needle ? hits : [...hits.filter((x) => x.featured), ...hits.filter((x) => !x.featured)].slice(0, PREVIEW);
    return { f, total: full ? all.length : f.n, n: needle ? hits.length : f.n, list };
  });
  const total = families.reduce((a, f) => a + f.n, 0);
  const searchBusy = searching && !!kitIndex && !full && !failed;
  const none = family ? (family === "pdf" ? pdfN === 0 : others.find((o) => o.f.id === family)?.n === 0) : pdfN === 0 && others.every((o) => o.n === 0);
  const hitsOf = (id: string) => (id === "pdf" ? pdfN : others.find((o) => o.f.id === id)?.n ?? 0);

  return (
    <div id="tools" className="dir" data-q={needle ? "" : undefined}>
      <div className="dir-bar">
        <label className="dir-search">
          <span className="sr-only">{t("home.searchPlaceholder")}</span>
          <Search size={16} strokeWidth={2} aria-hidden className="dir-search-icon" />
          <input ref={input} type="search" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value.trim()) setFamily(null); }} placeholder={`${t("home.searchPlaceholder")} (${total})`} className="dir-search-field" />
          {q ? (
            <button type="button" onClick={() => { setQ(""); setFamily(null); input.current?.focus(); }} aria-label={t("nav.close")} className="dir-search-clear"><X size={15} aria-hidden /></button>
          ) : (
            <kbd aria-hidden className="dir-kbd">/</kbd>
          )}
        </label>
        <nav ref={pills} aria-label={t("nav.allTools")} className="dir-pills">
          {searching ? <>
            <button type="button" aria-pressed={!family} onClick={() => setFamily(null)}>{t("nav.allTools")}</button>
            {families.filter((f) => hitsOf(f.id) > 0 || family === f.id).map((f) => (
              <button key={f.id} type="button" aria-pressed={family === f.id} onClick={() => setFamily(f.id === family ? null : f.id)}
                data-fam={f.id} data-ramp={rampOf(f.id)} style={famStyle(f.colour)} lang={f.id === "pdf" ? undefined : kitLang}>
                <span aria-hidden className="dir-dot" />{f.id === "pdf" ? "PDF" : f.name}<span className="dir-pill-n">{hitsOf(f.id)}</span>
              </button>
            ))}
          </> : families.map((f) => (
            <a key={f.id} href={`#family-${f.id}`} data-fam={f.id} data-ramp={rampOf(f.id)} aria-current={lit === f.id ? "true" : undefined} style={famStyle(f.colour)} lang={f.id === "pdf" ? undefined : kitLang}>
              <span aria-hidden className="dir-dot" />{f.id === "pdf" ? "PDF" : f.name}
            </a>
          ))}

        </nav>
      </div>

      {searchBusy && <p className="index-none" role="status">{t("viewer.loading")}</p>}
      {searching && failed && <div className="index-none flex flex-wrap items-center gap-3">
        <p role="status">{t("res.error")}</p>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>{t("res.retry")}</button>
      </div>}
      {none && !searchBusy && !(searching && failed) && <p className="index-none" role="status">{t("home.noResults")}</p>}

      {/* PDF: featured, then every tool in its six groups, then the extras */}
      <section id="family-pdf" aria-labelledby="family-pdf-title" className="fam fam-pdf" data-ramp={rampOf("pdf")} style={famStyle(pdfFam.colour)} hidden={pdfN === 0 || searching && !!family && family !== "pdf"}>
        <FamHead i={0} hand="pdf" id="family-pdf-title" title={t("home.pdfTitle")} blurb={t("home.pdfBlurb")} n={pdfFam.n} tools={t("home.statTools")} />
        {pdfGroups.map((g, gi) => (
          <div key={g.id} id={`family-${g.id}`} className="fam-group" hidden={pdfShown[gi] === 0} data-open={opened.includes(g.id) ? "" : undefined} style={famStyle(CATEGORY_COLOUR[g.id])}>
            <h3 className="fam-group-title"><span aria-hidden className="dir-dot" />{t(`cat.${g.id}`)} <span className="fam-group-blurb">{t(`cat.${g.id}.blurb`)}</span></h3>
            <ul className="cards fill-c">
              {g.tools.map((tool, _, all) => (
                <li key={tool.id} hidden={!shows(tool.id)} {...fillAttrs(shownOf(all).indexOf(tool), pdfShown[gi])}>
                  <IntentLink href={href(`/${tool.slug}`)} data-tool={tool.id} className="tcard">
                    <Glyph of={{ id: tool.id, category: tool.category }} size={0} className="card-still" />
                    <span className="card-copy">
                      <ViewTransition name={`tool-${tool.id}`} share="morph" default="none">
                        <span className="card-name">{t(`tool.${tool.id}.name`)}</span>
                      </ViewTransition>
                      <span className="card-desc">{t(descKey(tool))}</span>
                    </span>
                    {/* a word, not a cloud: a cloud reads as "my file gets uploaded" */}
                    {(tool.ai || tool.runtime === "server") && <span role="img" aria-label={tool.ai ? t("home.aiBadge") : t("home.serverBadge")} title={tool.ai ? t("home.aiBadge") : t("home.serverBadge")} className="card-cloud card-tag">{tool.ai ? t("home.aiTag") : t("home.serverTag")}</span>}
                  </IntentLink>
                </li>
              ))}
            </ul>
            {/* Phones only (studio.css): the rest of a long group, one tap away. */}
            {!needle && g.tools.length > PHONE_PREVIEW && !opened.includes(g.id) && (
              <button type="button" className="fam-more" onClick={() => setOpened((o) => [...o, g.id])}>{t("home.showAll", { n: g.tools.length })}</button>
            )}
          </div>
        ))}
        {pdfExtras.length > 0 && (
          <div className="fam-group" lang={kitLang}>
            <h3 className="fam-group-title"><span aria-hidden className="dir-dot" />{w("index.morePdf")} <span className="fam-group-blurb">{pdfExtrasAll.length}</span></h3>
            <KitCards list={needle ? pdfExtras : pdfExtras.slice(0, PREVIEW)} bound={needle ? undefined : PREVIEW_ROWS} href={kitHref} />
            {!needle && <a href={kitHref(pdfFam.slug)} className="fam-all-link">{w("page.all", { n: pdfExtrasAll.length, family: "PDF" })} <ArrowRight size={14} aria-hidden className="rtl:rotate-180" /></a>}
          </div>
        )}
      </section>

      {/* every other family: a lead card beside its tools */}
      {others.map(({ f, total: n, n: hits, list }, i) => (
        <section key={f.id} id={`family-${f.id}`} aria-labelledby={`family-${f.id}-title`} className="fam fam-kit" data-ramp={rampOf(f.id)} hidden={hits === 0 || searching && !!family && family !== f.id} lang={kitLang} style={famStyle(f.colour)}>
          <div className="fam-lead">
            <Glyph of={{ family: f.id }} size={0} live className="fam-lead-plate" />
            <FamHead i={i + 1} hand={locale === "en" || kitLang ? f.name.toLowerCase() : f.name} id={`family-${f.id}-title`} title={w("page.famH1", { family: f.name })} blurb={f.blurb} n={n} tools={t("home.statTools")} />
          </div>
          <div className="min-w-0">
            <KitCards list={list} bound={needle ? undefined : PREVIEW_ROWS} href={kitHref} />
            {/* always: the preview shows whole rows only, so some of the list may be folded away */}
            {!needle && (
              <a href={kitHref(f.slug)} className="fam-all">{w("page.all", { n, family: locale === "en" || kitLang ? f.name.toLowerCase() : f.name })} <ArrowRight size={15} aria-hidden className="rtl:rotate-180" /></a>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

function FamHead({ id, title, blurb, n, tools }: { i: number; hand: string; id: string; title: string; blurb: string; n: number; tools: string }) {
  return (
    <header className="fam-head">
      <div className="min-w-0">
        <h2 id={id} className="fam-title">{title}</h2>
        <p className="fam-blurb">{blurb}</p>
      </div>
      <p className="fam-count"><b>{n}</b><span>{tools}</span></p>
    </header>
  );
}

function KitCards({ list, bound, href: kitHref }: { list: KitMeta[]; bound?: FillBound; href: (slug: string) => string }) {
  return (
    <ul className="cards fill-c">
      {list.map((x, i) => (
        <li key={x.slug} {...fillAttrs(i, list.length, bound)}>
          <a href={kitHref(x.slug)} className="tcard">
            <Glyph of={{ name: x.name, family: x.family, slug: x.slug }} size={0} className="card-still" />
            <span className="card-copy">
              <span className="card-name">{x.name}</span>
              <span className="card-desc">{x.desc}</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
