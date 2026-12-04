import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Check, ShieldCheck } from "lucide-react";
import { ToolIndex } from "@/components/tools/ToolIndex";
import { KIT, FAMILIES, kitMeta } from "@/lib/kit";
import { format } from "@/lib/i18n/dictionary";
import { HeroDrop } from "@/components/HeroDrop";
import { HomeBoard } from "@/components/HomeBoard";
import { InstallBanner } from "@/components/InstallGuide";
import { OpenFab } from "@/components/OpenFab";
import { Greeting } from "@/components/Greeting";
import { getDictionary } from "@/lib/i18n/dictionary";
import { hasLocale, LOCALE_CODES } from "@/lib/i18n/locales";
import { TOOLS, descKey, toolById, type ToolId } from "@/lib/tools";
import { Still } from "@/components/Still";
import { CATEGORY_COLOUR, FAMILY_COLOUR } from "@/lib/palette";
import { STATIC } from "@/lib/mode";
import { BRAND } from "@/lib/brand";
import { pageMetadata, pageUrl } from "@/lib/seo";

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

// The home page, after Aarav's reference (a Jellykit redesign): a sun-yellow
// hero card with the drop card under the title and the popular tools beside
// it; what people come to do; every family as a tile; then each family's
// section (ToolIndex); the promise in a mint band; workflows. The tools' 3D
// objects sit on their family's colour wherever a tool or family is shown.
export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const t = await getDictionary(lang);
  const total = TOOLS.length + KIT.length;
  // The title's last word gets the squiggle (all of it in scripts without spaces).
  const title = t["home.allTitle"];
  const cut = title.lastIndexOf(" ");
  const families = FAMILIES.map(({ id, slug, name, blurb }) => ({ id, slug, name, blurb, colour: FAMILY_COLOUR[id], n: KIT.filter((k) => k.family === id).length + (id === "pdf" ? TOOLS.length : 0) }));
  families.sort((a, b) => (a.id === "pdf" ? -1 : b.id === "pdf" ? 1 : 0));
  const guard = TOOLS.filter((x) => x.category === "security");

  return (
    <div className="home">
      <section data-app-hero className="home-hero hero">
        <div className="hero-copy">
          <p data-app-only className="mb-1"><Greeting /></p>
          <p data-web-only className="hero-kicker">
            <span className="hand">{t["home.noteRuns"]} *</span>
            <span className="hero-pill">{total} {t["home.statTools"].toLowerCase()}</span>
          </p>
          <h1 data-app-title className="hero-title">
            <span data-web-only>{cut > 0 ? <>{title.slice(0, cut + 1)}<span className="squig">{title.slice(cut + 1)}</span></> : <span className="squig">{title}</span>}</span>
            <span data-app-only>{t["app.hello"]}</span>
          </h1>
          <div data-app-only className="mt-4"><OpenFab /></div>
          <p data-web-only className="hero-chipline"><span className="chip-ink">{t["home.privateBadge"]}</span></p>
          <p data-web-only className="hero-lede">{format(t["home.allSubtitle"], { n: total })}</p>
          <div data-web-only className="hero-acts">
            <label htmlFor="desk-file" className="btn btn-ink cursor-pointer">{t["ws.selectOne"]}</label>
            <Link href={`/${lang}/security#check`} className="btn btn-paper">{t["home.promiseCheck"]}</Link>
            <span aria-hidden className="hand hero-note">
              {t["home.noteDrop"]}
              <svg width="38" height="30" viewBox="0 0 38 30" fill="none"><path d="M2 4c10 1 22 4 27 14m0 0-1-8m1 8-8-2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </span>
          </div>
        </div>
        <div data-web-only className="contents">
          <HeroDrop total={total} />
        </div>
        <span data-web-only aria-hidden className="hero-sticker">
          <svg viewBox="0 0 120 120"><defs><path id="hero-ring" d="M60 60m-45 0a45 45 0 1 1 90 0a45 45 0 1 1-90 0" /></defs><text><textPath href="#hero-ring">{t["home.sticker"]}</textPath></text></svg>
          <b>✱</b>
        </span>
        <dl data-web-only className="hero-stats">
          <div><dt>{t["home.statTools"]}</dt><dd>{total}</dd></div>
          <div><dt>{t["home.statLangs"]}</dt><dd>{LOCALE_CODES.length}</dd></div>
          <div><dt>{t["home.statAccounts"]}</dt><dd>0</dd></div>
        </dl>
      </section>

      <nav data-web-only aria-labelledby="home-goals" className="home-goals">
        <div className="home-goals-head">
          <p className="hand home-goals-note">{t["home.notePicked"]}</p>
          <h2 id="home-goals" className="sec-title">{t["home.goalsTitle"]}</h2>
          <p className="sec-blurb">{t["home.dropBody"]}</p>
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

      <section data-web-only aria-labelledby="home-browse" className="browse">
        <h2 id="home-browse" className="sec-title browse-title">{format(t["home.browseAll"], { n: total })}</h2>
        <ul className="browse-grid">
          {families.map((f) => (
            <li key={f.id} style={{ "--fam": f.colour } as React.CSSProperties}>
              <a href={`#family-${f.id}`} className="browse-tile">
                <span className="browse-n">{f.n}</span>
                <span className="browse-still" aria-hidden><Still id={`kit-${f.id}`} /></span>
                <span className="browse-name" lang={f.id === "pdf" ? undefined : "en"}>{f.id === "pdf" ? "PDF" : f.name}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <div data-home-tools className="home-tools">
        <ToolIndex kit={KIT.map(kitMeta)} families={families} />
      </div>

      <InstallBanner />

      <section data-web-only aria-labelledby="home-promise" className="promise">
        <div data-promise className="promise-card">
          <div className="promise-head">
            <p className="promise-chip"><ShieldCheck size={14} strokeWidth={2.2} aria-hidden /> {t["home.promiseLabel"]}</p>
            <h2 id="home-promise" className="promise-title">{t["home.cloudTitle"]}</h2>
            <p className="hand promise-note">{t["home.noteYours"]} ♥</p>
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
          <h2 id="home-workflows" className="sec-title">{t["home.workflowsTitle"]}</h2>
          <p className="sec-blurb">{t["home.workflowsBody"]}</p>
        </div>
        <Link href={`/${lang}/workflows`} className="btn btn-brand btn-lg">
          {t["home.workflowsCta"]} <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
        </Link>
      </section>
    </div>
  );
}
