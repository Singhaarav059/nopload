import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Check, ShieldCheck } from "lucide-react";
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
import { hasLocale, LOCALE_CODES } from "@/lib/i18n/locales";
import { TOOLS, descKey, toolById, type ToolId } from "@/lib/tools";
import { Still } from "@/components/Still";
import { Underline } from "@/components/Doodles";
import { TiltedShowcase } from "@/components/ember/TiltedShowcase";
import { WarpStrip } from "@/components/ember/WarpStrip";
import { PeakStats } from "@/components/ember/PeakStats";
import { ComicStory } from "@/components/ember/ComicStory";
import { FamilyBento } from "@/components/ember/FamilyBento";
import { CATEGORY_COLOUR, FAMILY_COLOUR } from "@/lib/palette";
import { STATIC } from "@/lib/mode";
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
// The headline's last words in the one italic serif (Instrument Serif); CJK and other scripts without
// spaces keep the whole line upright.
function serifTail(title: string) {
  const words = title.split(" ");
  if (words.length < 4) return title;
  const tail = words.slice(-2).join(" ");
  return <>{words.slice(0, -2).join(" ")} <em className="serif">{tail}</em></>;
}

export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const [t, kitMetaStrings] = await Promise.all([getDictionary(lang), kitStrings(lang, "meta")]);
  const total = TOOLS.length + KIT.length;
  const families = FAMILIES.map(({ id, slug, name, blurb }) => ({ ...localizeFamily({ id, slug, name, blurb }, kitMetaStrings), colour: FAMILY_COLOUR[id], n: KIT.filter((k) => k.family === id).length + (id === "pdf" ? TOOLS.length : 0) }));
  families.sort((a, b) => (a.id === "pdf" ? -1 : b.id === "pdf" ? 1 : 0));
  const guard = TOOLS.filter((x) => x.category === "security");

  return (
    <div className="home">
      <section data-app-hero className="home-hero hero ember">
        <div className="hero-copy">
          <p data-app-only className="mb-1"><Greeting /></p>
          <h1 data-app-title data-app-only className="hero-title">{t["app.hello"]}</h1>
          <div data-app-only className="mt-4"><OpenFab /></div>
          <p data-web-only className="ember-eyebrow"><span className="tabular">{total}</span> tools · {t["home.privateBadge"]}</p>
          <h1 data-web-only className="ember-title">{serifTail(t["home.allTitle"])}</h1>
          <p data-web-only className="hero-lede">{format(t["home.allSubtitle"], { n: total })}</p>
          <div data-web-only className="hero-acts">
            <label htmlFor="desk-file" className="btn btn-primary btn-lg cursor-pointer">{t["ws.selectOne"]}</label>
            <Link href={`/${lang}/security#check`} className="btn btn-ink btn-lg">{t["home.promiseCheck"]}</Link>
          </div>
        </div>
        <div data-web-only><TiltedShowcase /></div>
        <div data-web-only className="ember-card">
          <HeroDrop total={total} kit={kitPicks} />
        </div>
        <p data-web-only className="hero-facts ember-facts">
          <span><b className="tabular">{total}</b> tools</span>
          <span><b className="tabular">{families.length}</b> families</span>
          <span><b className="tabular">0</b> uploads</span>
          <span><b className="tabular">{LOCALE_CODES.length}</b> {t["home.statLangs"].toLowerCase()}</span>
        </p>
      </section>

      <ComicStory p1={t["comic.p1"]} p2={t["comic.p2"]} p3={t["comic.p3"]} bubble={t["comic.bubble"]} />

      <WarpStrip label={t["home.popular"]} prev="Previous" next="Next" cards={[
        { href: pageUrl(lang, "/merge-pdf"), name: t["tool.merge.name"], num: "2→1", unit: "files", foot: t["home.privateBadge"], mesh: "satin", fam: "pdf" },
        { href: pageUrl(lang, "/compress-pdf"), name: t["tool.compress.name"], num: "0", unit: "uploads", foot: t["home.privateBadge"], mesh: "ember", fam: "pdf" },
        { href: "/en/remove-background", name: "Remove Background", num: "1", unit: "drop", foot: t["home.privateBadge"], mesh: "apricot", fam: "images" },
        { href: pageUrl(lang, "/pdf-to-word"), name: t["tool.pdfToWord.name"], num: "PDF", unit: "→ DOCX", foot: t["home.privateBadge"], mesh: "ink", fam: "pdf" },
        { href: "/en/qr-generator", name: "QR Generator", num: "100", unit: "% offline", foot: t["home.privateBadge"], mesh: "satin", fam: "utilities" },
        { href: "/en/image-resizer", name: "Image Resizer", num: "4K", unit: "→ any", foot: t["home.privateBadge"], mesh: "ember", fam: "images" },
      ]} />

      <FamilyBento title={t["nav.families"]} toolsWord={t["home.statTools"].toLowerCase()} families={families.map((f) => ({ id: f.id, name: f.name, n: f.n, href: f.id === "pdf" ? `/${lang}#family-pdf` : `/en/${f.slug}`, sheets: f.id === "pdf" ? (["merge", "compress", "split"] as const).map((x) => t[`tool.${x}.name`]) : KIT.filter((k) => k.family === f.id).slice(0, 3).map((k) => k.name) }))} />

      <PeakStats cards={[
        { value: total, unit: t["home.statTools"].toLowerCase(), caption: format(t["home.allSubtitle"], { n: total }).split(":")[0], pill: "Counted at build", tone: "ink" },
        { value: 0, unit: "uploads", caption: t["home.privateBadge"], pill: "Measured in your tab", tone: "paper" },
      ]} />

      <nav data-web-only aria-labelledby="home-goals" className="home-goals">
        <div className="home-goals-head">
          <h2 id="home-goals" className="sec-title">{t["home.goalsTitle"]}<Underline className="sec-underline" /></h2>
        </div>
        <ol className="home-goals-list">
          {GOALS.map(([goal, id]) => {
            const tool = toolById(id);
            return (
              <li key={goal} style={{ "--fam": CATEGORY_COLOUR[tool.category] } as React.CSSProperties}>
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

      <div data-app-only><HomeBoard /></div>

      <div data-home-tools className="home-tools">
        <ToolIndex kit={KIT.map((x) => localizeMeta(kitMeta(x), kitMetaStrings))} families={families} kitUi={uiStrings(kitMetaStrings, "page.", "index.")} kitAt={kitLang(lang)} />
      </div>

      <section data-web-only aria-labelledby="home-promise" className="promise">
        <div data-promise className="promise-card">
          <div className="promise-head">
            <p className="promise-chip"><ShieldCheck size={14} strokeWidth={2.2} aria-hidden /> {t["home.promiseLabel"]}</p>
            <h2 id="home-promise" className="promise-title">{t["home.cloudTitle"]}</h2>
          </div>
          <span className="promise-still" aria-hidden><Still id="protect" big /></span>
          <div className="promise-rest">
            <p className="promise-body">{t["home.cloudBody"]}</p>
            <ul className="promise-list">
              {(["home.promise1", "home.promise2", STATIC ? "home.promise3" : "home.promise3Server", "home.promise4"] as const).map((k) => (
                <li key={k}><Check size={16} strokeWidth={2.5} aria-hidden /> <span>{t[k]}</span></li>
              ))}
            </ul>
            <Link href={`/${lang}/security#check`} className="btn btn-ink">
              {t["home.promiseCheck"]} <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
            </Link>
          </div>
        </div>
        <div className="promise-side" data-cat="security">
          <p className="promise-side-title">{t["cat.security"]} · {guard.length}</p>
          <ul>
            {guard.map((x) => (
              <li key={x.id} style={{ "--fam": CATEGORY_COLOUR.security } as React.CSSProperties}>
                <Link href={pageUrl(lang, `/${x.slug}`)} className="row-link">
                  <span className="row-still" aria-hidden><Still id={x.id} /></span>
                  <span className="min-w-0 flex-1"><span className="row-name">{t[`tool.${x.id}.name` as keyof typeof t]}</span><span className="row-desc">{t[descKey(x) as keyof typeof t]}</span></span>
                  <ArrowRight size={15} aria-hidden className="row-go rtl:rotate-180" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section data-web-only aria-labelledby="home-workflows" className="flows">
        <span className="flows-still" aria-hidden><Still id="organize" big /></span>
        <div className="min-w-0">
          <h2 id="home-workflows" className="sec-title">{t["home.workflowsTitle"]}<Underline className="sec-underline" /></h2>
          <p className="sec-blurb">{t["home.workflowsBody"]}</p>
        </div>
        <Link href={`/${lang}/workflows`} className="btn btn-brand btn-lg">
          {t["home.workflowsCta"]} <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
        </Link>
      </section>
    </div>
  );
}
