import type { Metadata } from "next";
import { PageMark } from "@/components/PageMark";
import { HueStack } from "@/components/HueStack";
import { Suspense } from "react";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ArrowRight, BookOpen, Cookie, Plus, FileText, Info as InfoIcon, LayoutGrid, Lock, MessageCircleQuestion, Scale, ShieldCheck, ScrollText, Network, WifiOff, Gauge, type LucideIcon } from "lucide-react";
import { ToolIcon } from "@/components/ToolIcon";
import { toolText } from "@/components/ToolContent";
import { getDictionary, format, type Dict, type DictKey } from "@/lib/i18n/dictionary";
import { hasLocale, LOCALE_CODES, type Locale } from "@/lib/i18n/locales";
import { CATEGORIES, LIMITS, TOOLS, descKey, toolById, type Tool } from "@/lib/tools";
import { LEGAL, LEGAL_UPDATED } from "@/lib/legal";
import { BRAND, OPERATOR } from "@/lib/brand";
import { readLicenses, LICENSES_URL } from "@/lib/licenses";
import { REPO_URL, STATIC } from "@/lib/mode";
import { pageOf } from "@/lib/pages";
import { INFO, OG_SIZE, pageMetadata, pageUrl, searchText, type Info } from "@/lib/seo";
import { localSlug, movedTo } from "@/lib/i18n/slugs";
import { INTENTS, type Intent } from "@/lib/intents";
import { LANDINGS } from "@/lib/landings";
import { LandingPage, landingText } from "@/components/LandingPage";
import { KIT, KIT_LISTED, FAMILIES, kitOf } from "@/lib/kit";
import { KitToolPage, FamilyPage, kitLang } from "@/components/kit/KitPages";
import { kitStrings, kui, localizeFamily, localizeMeta } from "@/lib/kit/i18n";
import { ToolPageView } from "@/components/tools/ToolPageView";
import { LicLibraries } from "@/components/LicLibraries";
import { fillAttrs, fillCols } from "@/lib/fill";

// Tools and intent pages at their slugs in each language; the old English
// slugs are redirects (scripts/static-extras.mjs, src/proxy.server.ts).
export function generateStaticParams() {
  const slugs = [...TOOLS.map((t) => t.slug), ...INTENTS.map((i) => i.slug), ...LANDINGS.map((l) => l.slug), ...INFO];
  // The kit (src/lib/kit) is built under /en only. The server build renders its
  // other languages when first asked (see kitLang); the static build links to /en.
  // A kit tool that shares a main tool's slug (pdf-viewer) is shown as the main tool.
  const kit = [...KIT.map((t) => t.slug), ...FAMILIES.map((f) => f.slug)].filter((slug) => !slugs.includes(slug)).map((slug) => ({ lang: "en", slug }));
  return [...LOCALE_CODES.flatMap((lang) => slugs.map((slug) => ({ lang, slug: localSlug(slug, lang) }))), ...kit];
}

// A kit tool's search snippet: its line and the promise (`full`, in the
// page's language), within the 160 characters search results show. A long
// line goes without the promise, and one still too long is cut at a word.
function kitSnippet(full: string, desc: string) {
  if (full.length <= 160) return full;
  if (desc.length < 160) return `${desc}.`;
  return `${desc.slice(0, 159).replace(/[\s,;:.]+\S*$/, "")}…`;
}

function infoTitle(slug: Info, t: Dict) {
  if (slug === "privacy" || slug === "terms" || slug === "cookies") return LEGAL[slug].title;
  const key = { features: "feat.title", faq: "faq.title", security: "sec.title", about: "about.title", guide: "guide.title", licenses: "lic.title" }[slug] as DictKey;
  return t[key];
}

// A line for search results and link previews.
function infoDescription(slug: Info, t: Dict) {
  if (slug === "privacy" || slug === "terms" || slug === "cookies") return LEGAL[slug].intro;
  if (slug === "about") return format(t["about.b1"], { brand: BRAND.name });
  if (slug === "licenses") return format(t["lic.subtitle"], { brand: BRAND.name });
  if (slug === "faq") return format(t["home.allSubtitle"], { n: TOOLS.length + KIT_LISTED.length });
  const key = { features: "feat.subtitle", security: "sec.subtitle", guide: "guide.subtitle" }[slug] as DictKey;
  return t[key];
}

