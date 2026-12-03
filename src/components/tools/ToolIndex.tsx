"use client";

// The home page's list of every tool: the site itself. PDF is one family
// among twelve (images, data, developer, text, design, files, utilities,
// business, social, security, media), each with its own object at the top of
// its section. A strip of families says at a glance what is here; one search
// covers all of it. PDF tools are cards drawn by their own objects; the rest
// of the kit is listed as rows under its family's object.

import { useEffect, useRef, useState, ViewTransition } from "react";
import { ArrowRight, Cloud, Search, X } from "lucide-react";
import { IntentLink } from "@/components/IntentLink";
import { ToolIcon } from "@/components/ToolIcon";
import { TileObject } from "@/components/three/TileObject";
import { useI18n } from "@/components/I18n";
import { CATEGORIES, TOOLS, byRank, descKey, type CategoryId } from "@/lib/tools";
import { textMatcher, kitMatcher } from "@/lib/kit/search";
import { FAMILY_TINT, type Family, type FamilyId } from "@/lib/kit/types";
import type { KitMeta } from "@/lib/kit";

// Kit tools are written in English; their pages live under /en.
const kitHref = (slug: string) => `/en/${slug}`;
// rows a family shows before "all N tools", when nobody is searching
const PREVIEW = 12;

type Props = { kit: KitMeta[]; families: Pick<Family, "id" | "slug" | "name" | "blurb">[] };

export function ToolIndex({ kit, families }: Props) {
  const { t, href } = useI18n();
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
    <div id="tools" className="index">
      {/* at a glance: every family, its object and how many tools it has */}
      <nav aria-label={t("nav.allTools")} className="glance" lang="en">
        <a href="#family-pdf" data-cat="convertTo" className="glance-card">
          <TileObject tool="merge" className="glance-art" fallback={<ToolIcon tool={TOOLS[0]} size={40} />} />
          <span className="glance-name">PDF</span>
          <span className="glance-n">{pdfCount}</span>
        </a>
        {others.map(({ f, total: n }) => (
          <a key={f.id} href={`#family-${f.id}`} data-cat={FAMILY_TINT[f.id as FamilyId]} className="glance-card">
            <TileObject tool={`kit-${f.id}`} className="glance-art" />
            <span className="glance-name">{f.name}</span>
            <span className="glance-n">{n}</span>
          </a>
        ))}
      </nav>

      <div data-sticky-bar className="index-bar">
        <label className="index-search">
          <span className="sr-only">{t("home.searchPlaceholder")}</span>
          <Search size={18} strokeWidth={1.75} aria-hidden className="index-search-icon" />
          <input
            ref={input}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`${t("home.searchPlaceholder")} (${total})`}
            className="index-search-field"
          />
          {q && (
            <button type="button" onClick={() => setQ("")} aria-label={t("nav.close")} className="index-search-clear">
              <X size={16} aria-hidden />
            </button>
          )}
        </label>
        <nav aria-label={t("nav.allTools")} className="index-families" lang="en">
          <a href="#family-pdf" data-cat="convertTo" data-empty={pdfN === 0 ? "" : undefined} className="index-family-link">
            PDF <span className="index-family-n">{needle ? pdfN : pdfCount}</span>
          </a>
          {others.map((o) => (
            <a key={o.f.id} href={`#family-${o.f.id}`} data-cat={FAMILY_TINT[o.f.id as FamilyId]} data-empty={o.n === 0 ? "" : undefined} className="index-family-link">
              {o.f.name} <span className="index-family-n">{needle ? o.n : o.total}</span>
            </a>
          ))}
        </nav>
      </div>

      {none && <p className="index-none" role="status">{t("home.noResults")}</p>}

      {/* PDF: the main tools, card by card, in their six groups */}
      <section id="family-pdf" aria-labelledby="family-pdf-title" className="family family-top" hidden={pdfN === 0}>
        <header className="family-head">
          <h2 id="family-pdf-title" className="family-title">PDF</h2>
          <p className="family-blurb">{t("home.subtitle")}</p>
        </header>
        {pdfGroups.map((g, gi) => (
          <div key={g.id} id={`family-${g.id}`} data-cat={g.id} className="subfamily" hidden={pdfShown[gi] === 0}>
            <h3 className="subfamily-title">{t(`cat.${g.id}`)}<span className="subfamily-blurb">{t(`cat.${g.id}.blurb`)}</span></h3>
            <ul className="family-grid">
              {g.tools.map((tool) => (
                <li key={tool.id} hidden={!shows(tool.id)}>
                  <IntentLink href={href(`/${tool.slug}`)} data-tool={tool.id} data-cat={tool.category} className="tool-tile">
                    <TileObject tool={tool.id} className="tool-tile-art" fallback={<ToolIcon tool={tool} size={56} />} />
                    <span className="tool-tile-text">
                      <ViewTransition name={`tool-${tool.id}`} share="morph" default="none">
                        <span className="tool-tile-name">{t(`tool.${tool.id}.name`)}</span>
                      </ViewTransition>
                      <span className="tool-tile-desc">{t(descKey(tool))}</span>
                      {(tool.ai || tool.runtime === "server") && (
                        <span className="tool-tile-note"><Cloud size={13} aria-hidden /> {tool.ai ? t("home.aiBadge") : t("home.serverBadge")}</span>
                      )}
                    </span>
                  </IntentLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {pdfExtras.length > 0 && (
          <div className="subfamily" data-cat="convertFrom" lang="en">
            <h3 className="subfamily-title">More PDF tools<span className="subfamily-blurb">Inspect, count, view and convert PDFs.</span></h3>
            <KitRows list={pdfExtras} />
          </div>
        )}
      </section>

      {/* everything else: each family under its own object */}
      {others.map(({ f, total: n, n: hits, list }) => (
        <section key={f.id} id={`family-${f.id}`} data-cat={FAMILY_TINT[f.id as FamilyId]} aria-labelledby={`family-${f.id}-title`} className="family kit-family" hidden={hits === 0} lang="en">
          <header className="kit-family-intro">
            <div className="kit-family-copy">
              <h2 id={`family-${f.id}-title`} className="family-title">{f.name}</h2>
              <p className="family-blurb">{f.blurb}</p>
              <a href={kitHref(f.slug)} className="home-link">All {n} {f.name.toLowerCase()} tools <ArrowRight size={15} aria-hidden className="rtl:rotate-180" /></a>
            </div>
            <TileObject tool={`kit-${f.id}`} className="kit-family-art" />
          </header>
          <KitRows list={list} />
        </section>
      ))}
    </div>
  );
}

function KitRows({ list }: { list: KitMeta[] }) {
  return (
    <ul className="kit-rows">
      {list.map((x) => (
        <li key={x.slug}>
          <a href={kitHref(x.slug)} className="kit-row">
            <span className="kit-row-name">{x.name}</span>
            <span className="kit-row-desc">{x.desc}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
