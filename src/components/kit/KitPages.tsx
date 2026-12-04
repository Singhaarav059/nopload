import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { FamilyChip } from "./FamilyChip";
import { KitWorkspace } from "./KitWorkspace";
import { KitSearch } from "./KitSearch";
import { FAMILY_TINT, type FamilyId, type KitTool, type Family } from "@/lib/kit/types";
import { FAMILIES, KIT, familyOf, kitMeta, kitOf } from "@/lib/kit";
import type { Dict } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { kitGuide } from "@/lib/kit/guide";
import { toolJsonLd } from "@/lib/seo";
import { Still } from "@/components/Still";
import { ToolObject } from "@/components/three/ToolObject";
import { FAMILY_COLOUR } from "@/lib/palette";

export function FamilyIcon({ id, size = 40 }: { id: FamilyId; size?: number }) {
  return <span className="inline-flex transition-[rotate,scale] duration-500 ease-(--ease-spring) group-hover:-rotate-8 group-hover:scale-110"><FamilyChip id={id} size={size} /></span>;
}

// Kit tools are written in English; their pages live under /en (see generateStaticParams).
export const kitHref = (slug: string) => `/en/${slug}`;

export function KitToolPage({ tool, t, lang }: { tool: KitTool; t: Dict; lang: Locale }) {
  const fam = familyOf(tool.family);
  const related = kitOf(tool.family).filter((x) => x.slug !== tool.slug).slice(0, 12);
  const guide = kitGuide(tool);
  return (
    <div data-cat={FAMILY_TINT[tool.family]} className="tp tp-solo" style={{ "--fam": FAMILY_COLOUR[tool.family] } as React.CSSProperties}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toolJsonLd({ lang, slug: tool.slug, home: t["nav.allTools"], content: { name: tool.name, description: tool.desc, howTo: guide.howTo, steps: guide.steps, faq: guide.faq } }) }} />
      <div className="tp-main">
        <header className="tp-head">
          <div className="tp-head-copy">
          <nav aria-label={t["nav.breadcrumb"]} className="tp-crumbs">
            <Link href={`/${lang}`}>{t["nav.allTools"]}</Link>
            <span aria-hidden>/</span>
            <Link href={kitHref(fam.slug)}>{fam.name}</Link>
          </nav>
          <h1 className="tp-title">{tool.name}</h1>
          <p className="tp-lede">{tool.desc}</p>
          <div className="tp-badges">
            <p className="tp-badge"><ShieldCheck size={15} strokeWidth={2} aria-hidden /> {t["home.privateBadge"]}</p>
          </div>
          </div>
          <span className="tp-head-still" aria-hidden><ToolObject tool={`kit-${tool.family}`} duration={2.4} className="tp-head-mark" fallback={<Still id={`kit-${tool.family}`} big />} /></span>
        </header>

        <div className="tp-work">
          <KitWorkspace slug={tool.slug} family={tool.family} />
        </div>

        <div className="tp-more">
          <section className="tp-steps" aria-labelledby="tp-steps">
            <h2 id="tp-steps" className="tp-h2">{guide.howTo}</h2>
            <ol className="tp-steps-list">
              {guide.steps.map((x, i) => <li key={i}><p>{x}</p></li>)}
            </ol>
          </section>
          <section className="tp-about">
            <div>
              <h2 className="tp-h2">About {tool.name}</h2>
              <p className="tp-body">{tool.desc}.</p>
            </div>
            <aside className="tp-private">
              <h2 className="tp-h3"><ShieldCheck size={18} strokeWidth={2} aria-hidden /> {tool.input === "file" || tool.input === "files" ? t["tp.private"] : "Why it stays private"}</h2>
              <p className="tp-body">{guide.privacy}</p>
            </aside>
          </section>
          <section className="tp-faq-wrap" aria-labelledby="tp-faq">
            <h2 id="tp-faq" className="tp-h2">{tool.name}: common questions</h2>
            <div className="tp-faqs">
              {guide.faq.map(({ q, a }) => (
                <details key={q} className="tp-faq" open>
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </section>

        {related.length > 0 && (
            <section className="tp-family">
              <header className="family-head">
                <h2 className="family-title">More {fam.name.toLowerCase()} tools</h2>
              </header>
              <ul className="cards">
                {related.map((r) => (
                  <li key={r.slug}>
                    <Link href={kitHref(r.slug)} className="tcard">
                      <span className="card-still card-still-fam" aria-hidden><Still id={`kit-${r.family}`} /></span>
                      <span className="card-copy">
                        <span className="card-name">{r.name}</span>
                        <span className="card-desc">{r.desc}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Link href={kitHref(fam.slug)} className="home-link">All {kitOf(tool.family).length} {fam.name.toLowerCase()} tools <ArrowRight size={15} aria-hidden className="rtl:rotate-180" /></Link>
            </section>
        )}
        </div>
      </div>
    </div>
  );
}

export function FamilyPage({ fam, t, lang }: { fam: Family; t: Dict; lang: Locale }) {
  const tools = kitOf(fam.id);
  return (
    <div data-cat={FAMILY_TINT[fam.id]} className="tp tp-solo" style={{ "--fam": FAMILY_COLOUR[fam.id] } as React.CSSProperties}>
      <div className="tp-main">
        <header className="tp-head">
          <div className="tp-head-copy">
          <nav aria-label={t["nav.breadcrumb"]} className="tp-crumbs"><Link href={`/${lang}`}>{t["nav.allTools"]}</Link></nav>
          <h1 className="tp-title">{fam.name} tools</h1>
          <p className="tp-lede">{fam.blurb} {tools.length} tools, all running in your browser.</p>
          </div>
          <span className="tp-head-still" aria-hidden><ToolObject tool={`kit-${fam.id}`} duration={2.4} className="tp-head-mark" fallback={<Still id={`kit-${fam.id}`} big />} /></span>
        </header>
        <div className="tp-work">
          <KitSearch tools={tools.map(kitMeta)} families={[fam]} compact />
        </div>
      </div>
    </div>
  );
}

// The home page's "everything else" section: every family, searchable.
export function KitHome() {
  return <KitSearch tools={KIT.map(kitMeta)} families={FAMILIES} />;
}
