import type { Metadata } from "next";
import { Fragment, Suspense } from "react";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ArrowRight, Plus } from "lucide-react";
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
import { Underline } from "@/components/Doodles";
import { Still } from "@/components/Still";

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
          <nav aria-label={t["nav.breadcrumb"]} className="tp-crumbs">
            <Link href={`/${lang}`}>{t["nav.allTools"]}</Link>
          </nav>
          <h1 className="tp-title">{intent.title[lang]}<Underline className="tp-underline" /></h1>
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

// Each page about the site gets the icon that fits it best.
const INFO_STILL: Partial<Record<Info, string>> = {
  about: "kit-utilities", features: "organize", security: "protect", privacy: "sanitize", faq: "chat",
  guide: "view", terms: "sign", cookies: "kit-security", licenses: "kit-developer",
};

function InfoPage({ slug, t, lang }: { slug: Info; t: Dict; lang: Locale }) {
  const k = (s: string, vars?: Record<string, string | number>) => format(t[s as DictKey] ?? s, vars);
  const group = INFO_GROUPS.find((g) => g.links.some(([s]) => s === slug));
  const wrap = (title: string, body: React.ReactNode, subtitle?: string) => (
    <div className="doc">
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
          <span data-web-only className="tp-head-still" aria-hidden><Still id={INFO_STILL[slug] ?? "kit-files"} className="tp-glyph gl-live" /></span>
          <div className="tp-head-copy">
            <nav data-web-only aria-label={t["nav.breadcrumb"]} className="tp-crumbs">
              <Link href={`/${lang}`}>{BRAND.name}</Link>
              {group && <><span aria-hidden>/</span><span>{t[group.title]}</span></>}
            </nav>
            <h1 className="tp-title">{title}<Underline className="tp-underline" /></h1>
            {subtitle && <p className="tp-lede">{subtitle}</p>}
          </div>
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
          <ol className="tp-steps-list doc-check-list">
            {[1, 2, 3, 4].map((n) => <li key={n}><p>{k(`sec.check${n}`)}</p></li>)}
          </ol>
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
    return wrap(t["guide.title"], (
      <div className="doc-sections">
        {CATEGORIES.map((c) => (
          <section key={c.id} id={c.id} className="doc-guide">
            <h2 className="doc-h2">{k(`cat.${c.id}`)}</h2>
            <ul className="doc-guide-list">
              {TOOLS.filter((x) => x.category === c.id).map((tool) => (
                <li key={tool.id}>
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
        ))}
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
// writes next to their licence texts. Names and versions are isolated (<bdi>)
// so they read left to right on right-to-left pages.
function Licenses({ wrap, t }: { wrap: (title: string, body: React.ReactNode, subtitle?: string) => React.ReactNode; t: Dict }) {
  const { components, libraries, librariesFile } = readLicenses();
  const link = "underline decoration-line-strong underline-offset-2 transition-colors hover:text-ink";
  // A package name stays on one line: broken at its "/", it reads as two names.
  const nameLink = `${link} whitespace-nowrap`;
  return wrap(t["lic.title"], (
    <div className="doc-sections">
      <section>
        <h2 className="doc-h2">{t["lic.components"]}</h2>
        <ul className="divide-y divide-line border-y border-line">
          {components.map((c) => (
            <li key={c.name} className="py-5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                <h3 className="text-[16px] font-medium tracking-[-0.01em]">{c.name}</h3>
                <a href={`${LICENSES_URL}${c.file}`} className={`tap-line text-[14px] text-ink-2 ${link}`}>{t["lic.text"]}</a>
              </div>
              {c.includes.map((i) => (
                <p key={i.name} className="mt-1 text-[15px] text-ink-2">
                  <bdi>{i.name} · {i.license}</bdi> · <a href={i.source} className={link}>{t["foot.source"]}</a>
                </p>
              ))}
              {c.packages.length > 0 && (
                <p className="mt-1 text-[13px] leading-relaxed text-muted">
                  {/* Each package wraps as one piece: a link split over two lines
                      covers the names beside it. */}
                  {c.packages.map((p, n) => (
                    <Fragment key={p.name}>
                      {n > 0 && " "}
                      <span className="inline-block max-w-full break-words">
                        <bdi><a href={p.source} className={nameLink}>{p.name}</a> {p.version} ({p.license})</bdi>{n < c.packages.length - 1 && ","}
                      </span>
                    </Fragment>
                  ))}
                </p>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-4 max-w-[64ch] text-pretty text-[15px] leading-relaxed text-ink-2">{t["lic.mpl"]}</p>
        <p className="mt-3 max-w-[64ch] text-pretty text-[15px] leading-relaxed text-ink-2">{t["lic.lgpl"]}</p>
      </section>
      <section>
        <h2 className="doc-h2">{t["lic.libraries"]}</h2>
        <p className="max-w-[64ch] text-pretty text-[15px] leading-relaxed text-ink-2">
          {t["lic.librariesBody"]} <a href={`${LICENSES_URL}${librariesFile}`} className={link}>{t["lic.text"]}</a>
        </p>
        <ul className="mt-5 gap-x-8 text-[13px] leading-relaxed text-muted sm:columns-2 lg:columns-3">
          {libraries.map((l) => (
            <li key={`${l.name}@${l.version}`} className="break-inside-avoid">
              <bdi><a href={l.source} className={nameLink}>{l.name}</a> {l.version} ({l.license})</bdi>
            </li>
          ))}
        </ul>
      </section>
      {REPO_URL && <a href={REPO_URL} className="btn btn-quiet">{format(t["lic.own"], { brand: BRAND.name })}</a>}
    </div>
  ), format(t["lic.subtitle"], { brand: BRAND.name }));
}
