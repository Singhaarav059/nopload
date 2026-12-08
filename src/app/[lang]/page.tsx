import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ToolIndex } from "@/components/tools/ToolIndex";
import { KIT_LISTED as KIT, FAMILIES, kitMeta, kitBySlug } from "@/lib/kit";
import { kitStrings, localizeFamily, localizeMeta, uiStrings } from "@/lib/kit/i18n";
import { kitLang } from "@/components/kit/KitPages";
import { SUGGEST, suggestionsFor, type Kind } from "@/components/kit/handoff";
import { format } from "@/lib/i18n/dictionary";
import { HeroDrop } from "@/components/HeroDrop";
import { HomeBoard } from "@/components/HomeBoard";
import { OpenFab } from "@/components/OpenFab";
import { Greeting } from "@/components/Greeting";
import { getDictionary } from "@/lib/i18n/dictionary";
import { hasLocale } from "@/lib/i18n/locales";
import { TOOLS, descKey, toolById, type ToolId } from "@/lib/tools";
import { STATIC } from "@/lib/mode";
import { FaqIndex } from "@/components/home2/Sections";
import { HeroSearch } from "@/components/home2/HeroSearch";
import { Folders, type FolderData } from "@/components/tactile/Folders";
import { RecentDesk } from "@/components/tactile/RecentDesk";
import { LiveDemo, PrivacyProof } from "@/components/bench/Live";
import { LOCALES } from "@/lib/i18n/locales";
import { rampOf } from "@/lib/ramps";
import { HueStack } from "@/components/HueStack";
import { iconFor } from "@/lib/iconfor";
import { FOLDER_COLOUR, FOLDER_ORDER } from "@/components/tactile/colours";
import { BRAND } from "@/lib/brand";
import { pageMetadata, pageUrl } from "@/lib/seo";

// The kit tools the desk can offer for a dropped file (src/components/kit/handoff.ts):
// only these, not the whole kit, go to the page.
const kitPicks = [...new Set((Object.keys(SUGGEST) as Kind[]).flatMap(suggestionsFor))].flatMap((slug) => {
  const k = kitBySlug(slug);
  return k ? [{ slug, name: k.name, desc: k.desc, family: k.family }] : [];
});

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const t = await getDictionary(lang);
  return pageMetadata({ lang, title: `${BRAND.name}: ${t["home.allTitle"]}`, description: format(t["home.allSubtitle"], { n: TOOLS.length + KIT.length }) });
}

// What people come to do, in plain words, each straight to its tool: for
// anyone who doesn't know the tools' names. The names stay searchable below.
const GOALS: [string, ToolId][] = [
  ["smaller", "compress"], ["join", "merge"], ["photos", "jpgToPdf"], ["sign", "sign"],
  ["editText", "edit"], ["toWord", "pdfToWord"], ["fill", "forms"], ["exam", "examKit"],
];

// The PDF tools the PDF folder fans out first (docs/design/tactile/b.html).
const PDF_FAN: ToolId[] = ["merge", "compress", "split", "pdfToWord", "sign"];