export async function generateMetadata({ params }: PageProps<"/[lang]/[slug]">): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) return {};
  const t = await getDictionary(lang);
  const { en, tool, intent, landing, info, kit, family } = pageOf(lang, slug);
  if (!tool && (kit || family)) {
    const here = kitLang(lang);
    const meta = await kitStrings(here, "meta");
    const k = kit && localizeMeta(kit, meta), f = family && localizeFamily(family, meta);
    const title = k ? kui(meta, "page.title", { name: k.name }, here) : kui(meta, "page.famTitle", { family: f!.name }, here);
    // A family's blurb alone is too short for a search snippet; the count and the promise fill it out.
    const description = k ? kitSnippet(kui(meta, "page.desc", { desc: k.desc }, here), k.desc) : kui(meta, "page.famDesc", { blurb: f!.blurb, n: kitOf(f!.id).length }, here);
    // The server build has the kit in every language; the static one only under /en.
    if (!STATIC) return { ...searchText(title, description), ...pageMetadata({ lang, path: `/${en}`, title, description }) };
    const images = [{ url: "/og/home.png", ...OG_SIZE }];
    return { ...searchText(title, description), alternates: { canonical: `/en/${en}` }, openGraph: { title, description, url: `/en/${en}`, images }, twitter: { card: "summary_large_image", title, description, images } };
  }
  if (tool) {
    // Tools without their own search title and description use their name and summary.
    const title = toolText(t, tool, "title") || t[`tool.${tool.id}.name` as DictKey];
    const description = toolText(t, tool, "meta") || t[descKey(tool) as DictKey];
    return { ...searchText(title, description), ...pageMetadata({ lang, path: `/${en}`, title, description, image: tool.slug }) };
  }
  if (intent) {
    const title = intent.title[lang];
    const description = intentDescription(intent, t);
    return { ...searchText(title, description), ...pageMetadata({ lang, path: `/${en}`, title, description }) };
  }
  if (landing) {
    const title = landingText(t, landing, "title");
    const description = landingText(t, landing, "meta");
    return { ...searchText(title, description), ...pageMetadata({ lang, path: `/${en}`, title, description, image: toolById(landing.tool).slug }) };
  }
  if (info) {
    const title = infoTitle(info, t);
    const description = infoDescription(info, t);
    return { ...searchText(title, description), ...pageMetadata({ lang, path: `/${en}`, title, description }) };
  }
  return {};
}

// Params are read inside a Suspense boundary so navigations between tools
// can show the shared shell instantly while the page content resolves.
// The static build has no navigations to wait for: every page is a file, so
// its content goes in the HTML as it is, readable before any script runs.
export default function SlugPage({ params }: PageProps<"/[lang]/[slug]">) {
  if (STATIC) return <SlugContent params={params} />;
  return (
    <Suspense fallback={<div className="min-h-[70vh]" />}>
      <SlugContent params={params} />
    </Suspense>
  );
}

async function SlugContent({ params }: { params: PageProps<"/[lang]/[slug]">["params"] }) {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) notFound();
  // The server build's proxy redirects old addresses first; this is a fallback.
  const moved = movedTo(slug, lang);
  if (moved) permanentRedirect(moved);
  const t = await getDictionary(lang);
  const { tool, intent, landing, info, kit, family } = pageOf(lang, slug);
  if (tool) return <ToolPage tool={tool} t={t} lang={lang} />;
  if (kit) return <KitToolPage tool={kit} t={t} lang={lang} />;
  if (family) return <FamilyPage fam={family} t={t} lang={lang} />;
  if (intent) return <IntentPage intent={intent} t={t} lang={lang} />;
  if (landing) return <LandingPage intent={landing} t={t} lang={lang} />;
  if (info) return <InfoPage slug={info} t={t} lang={lang} />;
  notFound();
}

function ToolPage({ tool, t, lang }: { tool: Tool; t: Dict; lang: Locale }) {
  return <ToolPageView tool={tool} t={t} lang={lang} />;
}

// A search-intent page (src/lib/intents.ts): the tools that answer one
// search, each with its own introduction and a link to it.
const toolsOf = (intent: Intent) => intent.tools.map((id) => TOOLS.find((x) => x.id === id)!);
const intentDescription = (intent: Intent, t: Dict) => toolsOf(intent).map((x) => t[`tool.${x.id}.name` as DictKey]).join(", ");

