// A tool's own page: its hand-drawn icon (drawn as the page opens) beside its
// name, one line and what leaves the device; the working drop area; then
// its steps, what it does and why the file stays put, its questions, its
// sub-pages and the rest of its group as cards. The site's sidebar (from
// 1100 px) lists every family.

import { Sticker, MarkUnderline } from "@/components/home2/Stickers";
import Link from "next/link";
import { IntentLink } from "@/components/IntentLink";
import { ViewTransition } from "react";
import { ArrowRight, Cloud, Server, ShieldCheck } from "lucide-react";
import { Workspace } from "@/components/workspace/LazyWorkspace";
import { PrivacyChip } from "@/components/workspace/PrivacyChip";
import { contentOf } from "@/components/ToolContent";
import { format, type Dict, type DictKey } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { CATEGORIES, TOOLS, byRank, descKey, type Tool } from "@/lib/tools";
import { INTENTS } from "@/lib/intents";
import { LANDINGS } from "@/lib/landings";
import { landingText } from "@/components/LandingPage";
import { pageUrl, toolJsonLd } from "@/lib/seo";
import { Still } from "@/components/Still";
import { CATEGORY_COLOUR } from "@/lib/palette";
import { ToolStrip, around } from "@/components/tools/ToolStrip";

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
  // The strip under the title: this group in rank order, the tools either side of this one.
  const group = byRank(TOOLS.filter((x) => x.category === tool.category));
  const near = around(group, group.findIndex((x) => x.id === tool.id));

  return (
    <div data-cat={tool.category} className="tp tp-solo" style={{ "--fam": CATEGORY_COLOUR[tool.category] } as React.CSSProperties}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toolJsonLd({ lang, slug: tool.slug, home: t["nav.allTools"], content: c }) }} />
      <div className="tp-main">

      <header data-app-toolhead className="tp-head" data-fam="pdf">
        <Sticker k="pdf" size={84} rot={-8} className="tp-stk" />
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
            <MarkUnderline className="tp-mk" />
          </h1>
          <p data-web-only className="tp-lede">{k(descKey(tool))}</p>
          <div data-web-only className="tp-badges">
            {(() => {
              const label = cloudAi ? t["home.aiBadge"] : tool.runtime === "browser" ? t["home.privateBadge"] : t["home.serverBadge"];
              // Anything that can leave the device says what, why and what stays (Aarav 12-03).
              const lines = egressLines(tool, k);
              if (!lines) return <p className="tp-badge"><Badge size={15} strokeWidth={2} aria-hidden />{label}</p>;
              return (
                <details className="tp-badge-more" data-egress>
                  <summary className="tp-badge"><Badge size={15} strokeWidth={2} aria-hidden />{label}<span className="tp-badge-q">{t["srv.what" as DictKey]}</span></summary>
                  <dl className="tp-egress">
                    {lines.map(([dt, dd]) => <div key={dt}><dt>{dt}</dt><dd>{dd}</dd></div>)}
                  </dl>
                </details>
              );
            })()}
            <PrivacyChip />
          </div>
        </div>
      </header>

      <ToolStrip
        label={k(`cat.${tool.category}`)}
        items={near.map((r) => ({ key: r.id, href: pageUrl(lang, `/${r.slug}`), name: k(`tool.${r.id}.name`), glyph: { id: r.id, category: r.category } }))}
        all={{ href: `/${lang}#family-${tool.category}`, label: k(`cat.${tool.category}`) }}
      />
      <div className="tp-work">
        <Workspace toolId={tool.id} />
      </div>

      <div data-web-only className="tp-more">
        <div className="tp-row">
        <section className="tp-steps" aria-labelledby="tp-steps">
          <h2 id="tp-steps" className="tp-h2">{c.howTo}</h2>
          <ol className="tp-steps-list">
            {steps.map((s, i) => <li key={i}><p>{s}</p></li>)}
          </ol>
        </section>
          <aside className="tp-why" aria-label={t["tp.private"]}>
            <p className="tp-why-title">{t["tp.private"]}</p>
            <ul>
              <li><b>{t["privacy.zero"]}</b><span>{t["home.privateBadge"]}</span></li>
              <li><b>{t["home.promise2"]}</b></li>
              <li><b>{t["home.promise1"].split(".")[0]}</b></li>
            </ul>
          </aside>
        </div>

        <details className="tp-details">
          <summary className="tp-details-sum">{format(t["tp.about"], { name: c.name })}</summary>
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
                <details key={q} className="tp-faq">
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </section>
        )}

        </details>

        {(intents.length > 0 || landings.length > 0) && (
          <nav aria-label={c.name} className="tp-subpages">
            {landings.map((l) => (
              <IntentLink key={l.slug} href={pageUrl(lang, `/${l.slug}`)} className="tp-subpage">
                <span>{landingText(t, l, "h1")}</span> <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
              </IntentLink>
            ))}
            {intents.map((i) => (
              <IntentLink key={i.slug} href={pageUrl(lang, `/${i.slug}`)} className="tp-subpage">
                <span>{i.title[lang]}</span> <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
              </IntentLink>
            ))}
          </nav>
        )}

        <section className="tp-family" aria-labelledby="tp-family">
          <header className="family-head">
            <h2 id="tp-family" className="family-title">{k(`cat.${tool.category}`)}</h2>
            <p className="family-blurb">{k(`cat.${tool.category}.blurb`)}</p>
          </header>
          <ul className="cards">
            {family.map((r) => (
              <li key={r.id}>
                <IntentLink href={pageUrl(lang, `/${r.slug}`)} className="tcard">
                  <span className="card-still" aria-hidden><Still id={r.id} /></span>
                  <span className="card-copy">
                    <span className="card-name">{k(`tool.${r.id}.name`)}</span>
                    <span className="card-desc">{k(descKey(r))}</span>
                  </span>
                </IntentLink>
              </li>
            ))}
          </ul>
          <Link href={`/${lang}#family-${nextFamily}`} className="home-link">
            {k(`cat.${nextFamily}`)} <ArrowRight size={15} aria-hidden className="rtl:rotate-180" />
          </Link>
        </section>
      </div>
      </div>
    </div>
  );
}

// What a tool can send off the device: [label, text] rows, or null when nothing ever leaves.
// Office and HTML tools only send in the server build (the static build runs them here).
const OFFICE = ["wordToPdf", "pptToPdf", "excelToPdf"];
const AI_TOOLS = ["summarize", "chat", "translate"];
function egressLines(tool: Tool, k: (s: string) => string): [string, string][] | null {
  const rows = (sent: string, why: string, stays: string): [string, string][] => [[k("srv.sent"), k(sent)], [k("srv.why"), k(why)], [k("srv.stays"), k(stays)]];
  // The server build also converts Office files in the browser, when chosen: the badge says how.
  if (tool.runtime === "server" && OFFICE.includes(tool.id)) return [...rows(`srv.${tool.id}.sent`, "srv.office.why", "srv.office.stays"), ...(tool.options.some((o) => o.key === "officeWhere") ? [[k("srv.instead"), k("srv.office.local")] as [string, string]] : [])];
  if (tool.runtime === "server" && tool.id === "htmlToPdf") return rows("srv.htmlToPdf.sent", "srv.htmlToPdf.why", "srv.htmlToPdf.stays");
  if (tool.ai && AI_TOOLS.includes(tool.id)) return rows(`srv.${tool.id}.sent`, "srv.ai.why", "srv.ai.stays");
  if (tool.id === "listen") return rows("srv.listen.sent", "srv.listen.why", "srv.listen.stays");
  return null;
}

