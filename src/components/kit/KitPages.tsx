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
import { kitStrings, kui, localizeFamily, localizeMeta, localizeTool, toolStrings, uiStrings, type KitStrings } from "@/lib/kit/i18n";
import { STATIC } from "@/lib/mode";
import { toolJsonLd } from "@/lib/seo";

export function FamilyIcon({ id, size = 40 }: { id: FamilyId; size?: number }) {
  return <span className="inline-flex transition-[rotate,scale] duration-500 ease-(--ease-spring) group-hover:-rotate-8 group-hover:scale-110"><FamilyChip id={id} size={size} /></span>;
}

// A kit page in a language. The static build has the kit's pages under /en
// only (a page per tool per language would pass the host's file limit); the
// server build renders each language's page when it's first asked for.
export const kitLang = (lang: Locale): Locale => (STATIC ? "en" : lang);
export const kitHref = (slug: string, lang: Locale = "en") => `/${kitLang(lang)}/${slug}`;
// A family's name inside a sentence: lower case in English ("More images tools").
export const famWord = (name: string, lang: Locale) => (lang === "en" ? name.toLowerCase() : name);

// The sidebar every kit page shares: this family's tools, then every family.
function KitSide({ fam, current, lang, s }: { fam: Family; current?: string; lang: Locale; s: KitStrings }) {
  return (
    <aside className="tp-side" aria-label={kui(s, "page.sideLabel", { family: fam.name }, lang)}>
      <div className="tp-side-group">
        <p className="tp-side-title">{fam.name}</p>
        <ul>
          {kitOf(fam.id).map((x) => localizeMeta(kitMeta(x), s)).map((x) => (
            <li key={x.slug}><Link href={kitHref(x.slug, lang)} aria-current={x.slug === current ? "page" : undefined} className="tp-side-link">{x.name}</Link></li>
          ))}
        </ul>
      </div>
      <div className="tp-side-group">
        <p className="tp-side-title">{kui(s, "page.families", undefined, lang)}</p>
        <ul>
          {FAMILIES.map((f) => localizeFamily(f, s)).map((f) => (
            <li key={f.id}><Link href={kitHref(f.slug, lang)} aria-current={!current && f.id === fam.id ? "page" : undefined} className="tp-side-link">{f.name}</Link></li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

export async function KitToolPage({ tool: en, t, lang }: { tool: KitTool; t: Dict; lang: Locale }) {
  const [meta, opts] = await Promise.all([kitStrings(lang, "meta"), kitStrings(lang, "opts")]);
  const s = { ...opts, ...meta };
  const tool = localizeTool(en, s);
  const fam = localizeFamily(familyOf(tool.family), meta);
  const related = kitOf(tool.family).filter((x) => x.slug !== tool.slug).slice(0, 12).map((x) => localizeMeta(kitMeta(x), meta));
  const guide = kitGuide(tool, meta, lang);
  const ui = (k: Parameters<typeof kui>[1], v?: Record<string, string | number>) => kui(meta, k, v, lang);
  return (
    <div data-cat={FAMILY_TINT[tool.family]} className="tp">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toolJsonLd({ lang, slug: tool.slug, home: t["nav.allTools"], content: { name: tool.name, description: tool.desc, howTo: guide.howTo, steps: guide.steps, faq: guide.faq } }) }} />
      <KitSide fam={fam} current={tool.slug} lang={lang} s={meta} />
      <div className="tp-main">
        <header className="tp-head">
          <nav aria-label={t["nav.breadcrumb"]} className="tp-crumbs">
            <Link href={`/${lang}`}>{t["nav.allTools"]}</Link>
            <span aria-hidden>/</span>
            <Link href={kitHref(fam.slug, lang)}>{fam.name}</Link>
          </nav>
          <h1 className="tp-title">{tool.name}</h1>
          <p className="tp-lede">{tool.desc}</p>
          <div className="tp-badges">
            <p className="tp-badge"><ShieldCheck size={15} strokeWidth={2} aria-hidden /> {t["home.privateBadge"]}</p>
          </div>
        </header>

        <div className="tp-work">
          <KitWorkspace slug={tool.slug} family={tool.family} strings={toolStrings(en, meta, opts)} />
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
              <h2 className="tp-h2">{ui("page.about", { name: tool.name })}</h2>
              <p className="tp-body">{tool.desc}.</p>
            </div>
            <aside className="tp-private">
              <h2 className="tp-h3"><ShieldCheck size={18} strokeWidth={2} aria-hidden /> {tool.input === "file" || tool.input === "files" ? t["tp.private"] : ui("page.whyPrivate")}</h2>
              <p className="tp-body">{guide.privacy}</p>
            </aside>
          </section>
          <section className="tp-faq-wrap" aria-labelledby="tp-faq">
            <h2 id="tp-faq" className="tp-h2">{ui("page.faqTitle", { name: tool.name })}</h2>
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
                <h2 className="family-title">{ui("page.more", { family: famWord(fam.name, lang) })}</h2>
              </header>
              <ul className="tp-family-list">
                {related.map((r) => (
                  <li key={r.slug}>
                    <Link href={kitHref(r.slug, lang)} className="tp-family-link">
                      <span className="tp-family-name">{r.name}</span>
                      <span className="tp-family-desc">{r.desc}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Link href={kitHref(fam.slug, lang)} className="home-link">{ui("page.all", { n: kitOf(tool.family).length, family: famWord(fam.name, lang) })} <ArrowRight size={15} aria-hidden className="rtl:rotate-180" /></Link>
            </section>
        )}
        </div>
      </div>
    </div>
  );
}

export async function FamilyPage({ fam: en, t, lang }: { fam: Family; t: Dict; lang: Locale }) {
  const meta = await kitStrings(lang, "meta");
  const fam = localizeFamily(en, meta);
  const tools = kitOf(fam.id);
  return (
    <div data-cat={FAMILY_TINT[fam.id]} className="tp">
      <KitSide fam={fam} lang={lang} s={meta} />
      <div className="tp-main">
        <header className="tp-head">
          <nav aria-label={t["nav.breadcrumb"]} className="tp-crumbs"><Link href={`/${lang}`}>{t["nav.allTools"]}</Link></nav>
          <h1 className="tp-title">{kui(meta, "page.famH1", { family: fam.name }, lang)}</h1>
          <p className="tp-lede">{kui(meta, "page.famLede", { blurb: fam.blurb, n: tools.length }, lang)}</p>
        </header>
        <div className="tp-work">
          <KitSearch tools={tools.map((x) => localizeMeta(kitMeta(x), meta))} families={[fam]} compact lang={kitLang(lang)} ui={uiStrings(meta, "search.", "page.")} />
        </div>
      </div>
    </div>
  );
}

// The home page's "everything else" section: every family, searchable.
export function KitHome() {
  return <KitSearch tools={KIT.map(kitMeta)} families={FAMILIES} lang="en" ui={{}} />;
}
