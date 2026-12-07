import Link from "next/link";
import { Sticker, MarkUnderline } from "@/components/home2/Stickers";
import { IntentLink } from "@/components/IntentLink";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { FamilyChip } from "./FamilyChip";
import { KitWorkspace } from "./KitWorkspace";
import { KitSearch } from "./KitSearch";
import { FAMILY_TINT, type FamilyId, type KitTool, type Family } from "@/lib/kit/types";
import { FAMILIES, KIT_LISTED, familyOf, kitBySlug, kitMeta, kitOf, pairsOf } from "@/lib/kit";
import type { Dict, DictKey } from "@/lib/i18n/dictionary";
import { TOOLS, descKey } from "@/lib/tools";
import { pageUrl } from "@/lib/seo";
import { DeskFamily, type DeskItem } from "@/components/tactile/DeskFamily";
import { FolderIcon } from "@/components/tactile/FolderIcon";
import { paperKind, tiltOf } from "@/components/tactile/Paper";
import { PILES, pileOf } from "@/components/tactile/piles";
import { FOLDER_COLOUR, NOTE_COLOUR } from "@/components/tactile/colours";
import type { Locale } from "@/lib/i18n/locales";
import { kitGuide } from "@/lib/kit/guide";
import { pagePhrases } from "@/lib/kit/phrases";
import { kitStrings, kui, localizeFamily, localizeMeta, localizeTool, toolStrings, uiStrings } from "@/lib/kit/i18n";
import { STATIC } from "@/lib/mode";
import { toolJsonLd } from "@/lib/seo";
import { Glyph } from "@/components/Glyph";
import { ToolStrip, around } from "@/components/tools/ToolStrip";
import { FAMILY_COLOUR } from "@/lib/palette";
const FAM_STK = { pdf: "pdf", images: "photo", design: "star", files: "zip", data: "bolt", developer: "bolt", text: "smile", utilities: "coffee", business: "done", social: "heart", security: "badge", media: "plane" } as const;

// Full editors (documents, sheets, slides, photos) take the whole width: no side tiles, no frame.
const WIDE = new Set(["docs", "sheet", "slideseditor", "imageeditor", "photo", "csv", "vframes", "playground", "redact"]);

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

