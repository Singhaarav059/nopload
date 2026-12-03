"use client";

// The home page's list of every tool: the site itself. Each family has its
// own heading and colour; each tool is a card with its own 3D object (the
// press for Merge, the safe for Protect), its name and one line on what it
// does. A search field and family links stay at the top; a search hides the
// cards that don't match without rebuilding the others.

import { useEffect, useRef, useState, ViewTransition } from "react";
import { Cloud, Search, X } from "lucide-react";
import { IntentLink } from "@/components/IntentLink";
import { ToolIcon } from "@/components/ToolIcon";
import { TileObject } from "@/components/three/TileObject";
import { useI18n } from "@/components/I18n";
import { CATEGORIES, TOOLS, byRank, descKey, type CategoryId } from "@/lib/tools";
import { textMatcher } from "@/lib/kit/search";

export function ToolIndex() {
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
  const shows = (id: string) => {
    if (!needle) return true;
    const tool = TOOLS.find((x) => x.id === id)!;
    return match(`${t(`tool.${tool.id}.name`)} ${t(descKey(tool))} ${tool.slug.replace(/-/g, " ")} ${tool.id} ${tool.accept.join(" ")}`);
  };
  const families = CATEGORIES.map((c) => ({ id: c.id as CategoryId, tools: byRank(TOOLS.filter((x) => x.category === c.id)) }));
  const visible = families.map((f) => ({ ...f, n: f.tools.filter((x) => shows(x.id)).length }));
  const none = visible.every((f) => f.n === 0);

  return (
    <div id="tools" className="index">
      <div data-sticky-bar className="index-bar">
        <label className="index-search">
          <span className="sr-only">{t("home.searchPlaceholder")}</span>
          <Search size={18} strokeWidth={1.75} aria-hidden className="index-search-icon" />
          <input
            ref={input}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("home.searchPlaceholder")}
            className="index-search-field"
          />
          {q && (
            <button type="button" onClick={() => setQ("")} aria-label={t("nav.close")} className="index-search-clear">
              <X size={16} aria-hidden />
            </button>
          )}
        </label>
        <nav aria-label={t("nav.allTools")} className="index-families">
          {visible.map((f) => (
            <a key={f.id} href={`#family-${f.id}`} data-cat={f.id} data-empty={f.n === 0 ? "" : undefined} className="index-family-link">
              {t(`cat.${f.id}`)}
              <span className="index-family-n">{f.n}</span>
            </a>
          ))}
        </nav>
      </div>

      {none && <p className="index-none" role="status">{t("home.noResults")}</p>}

      {families.map((f, fi) => (
        <section key={f.id} id={`family-${f.id}`} data-cat={f.id} aria-labelledby={`family-${f.id}-title`} className="family" hidden={visible[fi].n === 0}>
          <header className="family-head">
            <h2 id={`family-${f.id}-title`} className="family-title">{t(`cat.${f.id}`)}</h2>
            <p className="family-blurb">{t(`cat.${f.id}.blurb`)}</p>
          </header>
          <ul className="family-grid">
            {f.tools.map((tool) => (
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
        </section>
      ))}
    </div>
  );
}
