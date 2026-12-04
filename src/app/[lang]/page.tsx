import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Check } from "lucide-react";
import { ToolIndex } from "@/components/tools/ToolIndex";
import { KIT, FAMILIES, kitMeta } from "@/lib/kit";
import { kitStrings, localizeFamily, localizeMeta, uiStrings } from "@/lib/kit/i18n";
import { kitLang } from "@/components/kit/KitPages";
import { format } from "@/lib/i18n/dictionary";
import { HeroDrop } from "@/components/HeroDrop";
import { HomeBoard } from "@/components/HomeBoard";
import { InstallBanner } from "@/components/InstallGuide";
import { OpenFab } from "@/components/OpenFab";
import { Greeting } from "@/components/Greeting";
import { getDictionary } from "@/lib/i18n/dictionary";
import { hasLocale } from "@/lib/i18n/locales";
import { TOOLS, toolById, type ToolId } from "@/lib/tools";
import { ToolIcon } from "@/components/ToolIcon";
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

// The home page is a desk: a file goes in on the right and the tools that take
// it come out (HeroDrop); below, every tool in one directory, PDF first among
// images, data, code, text and the rest. The promise comes after. No 3D here:
// a tool's object appears only while it works.
export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const [t, kitMetaStrings] = await Promise.all([getDictionary(lang), kitStrings(lang, "meta")]);
  const total = TOOLS.length + KIT.length;

  return (
    <div className="home">
      <section data-app-hero className="home-hero">
        <div className="home-hero-copy">
          <p data-app-only className="mb-1"><Greeting /></p>
          <h1 data-app-title className="home-title">
            <span data-web-only>{t["home.allTitle"]}</span>
            <span data-app-only>{t["app.hello"]}</span>
          </h1>
          <div data-app-only className="mt-4"><OpenFab /></div>
          <p data-web-only className="home-lede">{format(t["home.allSubtitle"], { n: total })}</p>
          <div data-web-only className="home-acts">
            <label htmlFor="desk-file" className="btn btn-primary cursor-pointer">{t["ws.selectOne"]}</label>
            <a href="#tools" className="btn btn-quiet">{t["nav.allTools"]} ({total})</a>
          </div>
        </div>
        <div data-web-only className="home-hero-drop">
          <HeroDrop />
        </div>
      </section>

      <nav data-web-only aria-labelledby="home-goals" className="home-goals">
        <h2 id="home-goals" className="home-goals-title">{t["home.goalsTitle"]}</h2>
        <ul className="home-goals-list">
          {GOALS.map(([goal, id]) => {
            const tool = toolById(id);
            return (
              <li key={goal}>
                <Link href={pageUrl(lang, `/${tool.slug}`)} className="home-goal group" data-goal={goal}>
                  <ToolIcon tool={tool} size={32} />
                  <span className="home-goal-label">{t[`goal.${goal}` as keyof typeof t]}</span>
                  <ArrowRight size={15} aria-hidden className="home-goal-go rtl:rotate-180" />
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div data-app-only><HomeBoard /></div>

      <div data-home-tools className="home-tools">
        <ToolIndex kit={KIT.map((x) => localizeMeta(kitMeta(x), kitMetaStrings))} families={FAMILIES.map(({ id, slug, name, blurb }) => localizeFamily({ id, slug, name, blurb }, kitMetaStrings))} kitUi={uiStrings(kitMetaStrings, "page.", "index.")} kitAt={kitLang(lang)} />
      </div>

      <InstallBanner />

      <section data-web-only data-promise aria-labelledby="home-promise" className="home-promise">
        <div>
          <h2 id="home-promise" className="family-title">{t["home.cloudTitle"]}</h2>
          <p className="home-promise-body">{t["home.cloudBody"]}</p>
          <Link href={`/${lang}/security#check`} className="home-link">
            {t["home.promiseCheck"]} <ArrowRight size={15} aria-hidden className="rtl:rotate-180" />
          </Link>
        </div>
        <ul className="home-promise-list">
          {(["home.promise1", "home.promise2", STATIC ? "home.promise3" : "home.promise3Server", "home.promise4"] as const).map((k) => (
            <li key={k}><Check size={16} strokeWidth={2.5} aria-hidden /> <span>{t[k]}</span></li>
          ))}
        </ul>
      </section>

      <section data-web-only aria-labelledby="home-workflows" className="home-workflows">
        <div>
          <h2 id="home-workflows" className="family-title">{t["home.workflowsTitle"]}</h2>
          <p className="home-promise-body">{t["home.workflowsBody"]}</p>
        </div>
        <Link href={`/${lang}/workflows`} className="btn btn-primary btn-lg">
          {t["home.workflowsCta"]} <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
        </Link>
      </section>
    </div>
  );
}
