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
import { TOOLS, toolById, type ToolId } from "@/lib/tools";
import { FAMILY_COLOUR } from "@/lib/palette";
import { STATIC } from "@/lib/mode";
import { FamilyIcon } from "@/components/ember/FamilyIcon";
import { Showcase, PinnedHow, FaqIndex } from "@/components/home2/Sections";
import { Sticker, MarkCircle, MarkUnderline, MarkArrow, MarkScribble, Note } from "@/components/home2/Stickers";
import { FragMerge, FragCompress, FragResize, FragWord, FragQr, FragJson, FragNetwork, FragOffline, FragAccount, FragLang, FragBatch } from "@/components/home2/Fragments";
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
  const groups: [string, string[]][] = [["Documents", ["pdf", "text", "files"]], ["Pictures and media", ["images", "design", "media"]], ["Data and code", ["data", "developer", "security"]], ["Everyday", ["utilities", "business", "social"]]];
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
        {/* 1. Hero: the headline upper left, one sentence, one action; the working tray takes the rest */}
        <section className="h2-hero home-hero" aria-labelledby="h2-title">
          <div className="h2-hero-copy">
            <h1 id="h2-title" className="h2-title">{en ? <>Every file tool,<br /><span className="mk-wrap">in your browser.<MarkCircle /></span></> : t["home.allTitle"]}</h1>
            <p className="h2-lede">{format(t["home.allSubtitle"], { n: total })}</p>
            <p className="h2-acts">
              <label htmlFor="desk-file" className="btn btn-primary btn-lg cursor-pointer">{t["ws.selectOne"]}</label>
              <a href="#tools" className="h2-link">{t["nav.allTools"]} →</a>
            </p>
            <div className="h2-hero-art" aria-hidden><Note>drop anything here,<br />it never leaves this tab</Note><MarkArrow /><Sticker k="star" size={54} rot={12} className="h2-stk-star" /></div>
          </div>
          <div className="h2-tray"><Sticker k="pdf" size={78} rot={-10} className="h2-stk-pdf" /><Sticker k="badge" size={84} rot={8} className="h2-stk-badge" /><HeroDrop total={total} kit={kitPicks} /></div>
          <nav aria-labelledby="home-goals" className="home-goals h2-goals">
            <h2 id="home-goals" className="h2-goals-title">{t["home.goalsTitle"]}</h2>
            <ol className="home-goals-list">
              {GOALS.map(([goal, id]) => {
                const tool = toolById(id);
                return <li key={goal}><Link href={pageUrl(lang, `/${tool.slug}`)} className="home-goal" data-goal={goal}><span className="home-goal-label">{t[`goal.${goal}` as keyof typeof t]}</span></Link></li>;
              })}
            </ol>
          </nav>
        </section>

        {/* 2. The tools at work, true size, on the dark field */}
        <Showcase title={en ? "Tools at work" : t["home.popular"]} items={[
          { name: t["tool.merge.name"], line: "Put PDFs in order, keep each file's bookmark and get one document.", href: pageUrl(lang, "/merge-pdf"), ui: <FragMerge /> },
          { name: t["tool.compress.name"], line: "Choose how small, and see the new size before you save it.", href: pageUrl(lang, "/compress-pdf"), ui: <FragCompress /> },
          { name: "Image Resizer", line: "Exact pixels, print sizes in centimetres, or several sizes at once.", href: "/en/image-resizer", ui: <FragResize /> },
          { name: t["tool.pdfToWord.name"], line: "Text, headings and tables come out editable in Word.", href: pageUrl(lang, "/pdf-to-word"), ui: <FragWord /> },
          { name: "QR Generator", line: "Links, Wi-Fi and contacts as a sharp SVG or PNG.", href: "/en/qr-generator", ui: <FragQr /> },
          { name: "JSON Formatter", line: "Check, indent or minify, with the broken line pointed out.", href: "/en/json-formatter", ui: <FragJson /> },
        ]} />

        {/* 3. How it works: one fragment, three states */}
        <PinnedHow title={en ? "Three steps, one tab." : t["home.workflowsTitle"]} steps={[
          { say: en ? "Drop your PDFs." : t["comic.p1"], line: "Drag them in, paste them or choose them. They open right here." },
          { say: en ? "Then put them in order." : t["comic.p2"], line: "Drag to reorder, keep the pages you want, tick bookmarks." },
          { say: en ? "Download one file." : t["comic.p3"], line: "It is made on your device and saved wherever you choose." },
        ]} art={<><Sticker k="done" size={96} rot={-8} /><Note>that is the whole job</Note></>} states={[<FragMerge key="e" state="empty" />, <FragMerge key="s" state="selected" />, <FragMerge key="d" state="done" />]} />

        {/* 4. Proof beside text */}
        <section className="h2-proof" aria-labelledby="h2-proof-title">
          <div className="h2-proof-head"><h2 id="h2-proof-title" className="h2-h2"><span className="mk-wrap">{en ? "Why it feels different" : t["home.promiseLabel"]}<MarkUnderline /></span></h2><Note>five promises, all checkable</Note></div>
          {[
            { k: "badge" as const, h: en ? "Nothing leaves your device." : t["home.privateBadge"], p: [en ? "Files are read into this tab's memory and changed there. Open the network panel while a tool runs: your file is never sent." : t["home.cloudBody"], en ? "The three AI tools say plainly when they need our server, and ask first." : ""], ui: <FragNetwork /> },
            { k: "plane" as const, h: "Works on a plane.", p: ["After one visit a tool keeps working offline, so a flight or a weak signal changes nothing.", "Your browser keeps what the tool needs; nothing else is stored."], ui: <FragOffline /> },
            { k: "smile" as const, h: "No account, no trial.", p: ["Every tool is free and opens straight away. There is nothing to sign up for.", "Saved workflows stay in your own browser."], ui: <FragAccount /> },
            { k: "globe" as const, h: "In 32 languages.", p: ["The interface follows your language, and right-to-left scripts are laid out properly.", "Tool names stay searchable in English too."], ui: <FragLang /> },
            { k: "zip" as const, h: "Whole folders at once.", p: ["Drop forty photos or a ZIP and the same settings run on each file in turn.", "Download them one by one or as one ZIP."], ui: <FragBatch /> },
          ].map((m) => (
            <article key={m.h} className="h2-mod"><Sticker k={m.k} size={64} rot={m.k === "plane" ? 10 : -8} className="h2-mod-stk" />
              <div className="h2-mod-ui" aria-hidden>{m.ui}</div>
              <div className="h2-mod-text"><h3>{m.h}</h3>{m.p.filter(Boolean).map((x) => <p key={x}>{x}</p>)}</div>
            </article>
          ))}
        </section>

        {/* 5. Families: two-ended rows */}
        <section className="h2-fams" aria-labelledby="h2-fams-title">
          <div className="h2-fams-head"><h2 id="h2-fams-title" className="h2-h2"><span className="mk-wrap">{t["nav.families"]}<MarkScribble /></span></h2><span className="h2-fams-stk"><Sticker k="photo" size={70} rot={-12} /><Sticker k="pdf" size={60} rot={9} /></span></div>
          {groups.map(([g, ids]) => (
            <div key={g} className="h2-fam-group">
              <p className="h2-fam-g">{g}</p>
              <ul>
                {ids.map((id) => { const f = fam(id); return <li key={id}><a href={famHref(f)}><FamilyIcon id={id} size={18} /><span className="h2-fam-name">{f.name}</span><span className="h2-fam-n">{f.n} {t["home.statTools"].toLowerCase()}</span></a></li>; })}
              </ul>
            </div>
          ))}
        </section>

        {/* 6. Questions */}
        <FaqIndex title={t["faq.title"]} items={faq} />
      </div>

      <div data-app-only><HomeBoard /></div>

      <div id="tools" data-home-tools className="home-tools">
        <ToolIndex kit={directoryPreview} kitIndex={`/kit-index/${lang}.json`} families={families} kitUi={uiStrings(kitMetaStrings, "page.", "index.")} kitAt={kitLang(lang)} />
      </div>
    </div>
  );
}
