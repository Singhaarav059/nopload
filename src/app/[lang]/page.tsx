import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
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
import { TOOLS, toolById, type ToolId } from "@/lib/tools";
import { Still } from "@/components/Still";
import { FAMILY_COLOUR } from "@/lib/palette";
import { DeskHero } from "@/components/desk/DeskHero";
import { PosterArc } from "@/components/desk/PosterArc";
import { Manifesto } from "@/components/desk/Manifesto";
import { HowSteps } from "@/components/desk/HowSteps";
import { ToolBoard } from "@/components/desk/ToolBoard";
import { ReceiptsLine } from "@/components/desk/ReceiptsLine";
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
// doodles mark the way (Doodles.tsx).
export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const [t, kitMetaStrings] = await Promise.all([getDictionary(lang), kitStrings(lang, "meta")]);
  const total = TOOLS.length + KIT.length;
  const families = FAMILIES.map(({ id, slug, name, blurb }) => ({ ...localizeFamily({ id, slug, name, blurb }, kitMetaStrings), colour: FAMILY_COLOUR[id], n: KIT.filter((k) => k.family === id).length + (id === "pdf" ? TOOLS.length : 0) }));
  families.sort((a, b) => (a.id === "pdf" ? -1 : b.id === "pdf" ? 1 : 0));

  const en = lang === "en";
  const famHref = (f: { id: string; slug: string }) => (f.id === "pdf" ? `/${lang}#family-pdf` : `/en/${f.slug}`);
  const words = t["home.allTitle"].split(" ");
  const half = Math.ceil(words.length / 2);
  const line1 = en ? "Every file tool," : words.slice(0, half).join(" ");
  const line2 = en ? "on one desk." : words.slice(half).join(" ");
  const board = families.map((f) => ({
    id: f.id, name: f.name, n: f.n, href: famHref(f),
    tools: f.id === "pdf"
      ? (["merge", "compress", "split", "pdfToWord"] as const).map((x) => ({ name: t[`tool.${x}.name`], href: pageUrl(lang, `/${toolById(x).slug}`) }))
      : KIT.filter((k) => k.family === f.id).slice(0, 4).map((k) => ({ name: k.name, href: `/en/${k.slug}` })),
  }));

  return (
    <div className="home desk-home">
      <div data-app-only className="hero-copy">
        <p className="mb-1"><Greeting /></p>
        <h1 data-app-title className="hero-title">{t["app.hello"]}</h1>
        <div className="mt-4"><OpenFab /></div>
      </div>

      <div data-web-only>
        <DeskHero
          eyebrow={`${total} tools · ${t["home.privateBadge"]}`}
          line1={line1}
          line2={line2}
          lede={format(t["home.allSubtitle"], { n: total })}
          actions={<>
            <label htmlFor="desk-file" className="btn btn-primary btn-lg cursor-pointer">{t["ws.selectOne"]}</label>
            <a href="#tools" className="btn btn-ink btn-lg">{t["nav.allTools"]}</a>
          </>}
          tray={<HeroDrop total={total} kit={kitPicks} />}
        />


        <nav aria-labelledby="home-goals" className="home-goals">
          <div className="home-goals-head">
            <h2 id="home-goals" className="sec-title">{t["home.goalsTitle"]}</h2>
          </div>
          <ol className="home-goals-list">
            {GOALS.map(([goal, id]) => {
              const tool = toolById(id);
              return (
                <li key={goal}>
                  <Link href={pageUrl(lang, `/${tool.slug}`)} className="home-goal group" data-goal={goal}>
                    <span className="home-goal-still" aria-hidden><Still id={tool.id} /></span>
                    <span className="home-goal-label">{t[`goal.${goal}` as keyof typeof t]}</span>
                    <ArrowRight size={15} aria-hidden className="home-goal-go rtl:rotate-180" />
                  </Link>
                </li>
              );
            })}
          </ol>
        </nav>

        <PosterArc eyebrow="01 — The shelf" lede={en ? `Twelve families, ${total} tools. Turn the shelf, or pick a name below.` : ""} prev="Previous family" next="Next family" title={t["nav.families"]} toolsWord={t["home.statTools"].toLowerCase()} families={families.map((f) => ({ id: f.id, name: f.name, n: f.n, href: famHref(f) }))} />

        <Manifesto
          label={en ? "02 — Our promise" : t["home.promiseLabel"]}
          before={en ? "Open a file, fix it, and take it back. Everything happens on" : t["home.cloudBody"]}
          mark={en ? "your device" : t["home.privateBadge"]}
          after={en ? "with no upload, no account and no queue. Close the tab and nothing is left behind." : ""}
          cta={<Link href={`/${lang}/security#check`} className="btn btn-primary">{t["home.promiseCheck"]} <ArrowRight size={16} aria-hidden className="rtl:rotate-180" /></Link>}
        />

        <HowSteps label={en ? "03 — How it works" : t["home.workflowsTitle"]} steps={[
          { word: "Drop,", rest: "a file in.", body: en ? "Drag it onto the page, paste it, or choose it. It opens right here, in this tab." : t["comic.p1"] },
          { word: "Work,", rest: "on your device.", body: en ? "Compress, merge, convert, edit or sign. The tool runs on your computer or phone; nothing is uploaded." : t["comic.p2"] },
          { word: "Done,", rest: "still yours.", body: en ? "Download the result, or hand it to the next tool. Close the tab and it is gone." : t["comic.p3"] },
        ]} />

        <ToolBoard eyebrow="04 — The board" lede={en ? "The tools people reach for most in every family, pinned where you can grab them." : ""} title={en ? "Pick a drawer" : t["nav.allTools"]} allWord={en ? "All" : t["nav.allTools"]} families={board} />

        <ReceiptsLine eyebrow="05 — The line" title={en ? "Done on this desk" : t["home.popular"]} caption={en ? "Examples of finished jobs" : ""} items={[
          { tool: "MERGE", href: pageUrl(lang, "/merge-pdf"), lines: [["report-1.pdf", "4 pp"], ["report-2.pdf", "6 pp"], ["annex.pdf", "2 pp"]], total: ["1 file", "12 pp"], note: "Three files, one PDF, bookmarks kept.", c: "butter" },
          { tool: "COMPRESS", href: pageUrl(lang, "/compress-pdf"), lines: [["scan.pdf", "18.4 MB"], ["quality", "balanced"]], total: ["now", "2.1 MB"], note: "Small enough for any upload form.", c: "sky" },
          { tool: "RESIZE", href: "/en/image-resizer", lines: [["photo.jpg", "4032×3024"], ["width", "1080 px"]], total: ["out", "1080×810"], note: "Sharp, and the EXIF stays if you want.", c: "rose" },
          { tool: "PDF → WORD", href: pageUrl(lang, "/pdf-to-word"), lines: [["contract.pdf", "9 pp"], ["tables", "kept"]], total: ["out", "contract.docx"], note: "Editable text, tables as tables.", c: "peach" },
          { tool: "QR", href: "/en/qr-generator", lines: [["wifi", "home-5g"], ["error fix", "M"]], total: ["out", "qr.svg"], note: "Scan to join, no app needed.", c: "butter" },
        ]} />
      </div>

      <div data-app-only><HomeBoard /></div>

      <div id="tools" data-home-tools className="home-tools">
        <ToolIndex kit={KIT.map((x) => localizeMeta(kitMeta(x), kitMetaStrings))} families={families} kitUi={uiStrings(kitMetaStrings, "page.", "index.")} kitAt={kitLang(lang)} />
      </div>

      <p data-web-only className="dw" aria-hidden>AllKit</p>
    </div>
  );
}
