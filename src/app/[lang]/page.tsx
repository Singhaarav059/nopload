import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Check } from "lucide-react";
import { ToolIndex } from "@/components/tools/ToolIndex";
import { KitHome } from "@/components/kit/KitPages";
import { KIT } from "@/lib/kit";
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
  return pageMetadata({ lang, title: `${BRAND.name}: ${t["home.title"]}`, description: t["home.subtitle"] });
}

// The home page is the list of tools. A short opening says what this is (every
// PDF tool in one place, running on your device) and offers to start from a
// file; then every tool follows at once, each named and shown by its own 3D
// object, family by family. The everyday kit and the promise come after.
export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const t = await getDictionary(lang);
  const local = TOOLS.filter((x) => x.runtime === "browser").length;

  return (
    <div className="home">
      <section data-app-hero className="home-hero">
        <div className="home-hero-copy">
          <p data-app-only className="mb-1"><Greeting /></p>
          <h1 data-app-title className="home-title">
            <span data-web-only><Words text={t["home.title"]} /></span>
            <span data-app-only>{t["app.hello"]}</span>
          </h1>
          <div data-app-only className="mt-4"><OpenFab /></div>
          <p data-web-only className="home-lede">{t["home.subtitle"]}</p>
          <p data-web-only className="home-facts">
            <span><strong>{TOOLS.length}</strong> {t["nav.allTools"].toLowerCase()}</span>
            <span><strong>{local}</strong> {t["home.privateBadge"].toLowerCase()}</span>
          </p>
        </div>
        <div data-web-only className="home-hero-drop">
          <HeroDrop />
        </div>
      </section>

      <div data-app-only><HomeBoard /></div>

      <div data-home-tools className="home-tools">
        <ToolIndex />
      </div>

      <InstallBanner />

      {/* Beyond PDF: the everyday kit. It is in English only, so the section says so to screen readers. */}
      <section id="kit" aria-labelledby="kit-title" lang={lang === "en" ? undefined : "en"} className="home-kit">
        <header className="family-head">
          <h2 id="kit-title" className="family-title">{KIT.length} more tools, same promise</h2>
          <p className="family-blurb">Images, text, data, code, design, files, calculators, invoices, social posts, passwords and media. Every one runs in this tab; nothing is uploaded.</p>
        </header>
        <KitHome />
      </section>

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
