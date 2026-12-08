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
import { DeskDate } from "@/components/tactile/DeskDate";
import { RecentDesk } from "@/components/tactile/RecentDesk";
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

// The home page (Tactile, 12-07): a new-tab page on the desk. Today's date,
// one question, the big search with Select a file, the plain-words goals;
// the twelve families as coloured folders (PDF comes open, its tools fanned
// out as paper cards); what was opened lately on this device beside the tray
// a file can be dropped on; then every tool, family by family (ToolIndex, in
// the HTML), and the questions.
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

  return (
    <div className="home h2 tk-home">
      <div data-app-only className="hero-copy">
        <p className="mb-1"><Greeting /></p>
        <h1 data-app-title className="hero-title">{t["app.hello"]}</h1>
        <div className="mt-4"><OpenFab /></div>
      </div>

      <div data-web-only>
        <section className="tk-hero home-hero" aria-labelledby="hc-title">
          <p className="tk-date"><DeskDate /></p>
          <h1 id="hc-title" className="tk-h1">{t["home.deskTitle"]}</h1>
          <div className="tk-hs-wrap">
            <div className="tk-hs-stack" aria-hidden><i /><i /></div>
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
        </section>

        <section className="tk-sec" aria-labelledby="tk-folders">
          <div className="tk-lbl"><h2 id="tk-folders">{t["home.folders"]}</h2><span>{format(t["home.foldersCount"], { f: families.length, n: total })}</span></div>
          <Folders folders={folders} toolsWord={t["home.toolsWord"]} seeAll={t["home.seeAll"]} closeLabel={t["home.closeFolder"]} />
        </section>

        <div id="tk-below">
          <section className="tk-sec" aria-labelledby="tk-recent">
            <div className="tk-lbl"><h2 id="tk-recent">{t["home.recentDevice"]}</h2></div>
            <div className="tk-recent">
              <div className="tk-tray"><HeroDrop total={total} kit={kitPicks} /></div>
              <RecentDesk />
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
