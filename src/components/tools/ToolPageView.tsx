// A tool's own page, built around its own object. The first screen is the
// tool itself: its name, one line, its object doing the job, and the working
// drop area. Below, the page unfolds with the scroll: the object stays pinned
// and runs the tool's job step by step beside the tool's own steps; then what
// it does and why the file stays put, the tool's own questions, its sub-pages
// and the rest of its family, each card with its own object.

import Link from "next/link";
import { ViewTransition } from "react";
import { ArrowRight, Cloud, Server, ShieldCheck } from "lucide-react";
import { Workspace } from "@/components/workspace/LazyWorkspace";
import { PrivacyChip } from "@/components/workspace/PrivacyChip";
import { ToolIcon } from "@/components/ToolIcon";
import { ToolObject } from "@/components/three/ToolObject";
import { TileObject } from "@/components/three/TileObject";
import { ScrollStory } from "@/components/tools/ScrollStory";
import { contentOf } from "@/components/ToolContent";
import { format, type Dict, type DictKey } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { CATEGORIES, TOOLS, byRank, descKey, type Tool } from "@/lib/tools";
import { INTENTS } from "@/lib/intents";
import { LANDINGS } from "@/lib/landings";
import { landingText } from "@/components/LandingPage";
import { pageUrl, toolJsonLd } from "@/lib/seo";

// Where the pinned object stands in the story: the families take turns, so
// neighbouring tools in a family read the same way and families differ.
const SIDE: Record<string, "start" | "end"> = { organize: "end", optimize: "start", convertTo: "end", convertFrom: "start", edit: "end", security: "start" };

export function ToolPageView({ tool, t, lang }: { tool: Tool; t: Dict; lang: Locale }) {
  const k = (s: string) => t[s as DictKey];
  const c = contentOf(t, tool);
  const cloudAi = !!tool.ai;
  const Badge = cloudAi ? Cloud : tool.runtime === "browser" ? ShieldCheck : Server;
  const family = byRank(TOOLS.filter((x) => x.category === tool.category && x.id !== tool.id));
  const intents = INTENTS.filter((i) => i.tools.includes(tool.id));
  const landings = LANDINGS.filter((l) => l.tool === tool.id);
  const famIndex = CATEGORIES.findIndex((x) => x.id === tool.category);
  const nextFamily = CATEGORIES[(famIndex + 1) % CATEGORIES.length].id;
  const steps = c.steps.length ? c.steps : [k(descKey(tool))];

  return (
    <div data-cat={tool.category} className="tp">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toolJsonLd({ lang, slug: tool.slug, home: t["nav.allTools"], content: c }) }} />

      <header data-app-toolhead className="tp-head">
        <div className="tp-head-copy">
          <nav data-web-only aria-label={t["nav.breadcrumb"]} className="tp-crumbs">
            <Link href={`/${lang}`}>{t["nav.allTools"]}</Link>
            <span aria-hidden>/</span>
            <Link href={`/${lang}#family-${tool.category}`}>{k(`cat.${tool.category}`)}</Link>
          </nav>
          <h1 className="tp-title">
            <ViewTransition name={`tool-${tool.id}`} share="morph" default="none">
              <span>{k(`tool.${tool.id}.name`)}</span>
            </ViewTransition>
          </h1>
          <p data-web-only className="tp-lede">{k(descKey(tool))}</p>
          <div data-web-only className="tp-badges">
            <p className="tp-badge">
              <Badge size={15} strokeWidth={2} aria-hidden />
              {cloudAi ? t["home.aiBadge"] : tool.runtime === "browser" ? t["home.privateBadge"] : t["home.serverBadge"]}
            </p>
            <PrivacyChip />
          </div>
        </div>
        <div data-web-only className="tp-head-art">
          <ToolObject tool={tool.id} mode="play" className="tp-hero-object" fallback={<ToolIcon tool={tool} size={96} />} />
        </div>
      </header>

      <div className="tp-work">
        <Workspace toolId={tool.id} />
      </div>

      <div data-web-only className="tp-more">
        <ScrollStory tool={tool.id} title={c.howTo} steps={steps} side={SIDE[tool.category]} fallback={<ToolIcon tool={tool} size={120} />} />

        <section className="tp-about">
          <div>
            <h2 className="tp-h2">{format(t["tp.about"], { name: c.name })}</h2>
            <p className="tp-body">{c.intro}</p>
          </div>
          <aside className="tp-private">
            <h2 className="tp-h3"><Badge size={18} strokeWidth={2} aria-hidden /> {t["tp.private"]}</h2>
            <p className="tp-body">{c.privacy}</p>
          </aside>
        </section>

        {c.faq.length > 0 && (
          <section className="tp-faq-wrap" aria-labelledby="tp-faq">
            <h2 id="tp-faq" className="tp-h2">{format(t["tp.faq"], { name: c.name })}</h2>
            <div className="tp-faqs">
              {c.faq.map(({ q, a }) => (
                <details key={q} className="tp-faq" open>
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </section>
        )}

        {(intents.length > 0 || landings.length > 0) && (
          <nav aria-label={c.name} className="tp-subpages">
            {landings.map((l) => (
              <Link key={l.slug} href={pageUrl(lang, `/${l.slug}`)} className="tp-subpage">
                <span>{landingText(t, l, "h1")}</span> <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
              </Link>
            ))}
            {intents.map((i) => (
              <Link key={i.slug} href={pageUrl(lang, `/${i.slug}`)} className="tp-subpage">
                <span>{i.title[lang]}</span> <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
              </Link>
            ))}
          </nav>
        )}

        <section className="tp-family" aria-labelledby="tp-family">
          <header className="family-head">
            <h2 id="tp-family" className="family-title">{k(`cat.${tool.category}`)}</h2>
            <p className="family-blurb">{k(`cat.${tool.category}.blurb`)}</p>
          </header>
          <ul className="family-grid">
            {family.map((r) => (
              <li key={r.id}>
                <Link href={pageUrl(lang, `/${r.slug}`)} data-cat={r.category} className="tool-tile">
                  <TileObject tool={r.id} className="tool-tile-art" fallback={<ToolIcon tool={r} size={56} />} />
                  <span className="tool-tile-text">
                    <span className="tool-tile-name">{k(`tool.${r.id}.name`)}</span>
                    <span className="tool-tile-desc">{k(descKey(r))}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Link href={`/${lang}#family-${nextFamily}`} className="home-link">
            {k(`cat.${nextFamily}`)} <ArrowRight size={15} aria-hidden className="rtl:rotate-180" />
          </Link>
        </section>
      </div>
    </div>
  );
}
