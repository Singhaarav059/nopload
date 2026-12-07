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
import { TOOLS, byRank, descKey, toolById } from "@/lib/tools";
import { ToolFrame } from "@/components/tactile/ToolFrame";
import { paperKind } from "@/components/tactile/Paper";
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
  const sub = [...others.map((i) => ({ href: `/${lang}/${i.slug}`, label: landingText(t, i, "h1") })), { href: pageUrl(lang, `/${tool.slug}`), label: t[`tool.${tool.id}.name` as DictKey] }];
  const near = byRank(TOOLS.filter((x) => x.category === tool.category && x.id !== tool.id));
  const item = (r: (typeof TOOLS)[number]) => ({ key: r.slug, name: t[`tool.${r.id}.name` as DictKey], desc: t[descKey(r) as DictKey], href: pageUrl(lang, `/${r.slug}`), kind: paperKind(r.slug, r.id, "pdf") });
  // A tool page with its options set (Tactile, 12-07): the same opened note card on the desk.
  return (
    <ToolFrame
      fam="pdf"
      famName="PDF"
      cat={tool.category}
      appHead
      jsonLd={toolJsonLd({ lang, slug: intent.slug, home: t["nav.allTools"], content })}
      crumbLabel={t["nav.breadcrumb"]}
      crumbs={[{ label: t["nav.allTools"], href: `/${lang}` }, { label: t[`tool.${tool.id}.name` as DictKey], href: pageUrl(lang, `/${tool.slug}`) }, { label: name }]}
      title={name}
      lede={x("desc")}
      badges={<p className="tk-badge"><ShieldCheck size={14} strokeWidth={2} aria-hidden /> {t["home.privateBadge"]}</p>}
      work={<Workspace toolId={tool.id} preset={intent.preset} />}
      next={{ title: t["tp.nextWith"], items: near.slice(0, 3).map(item) }}
      privacy={{ title: t["tp.private"], body: format(t[`tool.${tool.id}.private` as DictKey], { brand: BRAND.name }), icon: <ShieldCheck size={16} strokeWidth={2} aria-hidden /> }}
      steps={{ title: content.howTo, items: steps }}
      faq={{ title: format(t["tp.faq"], { name }), items: faq }}
      extra={
        <>
          <section className="tk-paper tk-bcard tk-about" aria-labelledby="tk-about">
            <h2 id="tk-about" className="tk-bcard-h">{format(t["tp.about"], { name })}</h2>
            <p>{x("intro")}</p>
            <p>{x(String(intent.kb))}</p>
          </section>
          <nav aria-label={name} className="tk-pairs">
            <ul>{sub.map((l) => <li key={l.href}><Link href={l.href} className="tk-pair">{l.label} <ArrowRight size={14} aria-hidden className="rtl:rotate-180" /></Link></li>)}</ul>
          </nav>
        </>
      }
      related={{ title: t[`cat.${tool.category}` as DictKey], items: near.slice(0, 6).map(item), all: { href: `/${lang}#family-${tool.category}`, label: t[`cat.${tool.category}` as DictKey] } }}
    />
  );
}
