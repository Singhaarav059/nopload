// A landing page for one search intent (src/lib/landings.ts), such as
// "compress PDF to 100 KB": the tool with its options already set, then text
// about that job, with the same structured data a tool page has.
import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { Workspace } from "@/components/workspace/LazyWorkspace";
import { format, type Dict, type DictKey } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { BRAND } from "@/lib/brand";
import { LANDINGS, type Landing } from "@/lib/landings";
import { toolById } from "@/lib/tools";
import { CATEGORY_COLOUR } from "@/lib/palette";
import { Glyph } from "./Glyph";
import { Underline } from "./Doodles";
import { pageUrl, toolJsonLd } from "@/lib/seo";

// One of the intent texts (intent.{part}), with its placeholders filled.
export function landingText(t: Dict, intent: Landing, part: string) {
  return format(t[`intent.${part}` as DictKey] ?? "", { kb: intent.kb, bytes: (intent.kb * 1024).toLocaleString("en"), brand: BRAND.name });
}

export function LandingPage({ intent, t, lang }: { intent: Landing; t: Dict; lang: Locale }) {
  const tool = toolById(intent.tool);
  const x = (part: string) => landingText(t, intent, part);
  const name = x("h1");
  const steps = [1, 2, 3].map((n) => x(`step${n}`));
  const faq = [1, 2, 3, 4].map((n) => ({ q: x(`q${n}`), a: x(`a${n}`) }));
  const content = { name, description: x("meta"), howTo: format(t["tp.howTo"], { name }), steps, faq };
  const others = LANDINGS.filter((i) => i.slug !== intent.slug);
  return (
    <div className="tp tp-solo" style={{ "--fam": CATEGORY_COLOUR[tool.category] } as React.CSSProperties}>
      <div className="tp-main">
        <header data-app-toolhead className="tp-head">
          <span data-web-only className="tp-head-still"><Glyph of={{ id: tool.id, category: tool.category }} size={0} live className="tp-glyph" /></span>
          <div className="tp-head-copy">
            <nav data-web-only aria-label={t["nav.breadcrumb"]} className="tp-crumbs">
              <Link href={`/${lang}`}>{t["nav.allTools"]}</Link>
              <span aria-hidden>/</span>
              <Link href={pageUrl(lang, `/${tool.slug}`)}>{t[`tool.${tool.id}.name` as DictKey]}</Link>
            </nav>
            <h1 className="tp-title">{name}<Underline className="tp-underline" /></h1>
            <p data-web-only className="tp-lede">{x("desc")}</p>
            <div data-web-only className="tp-badges">
              <p className="tp-badge"><ShieldCheck size={15} strokeWidth={2} aria-hidden /> {t["home.privateBadge"]}</p>
            </div>
          </div>
        </header>

        <div className="tp-work">
          <Workspace toolId={tool.id} preset={intent.preset} />
        </div>

        <div data-web-only className="tp-more">
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toolJsonLd({ lang, slug: intent.slug, home: t["nav.allTools"], content }) }} />
          <section className="tp-steps" aria-labelledby="tp-steps">
            <h2 id="tp-steps" className="tp-h2">{content.howTo}</h2>
            <ol className="tp-steps-list">
              {steps.map((s, i) => <li key={i}><p>{s}</p></li>)}
            </ol>
          </section>

          <section className="tp-about">
            <div>
              <h2 className="tp-h2">{format(t["tp.about"], { name })}</h2>
              <p className="tp-body">{x("intro")}</p>
              <p className="tp-body">{x(String(intent.kb))}</p>
            </div>
            <aside className="tp-private">
              <h2 className="tp-h3"><ShieldCheck size={18} strokeWidth={2} aria-hidden /> {t["tp.private"]}</h2>
              <p className="tp-body">{format(t[`tool.${tool.id}.private` as DictKey], { brand: BRAND.name })}</p>
            </aside>
          </section>

          <section className="tp-faq-wrap" aria-labelledby="tp-faq">
            <h2 id="tp-faq" className="tp-h2">{format(t["tp.faq"], { name })}</h2>
            <div className="tp-faqs">
              {faq.map(({ q, a }) => (
                <details key={q} className="tp-faq" open>
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </section>

          <nav aria-label={name} className="tp-subpages">
            {[...others.map((i) => ({ href: `/${lang}/${i.slug}`, label: landingText(t, i, "h1") })), { href: pageUrl(lang, `/${tool.slug}`), label: t[`tool.${tool.id}.name` as DictKey] }].map((l) => (
              <Link key={l.href} href={l.href} className="tp-subpage">
                <span>{l.label}</span> <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
              </Link>
            ))}
          </nav>
        </div>
      </div>
    </div>
  );
}
