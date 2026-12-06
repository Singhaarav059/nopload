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
import { FAMILY_COLOUR } from "@/lib/palette";
import { STATIC } from "@/lib/mode";
import { FamilyIcon } from "@/components/ember/FamilyIcon";
import { FaqIndex } from "@/components/home2/Sections";
import { HeroSearch } from "@/components/home2/HeroSearch";
import { Sticker, MarkCircle } from "@/components/home2/Stickers";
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

// The home page: a sun-yellow hero with the title, one line, the two actions
// and the drop card with the popular tools beside it; what people come to do;
// each family's section (ToolIndex, with its sticky search and family pills);
// the promise; workflows. Every tool shows its hand-drawn icon, and pen
// stickers and marker notes mark the way (home2/Stickers.tsx).
export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const [t, kitMetaStrings] = await Promise.all([getDictionary(lang), kitStrings(lang, "meta")]);
  const total = TOOLS.length + KIT.length;
  const families = FAMILIES.map(({ id, slug, name, blurb }) => ({ ...localizeFamily({ id, slug, name, blurb }, kitMetaStrings), colour: FAMILY_COLOUR[id], n: KIT.filter((k) => k.family === id).length + (id === "pdf" ? TOOLS.length : 0) }));
  families.sort((a, b) => (a.id === "pdf" ? -1 : b.id === "pdf" ? 1 : 0));

  const en = lang === "en";
  // The directory below previews eight tools per family; only those go into the page (the full search
  // list is /kit-index/<lang>.json, fetched on the first search). Same order as ToolIndex's preview.
  const directoryPreview = FAMILIES.flatMap(({ id }) => {
    const all = KIT.filter((k) => k.family === id);
    const pick = id === "pdf" ? all : [...all.filter((k) => k.featured), ...all.filter((k) => !k.featured)];
    return pick.slice(0, 8).map((x) => { const m = localizeMeta(kitMeta(x), kitMetaStrings); return { ...m, keywords: undefined }; });
  });
  const famHref = (f: { id: string; slug: string }) => (f.id === "pdf" ? `/${lang}#family-pdf` : `/en/${f.slug}`);
  const fam = (id: string) => families.find((f) => f.id === id)!;
  const faq = ([1, 2, 3, 4, 5, 6, 7, 8] as const).map((n) => ({ q: t[`faq.q${n}` as keyof typeof t], a: n === 1 && STATIC ? t["faq.a1Local"] : t[`faq.a${n}` as keyof typeof t] }));

  return (
    <div className="home h2">
      <div data-app-only className="hero-copy">
        <p className="mb-1"><Greeting /></p>
        <h1 data-app-title className="hero-title">{t["app.hello"]}</h1>
        <div className="mt-4"><OpenFab /></div>
      </div>

      <div data-web-only>
        {/* 1. The command centre (concept A): one question, one big search, the plain goals, the main families */}
        <section className="hc home-hero" aria-labelledby="hc-title">
          <h1 id="hc-title" className="hc-title">{en ? <>What do you want to do<br /><span className="mk-wrap">with your file?<MarkCircle /></span></> : t["home.allTitle"]}</h1>
          <p className="hc-lede">{en ? `${total} tools for PDFs, images, data and more. Nothing is uploaded.` : format(t["home.allSubtitle"], { n: total })}</p>
          <HeroSearch label={t["home.searchPlaceholder"]} placeholder={en ? "Compress a PDF, resize a photo, convert to Word…" : `${t["home.searchPlaceholder"]} (${total})`} chooseLabel={t["ws.selectOne"]}
            kitIndex={`/kit-index/${lang}.json`} pdf={TOOLS.map((x) => ({ name: t[`tool.${x.id}.name` as keyof typeof t], desc: t[descKey(x) as keyof typeof t], href: pageUrl(lang, `/${x.slug}`) }))} />
          <nav aria-labelledby="home-goals" className="home-goals hc-goals">
            <h2 id="home-goals" className="sr-only">{t["home.goalsTitle"]}</h2>
            <ol className="home-goals-list">
              {GOALS.map(([goal, id]) => {
                const tool = toolById(id);
                return <li key={goal}><Link href={pageUrl(lang, `/${tool.slug}`)} className="home-goal" data-goal={goal}><span className="home-goal-label">{t[`goal.${goal}` as keyof typeof t]}</span></Link></li>;
              })}
            </ol>
          </nav>
          <ul className="hc-fams">
            {(["pdf", "images", "developer", "text", "data"] as const).map((id) => {
              const f = fam(id);
              return <li key={id}><a href={famHref(f)} className="hc-fam" data-fam={id}><Sticker k={({ pdf: "pdf", images: "photo", developer: "bolt", text: "smile", data: "zip" } as const)[id]} size={52} rot={-6} className="hc-fam-stk" /><span><b>{f.name}</b><small>{f.n} {t["home.statTools"].toLowerCase()}</small></span></a></li>;
            })}
            <li><a href="#tools" className="hc-fam hc-fam-all"><span className="hc-plus" aria-hidden>+</span><span><b>{t["nav.allTools"]}</b><small>{total} · {families.length} {t["nav.families"].toLowerCase()}</small></span></a></li>
          </ul>
        </section>

        {/* 2. The bento (concept B): the tray in the navy tile, the facts as tiles */}
        <section className="hb" aria-label={t["home.popular"]}>
          <div className="hb-tile hb-tray"><Sticker k="pdf" size={70} rot={-10} className="hb-stk" /><HeroDrop total={total} kit={kitPicks} /></div>
          <div className="hb-tile hb-tan"><p className="hb-big">{t["privacy.zero"]}</p><p>{en ? "Files are opened and changed inside this tab." : t["home.privateBadge"]}</p></div>
          <nav className="hb-tile hb-fams" aria-label={t["nav.families"]}><p className="hb-h">{t["nav.families"]}</p><ul>{families.map((f) => <li key={f.id}><a href={famHref(f)}><FamilyIcon id={f.id} size={18} /><span>{f.name}</span><small>{f.n}</small></a></li>)}</ul></nav>
          <div className="hb-tile hb-how"><p className="hb-h">{en ? "How it works" : t["home.workflowsTitle"]}</p><ol><li>{t["guide.step1"]}</li><li>{t["guide.step2"]}</li><li>{t["guide.step3"]}</li></ol></div>
          <div className="hb-tile hb-sky"><p className="hb-big">32</p><p>{en ? "languages, and tools keep working offline after one visit." : t["home.promise2"]}</p></div>
        </section>
      </div>

      <div data-app-only><HomeBoard /></div>

      <div id="tools" data-home-tools className="home-tools">
        <ToolIndex kit={directoryPreview} kitIndex={`/kit-index/${lang}.json`} families={families} kitUi={uiStrings(kitMetaStrings, "page.", "index.")} kitAt={kitLang(lang)} />
      </div>

      <div data-web-only><FaqIndex title={t["faq.title"]} items={faq} /></div>
    </div>
  );
}