export async function KitToolPage({ tool: en, t, lang }: { tool: KitTool; t: Dict; lang: Locale }) {
  const [meta, opts] = await Promise.all([kitStrings(lang, "meta"), kitStrings(lang, "opts")]);
  const s = { ...opts, ...meta };
  const tool = localizeTool(en, s);
  const fam = localizeFamily(familyOf(tool.family), meta);
  // A pair's page ("JPG to PNG") stands where its converter does.
  const home = en.under ?? en.slug;
  const related = kitOf(tool.family).filter((x) => x.slug !== home).slice(0, 12).map((x) => localizeMeta(kitMeta(x), meta));
  const siblings = kitOf(tool.family);
  const near = around(siblings, siblings.findIndex((x) => x.slug === home)).map((x) => localizeMeta(kitMeta(x), meta));
  const parent = en.under ? kitBySlug(en.under) : undefined;
  const pairs = pairsOf(home).filter((x) => x.slug !== en.slug && !x.alias).map((x) => localizeMeta(kitMeta(x), meta));
  const guide = kitGuide(tool, meta, lang);
  const ui = (k: Parameters<typeof kui>[1], v?: Record<string, string | number>) => kui(meta, k, v, lang);
  // Until the tool's code comes. A text tool shows its sample where the input will be: it's the
  // biggest thing on a phone's first screen, so the page counts as drawn with the HTML.
  const waiting = tool.input === "none" || tool.custom ? <div className="kw-skel" aria-hidden><i /><i /><i /><b /></div>
    : tool.input === "text" && tool.sample ? (
      <div className="kw-tskel" aria-hidden>
        {en.convert && <i />}
        <div className="card kw-area">
          <span className="kw-area-head"><span className="kw-area-label">{tool.inputLabel ?? ui("ws.input")}</span></span>
          <pre className="field font-mono text-[14px] leading-relaxed">{tool.sample.slice(0, 900)}</pre>
        </div>
      </div>
    ) : <div className="kw-shell"><span className="kw-shell-ico" aria-hidden /><p className="kw-shell-step">{guide.steps[0]}</p></div>;
  return (
    <div data-cat={FAMILY_TINT[tool.family]} className="tp tp-solo" style={{ "--fam": FAMILY_COLOUR[tool.family] } as React.CSSProperties}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toolJsonLd({ lang, slug: tool.slug, home: t["nav.allTools"], content: { name: tool.name, description: tool.desc, howTo: guide.howTo, steps: guide.steps, faq: guide.faq } }) }} />
      <div className="tp-main">
        <header className="tp-head" data-fam={tool.family}>
          <Sticker k={FAM_STK[tool.family as keyof typeof FAM_STK] ?? "star"} size={84} rot={-8} className="tp-stk" />
          <div className="tp-head-copy">
          <nav aria-label={t["nav.breadcrumb"]} className="tp-crumbs">
            <Link href={`/${lang}`}>{t["nav.allTools"]}</Link>
            <span aria-hidden>/</span>
            <Link href={kitHref(fam.slug, lang)}>{fam.name}</Link>
          </nav>
          <h1 className="tp-title">{tool.name}<MarkUnderline className="tp-mk" /></h1>
          <p className="tp-lede">{tool.desc}</p>
          <div className="tp-badges">
            <p className="tp-badge"><ShieldCheck size={15} strokeWidth={2} aria-hidden /> {t["home.privateBadge"]}</p>
          </div>
          </div>
        </header>

        <ToolStrip
          label={fam.name}
          items={near.map((r) => ({ key: r.slug, href: kitHref(r.slug, lang), name: r.name, glyph: { name: r.name, family: r.family, slug: r.slug } }))}
          all={{ href: kitHref(fam.slug, lang), label: ui("page.all", { n: siblings.length, family: famWord(fam.name, lang) }) }}
        />
        <div className={WIDE.has(tool.custom ?? "") ? "tp-bento tp-wide tp-bare" : tool.input === "two" ? "tp-bento tp-wide" : "tp-bento"}>
          <div className="tp-field">
            <div className="tp-work kw-slot">
              <KitWorkspace slug={tool.slug} family={tool.family} strings={toolStrings(en, meta, opts, pagePhrases(en))} wait={waiting} />
            </div>
          </div>
          {!(WIDE.has(tool.custom ?? "") || tool.input === "two") && <aside className="tp-tiles" aria-label={t["tp.private"]}>
            <div className="tp-tile tp-tile-tan"><p className="tp-tile-big">{t["privacy.zero"]}</p><p>{t["home.privateBadge"]}</p></div>
            <div className="tp-tile tp-tile-steps"><p className="tp-tile-h">{guide.howTo}</p><ol>{guide.steps.map((x, i) => <li key={i}>{x}</li>)}</ol></div>
            <div className="tp-tile tp-tile-ink"><ul><li>{t["home.promise1"].split(".")[0]}</li><li>{t["home.promise2"]}</li></ul></div>
          </aside>}
        </div>

        {pairs.length > 0 && (
          <nav className="tp-pairs" aria-label={ui("page.pairs")}>
            <h2 className="tp-pairs-title">{ui("page.pairs")}</h2>
            <ul>
              {parent && <li><Link href={kitHref(parent.slug, lang)} className="tp-pair tp-pair-all">{localizeMeta(kitMeta(parent), meta).name}</Link></li>}
              {pairs.map((x) => <li key={x.slug}><Link href={kitHref(x.slug, lang)} className="tp-pair">{x.name}</Link></li>)}
            </ul>
          </nav>
        )}

        <div className="tp-more">
          <details className="tp-details">
            <summary className="tp-details-sum">{ui("page.about", { name: tool.name })}</summary>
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
                <details key={q} className="tp-faq">
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </section>

          </details>

        {related.length > 0 && (
            <section className="tp-family">
              <header className="family-head">
                <h2 className="family-title">{ui("page.more", { family: famWord(fam.name, lang) })}</h2>
              </header>
              <ul className="cards">
                {related.map((r) => (
                  <li key={r.slug}>
                    <IntentLink href={kitHref(r.slug, lang)} className="tcard">
                      <Glyph of={{ name: r.name, family: r.family, slug: r.slug }} size={0} className="card-still" />
                      <span className="card-copy">
                        <span className="card-name">{r.name}</span>
                        <span className="card-desc">{r.desc}</span>
                      </span>
                    </IntentLink>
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

// A family's page (Tactile, 12-07): A's desk. The family's tools lie as paper
// objects in piles with sticky notes (DeskFamily), filterable. The PDF family
// carries the main PDF tools too.
export async function FamilyPage({ fam: en, t, lang }: { fam: Family; t: Dict; lang: Locale }) {
  const meta = await kitStrings(lang, "meta");
  const fam = localizeFamily(en, meta);
  const kit = kitOf(fam.id).map((x) => localizeMeta(kitMeta(x), meta));
  const main = fam.id === "pdf" ? TOOLS.map((x) => ({ key: x.slug, name: t[`tool.${x.id}.name` as DictKey], desc: t[descKey(x) as DictKey], href: pageUrl(lang, `/${x.slug}`) })) : [];
  const all = [...main, ...kit.map((x) => ({ key: x.slug, name: x.name, desc: x.desc, href: kitHref(x.slug, lang) }))];
  const items: DeskItem[] = all.map((x) => ({ ...x, kind: paperKind(x.key, x.name, fam.id), pile: pileOf(x.key, x.name), tilt: tiltOf(x.key) }));
  const piles = PILES.filter((id) => items.some((x) => x.pile === id)).map((id) => ({ id, label: t[`desk.pile.${id}` as DictKey] }));
  const [c, , tc] = FOLDER_COLOUR[fam.id];
  const name = fam.id === "pdf" ? "PDF" : fam.name;
  return (
    <div className="tk-page tk-fam" style={{ "--fam": c } as React.CSSProperties}>
      <header className="tk-fam-head">
        <nav aria-label={t["nav.breadcrumb"]} className="tk-crumbs"><Link href={`/${lang}`}>{t["nav.allTools"]}</Link><span aria-hidden>›</span><span>{name}</span></nav>
        <div className="tk-fam-title">
          <span className="tk-fam-folder" aria-hidden style={{ "--c": c, "--tc": tc } as React.CSSProperties}><FolderIcon id={fam.id} size={22} /></span>
          <div>
            <h1 className="tk-display tk-fam-h1">{fam.id === "pdf" ? name : kui(meta, "page.famH1", { family: fam.name }, lang)}</h1>
            <p className="tk-fam-lede">{kui(meta, "page.famLede", { blurb: fam.blurb, n: items.length }, lang)}</p>
          </div>
        </div>
      </header>
      <DeskFamily items={items} piles={piles} note={NOTE_COLOUR[fam.id] ?? "#FFE3B8"}
        labels={{ filter: t["desk.filter"], shown: t["desk.shown"], none: t["desk.none"], all: t["desk.all"], tools: t["home.toolsWord"], clear: t["nav.close"] }} />
    </div>
  );
}

// The home page's "everything else" section: every family, searchable.
export function KitHome() {
  return <KitSearch tools={KIT_LISTED.map(kitMeta)} families={FAMILIES} lang="en" ui={{}} />;
}