function IntentPage({ intent, t, lang }: { intent: Intent; t: Dict; lang: Locale }) {
  const k = (s: string) => t[s as DictKey];
  return (
    <div className="doc doc-wide">
      <div className="tp-main">
        <header className="tp-head">
          <HueStack />
          <nav aria-label={t["nav.breadcrumb"]} className="tp-crumbs">
            <Link href={`/${lang}`}>{t["nav.allTools"]}</Link>
          </nav>
          <h1 className="tp-title">{intent.title[lang]}</h1>
          <p className="tp-lede">{intentDescription(intent, t)}</p>
        </header>
        <ul className="doc-tools">
          {toolsOf(intent).map((tool) => (
            <li key={tool.id} className="doc-tool">
              <ToolIcon tool={tool} size={36} />
              <div className="min-w-0">
                <h2 className="doc-tool-name">
                  <Link href={pageUrl(lang, `/${tool.slug}`)}>{k(`tool.${tool.id}.name`)}</Link>
                </h2>
                <p className="doc-tool-desc">{k(`tool.${tool.id}.desc`)}</p>
                <p className="doc-tool-body">{toolText(t, tool, "intro")}</p>
                <Link href={pageUrl(lang, `/${tool.slug}`)} className="home-link">
                  {t["guide.open"]} <ArrowRight size={15} className="rtl:rotate-180" />
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// The pages about the site share one layout: a sidebar of all of them (as a
// tool page lists its tools) beside the page, set as a document.
const INFO_GROUPS: { title: DictKey; links: [Info, DictKey][] }[] = [
  { title: "foot.company", links: [["about", "foot.about"], ["features", "foot.features"], ["security", "foot.security"]] },
  { title: "foot.help", links: [["faq", "foot.faq"], ["guide", "foot.guide"]] },
  { title: "foot.legal", links: [["privacy", "foot.privacy"], ["terms", "foot.terms"], ["cookies", "foot.cookies"], ["licenses", "foot.licenses"]] },
];

// Each page about the site gets its line icon on a paper tile (PageMark.tsx).
const READ: Info[] = ["about", "faq", "security", "privacy", "terms", "cookies"];

const INFO_ICON: Partial<Record<Info, LucideIcon>> = { about: InfoIcon, features: LayoutGrid, security: ShieldCheck, privacy: Lock, faq: MessageCircleQuestion, guide: BookOpen, terms: FileText, cookies: Cookie, licenses: Scale };

function InfoPage({ slug, t, lang }: { slug: Info; t: Dict; lang: Locale }) {
  const k = (s: string, vars?: Record<string, string | number>) => format(t[s as DictKey] ?? s, vars);
  const group = INFO_GROUPS.find((g) => g.links.some(([s]) => s === slug));
  // Reading pages (prose, questions) keep one narrow column, header included,
  // so no half of the card sits empty beside the text; lists and grids take the full width.
  const wrap = (title: string, body: React.ReactNode, subtitle?: string, actions?: React.ReactNode) => (
    <div className={READ.includes(slug) ? "doc doc-read" : "doc"}>
      <aside data-web-only className="tp-side" aria-label={t["foot.help"]}>
        {INFO_GROUPS.map((g) => (
          <div key={g.title} className="tp-side-group">
            <p className="tp-side-title">{t[g.title]}</p>
            <ul>
              {g.links.map(([s, label]) => (
                <li key={s}>
                  <Link href={pageUrl(lang, `/${s}`)} aria-current={s === slug ? "page" : undefined} className="tp-side-link">{t[label]}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </aside>
      <div className="tp-main doc-main">
        <header className="tp-head">
          <PageMark icon={INFO_ICON[slug] ?? FileText} />
          <div className="tp-head-copy">
            <nav data-web-only aria-label={t["nav.breadcrumb"]} className="tp-crumbs">
              <Link href={`/${lang}`}>{BRAND.name}</Link>
              {group && <><span aria-hidden>/</span><span>{t[group.title]}</span></>}
            </nav>
            <h1 className="tp-title">{title}</h1>
            {subtitle && <p className="tp-lede">{subtitle}</p>}
          </div>
          {actions ? <div className="doc-head-acts">{actions}</div> : <HueStack />}
        </header>
        <div className="doc-body">{body}</div>
      </div>
    </div>
  );

  if (slug === "features") {
    return wrap(t["feat.title"], (
      <ol className="doc-feats">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => (
          <li key={n} className="doc-feat">
            <h2 className="doc-feat-title">{k(`feat.f${n}t`)}</h2>
            <p className="doc-feat-body">{k(`feat.f${n}b`)}</p>
          </li>
        ))}
      </ol>
    ), t["feat.subtitle"]);
  }
  if (slug === "faq") {
    return wrap(t["faq.title"], (
      <div className="tp-faqs">
        {/* The static build has no server (question 1). */}
        {(STATIC ? [2, 3, 4, 5, 6, 7, 8] : [1, 2, 3, 4, 5, 6, 7, 8]).map((n) => (
          <details key={n} className="doc-faq group">
            <summary>
              {k(`faq.q${n}`)}
              <Plus size={16} aria-hidden className="doc-faq-icon" />
            </summary>
            <p>{k(STATIC && n === 1 ? "faq.a1Local" : `faq.a${n}`, { mb: LIMITS.mb })}</p>
          </details>
        ))}
      </div>
    ));
  }
  if (slug === "security") {
    return wrap(t["sec.title"], (
      <div className="doc-sections">
        {/* Server processing only exists on a server. */}
        {(STATIC ? [1, 4] : [1, 2, 4]).map((n) => (
          <section key={n}>
            <h2 className="doc-h2">{k(`sec.h${n}`)}</h2>
            <p className="doc-p">{k(`sec.b${n}`)}</p>
          </section>
        ))}
        <section id="check" className="doc-check">
          <h2 className="doc-h2">{t["sec.checkTitle"]}</h2>
          {/* four independent ways to check, so no arrows between them; each with its own mark */}
          <ul className="sec-checks">
            {([[1, ScrollText], [2, Network], [3, WifiOff], [4, Gauge]] as const).map(([n, Icon]) => (
              <li key={n} className="sec-check">
                <span className="sec-check-ico" aria-hidden><Icon size={20} strokeWidth={1.75} /></span>
                <p>{k(`sec.check${n}`)}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    ), t["sec.subtitle"]);
  }
  if (slug === "about") {
    // Contact: the contact form on a server, the operator's address (once
    // set, see src/lib/brand.ts) in the static build.
    return wrap(t["about.title"], (
      <div className="doc-prose">
        {[1, 2, 3].map((n) => <p key={n}>{k(`about.b${n}`, { brand: BRAND.name })}</p>)}
        <div className="doc-acts">
          {(!STATIC || OPERATOR.contactHref.startsWith("mailto:")) && <Link href={`/${lang}/contact`} className="btn btn-quiet">{t["foot.contact"]}</Link>}
          {STATIC && OPERATOR.contactHref && !OPERATOR.contactHref.startsWith("mailto:") && <a href={OPERATOR.contactHref} className="btn btn-quiet">{t["foot.contact"]}</a>}
          {REPO_URL && <a href={`${REPO_URL}/issues`} className="btn btn-quiet">{t["about.report"]}</a>}
        </div>
      </div>
    ));
  }
  if (slug === "licenses") return <Licenses wrap={wrap} t={t} />;
  if (slug === "guide") {
    // Each family is a full-width group whose tools fill whole rows (lib/fill.ts).
    return wrap(t["guide.title"], (
      <div className="doc-groups">
        {CATEGORIES.map((c) => {
          const list = TOOLS.filter((x) => x.category === c.id);
          return (
            <section key={c.id} id={c.id} className="doc-guide" aria-labelledby={`g-${c.id}`}>
              <h2 id={`g-${c.id}`} className="doc-group-h">{k(`cat.${c.id}`)}<small>{list.length} {t["home.toolsWord"]}</small></h2>
              <ul className="doc-guide-list fill" {...fillCols(list.length)}>
                {list.map((tool, i) => (
                  <li key={tool.id} {...fillAttrs(i, list.length, undefined, true)}>
                    <Link href={pageUrl(lang, `/${tool.slug}`)} className="doc-guide-link">
                      <ToolIcon tool={tool} size={32} />
                      <span className="min-w-0 flex-1">
                        <span className="doc-guide-name">{k(`tool.${tool.id}.name`)}</span>
                        <span className="doc-guide-desc">{k(descKey(tool))}</span>
                      </span>
                      <ArrowRight size={15} aria-hidden className="doc-guide-go rtl:rotate-180" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    ), t["guide.subtitle"]);
  }
  const doc = LEGAL[slug];
  return wrap(doc.title, (
    <div className="legal" lang="en">
      {lang !== "en" && <p className="doc-note">{t["legal.englishOnly"]}</p>}
      <p className="doc-updated">{k("legal.updated", { date: LEGAL_UPDATED })}</p>
      <p className="mt-4 text-[17px]">{doc.intro}</p>
      {doc.sections.map((s) => (
        <section key={s.h} id={s.id}>
          <h2>{s.h}</h2>
          {s.p.map((p) => <p key={p}>{p}</p>)}
          {s.list && <ul>{s.list.map((li) => <li key={li}>{li}</li>)}</ul>}
          {s.link && <p>{s.link[0]} {s.link[2] ? <a href={s.link[2]}>{s.link[1]}</a> : s.link[1]}</p>}
        </section>
      ))}
    </div>
  ));
}

// Every component and library the site ships, from the list scripts/vendor.mjs
// writes next to their licence texts: the engines, models and fonts as cards,
// then every bundled library, grouped by licence and filterable. Names and
// versions are isolated (<bdi>) so they read left to right on right-to-left pages.
const LIC_NOTE: Record<string, DictKey> = { LibreOffice: "lic.mpl", libheif: "lic.lgpl" };
const LIC_GROUPS = ["MIT", "ISC", "BSD", "Apache-2.0", "MPL-2.0"];
const licGroup = (l: string) => (/^MIT\b/.test(l) ? "MIT" : l === "ISC" ? "ISC" : /^0?BSD/.test(l) ? "BSD" : LIC_GROUPS.includes(l) ? l : "other");

function Licenses({ wrap, t }: { wrap: (title: string, body: React.ReactNode, subtitle?: string, actions?: React.ReactNode) => React.ReactNode; t: Dict }) {
  const { components, libraries, librariesFile } = readLicenses();
  const libs = libraries.map((l) => ({ ...l, group: licGroup(l.license) }));
  const groups = [...LIC_GROUPS, "other"]
    .map((id) => ({ id, label: id === "other" ? t["lic.other"] : id, n: libs.filter((l) => l.group === id).length }))
    .filter((g) => g.n > 0)
    .sort((a, b) => (a.id === "other" ? 1 : b.id === "other" ? -1 : b.n - a.n))
    .map(({ id, label }) => ({ id, label }));
  const actions = REPO_URL ? <a href={REPO_URL} className="btn btn-primary">{format(t["lic.own"], { brand: BRAND.name })}</a> : null;
  return wrap(t["lic.title"], (
    <div className="doc-groups">
      <section aria-labelledby="lic-components">
        <h2 id="lic-components" className="doc-group-h">{t["lic.components"]}<small>{components.length}</small></h2>
        <ul className="lic-cards fill" {...fillCols(components.length)}>
          {components.map((c, i) => (
            <li key={c.name} className="lic-card" {...fillAttrs(i, components.length, undefined, true)}>
              <h3 className="lic-card-h">{c.name}</h3>
              {c.includes.map((x) => (
                <p key={x.name} className="lic-inc">
                  <bdi>{x.name}</bdi> <span className="lic-tag"><bdi>{x.license}</bdi></span> <a href={x.source} className="lic-a">{t["foot.source"]}</a>
                </p>
              ))}
              {c.packages.length > 0 && c.packages.length <= 3 && (
                <ul className="lic-pkgs">
                  {c.packages.map((p) => <li key={p.name}><bdi><a href={p.source} className="lic-lib">{p.name}</a> <span className="lic-ver">{p.version} · {p.license}</span></bdi></li>)}
                </ul>
              )}
              {c.packages.length > 3 && (
                <details className="lic-more">
                  <summary>{format(t["lic.packages"], { n: c.packages.length })}</summary>
                  <ul className="lic-pkgs">
                    {c.packages.map((p) => <li key={p.name}><bdi><a href={p.source} className="lic-lib">{p.name}</a> <span className="lic-ver">{p.version} · {p.license}</span></bdi></li>)}
                  </ul>
                </details>
              )}
              {LIC_NOTE[c.name] && <p className="lic-note">{t[LIC_NOTE[c.name]]}</p>}
              <a href={`${LICENSES_URL}${c.file}`} className="lic-a lic-card-foot">{t["lic.text"]}</a>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="lic-libraries">
        <h2 id="lic-libraries" className="doc-group-h">{t["lic.libraries"]}<small>{libs.length}</small></h2>
        <p className="lic-lede">
          {t["lic.librariesBody"]} <a href={`${LICENSES_URL}${librariesFile}`} className="lic-a">{t["lic.text"]}</a>
        </p>
        <LicLibraries libs={libs} groups={groups}
          labels={{ filter: t["lic.filter"], all: t["desk.all"], shown: t["desk.shown"], none: t["lic.none"], clear: t["nav.close"] }} />
      </section>
    </div>
  ), format(t["lic.subtitle"], { brand: BRAND.name }), actions);
}