// The home page (Bench, 12-08; docs/design/glass concept 1, made honest). The hero:
// what the kit is, the big search with Select a file and the plain-words goals,
// beside the bench, where a dropped file lights up the tools that open it. Then
// the twelve families as folders (PDF comes open, its tools fanned out), a bento
// of real parts (tools by family counted from the registry, a live word counter,
// the live upload count, recent files, the languages), every tool family by
// family (ToolIndex, in the HTML) and the questions.
export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const [t, kitMetaStrings] = await Promise.all([getDictionary(lang), kitStrings(lang, "meta")]);
  const total = TOOLS.length + KIT.length;
  const families = FAMILIES.map(({ id, slug, name, blurb }) => ({ ...localizeFamily({ id, slug, name, blurb }, kitMetaStrings), colour: FOLDER_COLOUR[id][0], n: KIT.filter((k) => k.family === id).length + (id === "pdf" ? TOOLS.length : 0) }));
  families.sort((a, b) => FOLDER_ORDER.indexOf(a.id) - FOLDER_ORDER.indexOf(b.id));

  // The directory below previews eight tools per family; only those go into the page (the full search
  // list is /kit-index/<lang>.json, fetched on the first search). Same order as ToolIndex's preview.
  const directoryPreview = FAMILIES.flatMap(({ id }) => {
    const all = KIT.filter((k) => k.family === id);
    const pick = id === "pdf" ? all : [...all.filter((k) => k.featured), ...all.filter((k) => !k.featured)];
    return pick.slice(0, 8).map((x) => { const m = localizeMeta(kitMeta(x), kitMetaStrings); return { ...m, keywords: undefined }; });
  });
  const faq = ([1, 2, 3, 4, 5, 6, 7, 8] as const).map((n) => ({ q: t[`faq.q${n}` as keyof typeof t], a: n === 1 && STATIC ? t["faq.a1Local"] : t[`faq.a${n}` as keyof typeof t] }));

  // The folders: each family's colours, its count, its first five tools as cards, and where "See all" goes.
  const kitAt = kitLang(lang);
  const folders: FolderData[] = families.map((f) => {
    const [c, d, tc] = FOLDER_COLOUR[f.id];
    const tools = f.id === "pdf"
      ? PDF_FAN.map((id) => {
        const x = toolById(id);
        return { key: x.slug, name: t[`tool.${id}.name` as keyof typeof t], desc: t[descKey(x) as keyof typeof t], href: pageUrl(lang, `/${x.slug}`), icon: iconFor(x.slug) };
      })
      : [...KIT.filter((k) => k.family === f.id && k.featured), ...KIT.filter((k) => k.family === f.id && !k.featured)].slice(0, 5).map((x) => {
        const m = localizeMeta(kitMeta(x), kitMetaStrings);
        return { key: x.slug, name: m.name, desc: m.desc, href: `/${kitAt}/${x.slug}`, icon: iconFor(x.slug, x.family) };
      });
    // The PDF family's own page lists every PDF tool; where the kit's pages are only in English, its directory section does.
    const href = f.id === "pdf" && kitAt !== lang ? `/${lang}#family-pdf` : `/${kitAt}/${f.slug}`;
    return { id: f.id, name: f.id === "pdf" ? "PDF" : f.name, n: f.n, c, d, tc, href, tools };
  });

  const maxN = Math.max(...folders.map((f) => f.n));
  // The live demo is the Word Counter, as the kit lists it in this language.
  const wc = kitBySlug("word-counter");
  const demo = wc ? { name: localizeMeta(kitMeta(wc), kitMetaStrings).name, href: `/${kitAt}/${wc.slug}` } : null;

  return (
    <div className="home h2 tk-home">
      <div data-app-only className="hero-copy">
        <p className="mb-1"><Greeting /></p>
        <h1 data-app-title className="hero-title">{t["app.hello"]}</h1>
        <div className="mt-4"><OpenFab /></div>
      </div>

      <div data-web-only>
        <section className="b-hero home-hero" data-ramp="sapphire" aria-labelledby="hc-title">
          <HueStack />
          <div className="b-hero-copy">
            <h1 id="hc-title" className="tk-h1">{t["home.allTitle"]}</h1>
            <p className="b-lede">{format(t["home.allSubtitle"], { n: total })}</p>
            <div className="tk-hs-wrap">
              <HeroSearch label={t["home.searchPlaceholder"]} placeholder={`${t["home.searchPlaceholder"]} (${total})`} chooseLabel={t["ws.selectOne"]}
                kitIndex={`/kit-index/${lang}.json`} pdf={TOOLS.map((x) => ({ name: t[`tool.${x.id}.name` as keyof typeof t], desc: t[descKey(x) as keyof typeof t], href: pageUrl(lang, `/${x.slug}`) }))} />
            </div>
            <nav aria-labelledby="home-goals" className="home-goals tk-acts">
              <h2 id="home-goals" className="sr-only">{t["home.goalsTitle"]}</h2>
              <ol className="home-goals-list">
                {GOALS.map(([goal, id]) => {
                  const tool = toolById(id);
                  return <li key={goal}><Link href={pageUrl(lang, `/${tool.slug}`)} className="home-goal" data-goal={goal}><span className="home-goal-label">{t[`goal.${goal}` as keyof typeof t]}</span></Link></li>;
                })}
              </ol>
            </nav>
          </div>
          <div className="b-bench"><HeroDrop total={total} kit={kitPicks} /></div>
        </section>

        <section className="tk-sec" aria-labelledby="tk-folders">
          <div className="tk-lbl"><h2 id="tk-folders">{t["home.folders"]}</h2><span>{format(t["home.foldersCount"], { f: families.length, n: total })}</span></div>
          <Folders folders={folders} toolsWord={t["home.toolsWord"]} seeAll={t["home.seeAll"]} closeLabel={t["home.closeFolder"]} />
        </section>

        <div id="tk-below">
          <section className="tk-sec" aria-labelledby="b-bento-h">
            <div className="tk-lbl"><h2 id="b-bento-h">{t["home.benchTitle"]}</h2></div>
            <div className="b-bento">
              <section className="b-tile b-fams" data-ramp="sapphire" aria-labelledby="b-fams-h">
                <div className="b-tile-h"><h3 id="b-fams-h">{t["home.byFamily"]}</h3><span>{total}</span></div>
                <ol className="b-bars">
                  {[...folders].sort((x, y) => y.n - x.n).map((f) => (
                    <li key={f.id}>
                      <a href={f.href} className="b-bar" data-ramp={rampOf(f.id)} style={{ "--w": `${Math.round((f.n / maxN) * 100)}%` } as React.CSSProperties}>
                        <i className="b-dot" aria-hidden />
                        <span className="b-bar-name" lang={f.id === "pdf" ? undefined : "en"}>{f.name}</span>
                        <span className="b-bar-n">{f.n}</span>
                        <span className="b-bar-track" aria-hidden><span className="b-bar-fill" /></span>
                      </a>
                    </li>
                  ))}
                </ol>
              </section>
              {demo && <LiveDemo href={demo.href} title={demo.name} />}
              <PrivacyProof />
              <section className="b-tile b-recent" data-ramp="arctic" aria-labelledby="tk-recent">
                <div className="b-tile-h"><h3 id="tk-recent">{t["home.recentDevice"]}</h3></div>
                <div className="tk-recent"><RecentDesk /></div>
              </section>
              <section className="b-tile b-langs" data-ramp="amethyst" aria-labelledby="b-langs-h">
                <div className="b-tile-h"><h3 id="b-langs-h">{format(t["home.langTitle"], { n: LOCALES.length })}</h3></div>
                <ul className="b-langs-list">
                  {LOCALES.map((l) => <li key={l.code}><a href={`/${l.code}`} hrefLang={l.code} lang={l.code} aria-current={l.code === lang ? "true" : undefined}>{l.name}</a></li>)}
                </ul>
              </section>
            </div>
          </section>
        </div>
      </div>

      <div data-app-only><HomeBoard /></div>

      <div id="tools" data-home-tools className="home-tools tk-dir">
        <div data-web-only className="tk-lbl"><h2>{t["home.everyTool"]}</h2><span>{format(t["home.foldersCount"], { f: families.length, n: total })}</span></div>
        <ToolIndex kit={directoryPreview} kitIndex={`/kit-index/${lang}.json`} families={families} kitUi={uiStrings(kitMetaStrings, "page.", "index.")} kitAt={kitLang(lang)} />
      </div>

      <div data-web-only><FaqIndex title={t["faq.title"]} items={faq} /></div>
    </div>
  );
}
