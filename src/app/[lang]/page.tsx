import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Check } from "lucide-react";
import { ToolIndex } from "@/components/tools/ToolIndex";
import { KIT, FAMILIES, kitMeta } from "@/lib/kit";
import { format } from "@/lib/i18n/dictionary";
import { Words } from "@/components/Motion";
import { HeroDrop } from "@/components/HeroDrop";
import { HomeBoard } from "@/components/HomeBoard";
import { InstallBanner } from "@/components/InstallGuide";
import { OpenFab } from "@/components/OpenFab";
import { Greeting } from "@/components/Greeting";
import { getDictionary } from "@/lib/i18n/dictionary";
import { hasLocale } from "@/lib/i18n/locales";
import { TOOLS } from "@/lib/tools";
import { STATIC } from "@/lib/mode";
import { BRAND } from "@/lib/brand";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const t = await getDictionary(lang);
  return pageMetadata({ lang, title: `${BRAND.name}: ${t["home.allTitle"]}`, description: format(t["home.allSubtitle"], { n: TOOLS.length + KIT.length }) });
}

// The home page is the list of every tool. A short opening says what this is
// (every tool for your files, running on your device) and offers to start from
// a file; then every family follows, PDF among images, data, code, text and the
// rest, each shown by its own 3D object. The promise comes after.
export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const t = await getDictionary(lang);
  const total = TOOLS.length + KIT.length;
  // every kit tool runs in the tab; of the PDF tools, the ones marked browser
  const local = TOOLS.filter((x) => x.runtime === "browser").length + KIT.length;

  return (
    <div className="home">
      <section data-app-hero className="home-hero">
        <div className="home-hero-copy">
          <p data-app-only className="mb-1"><Greeting /></p>
          <h1 data-app-title className="home-title">
            <span data-web-only><Words text={t["home.allTitle"]} /></span>
            <span data-app-only>{t["app.hello"]}</span>
          </h1>
          <div data-app-only className="mt-4"><OpenFab /></div>
          <p data-web-only className="home-lede">{format(t["home.allSubtitle"], { n: total })}</p>
          <p data-web-only className="home-facts">
            <span><strong>{total}</strong> {t["nav.allTools"].toLowerCase()}</span>
            <span><strong>{local}</strong> {t["home.privateBadge"].toLowerCase()}</span>
          </p>
        </div>
        <div data-web-only className="home-hero-drop">
          <HeroDrop />
        </div>
      </section>

      <div data-app-only><HomeBoard /></div>

      <div data-home-tools className="home-tools">
        <ToolIndex kit={KIT.map(kitMeta)} families={FAMILIES.map(({ id, slug, name, blurb }) => ({ id, slug, name, blurb }))} />
      </div>

      <InstallBanner />

      <section data-web-only aria-labelledby="home-promise" className="home-promise">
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
