"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Download } from "lucide-react";
import { Logo } from "./Logo";
import { useI18n } from "./I18n";
import { InstallGuide } from "./InstallGuide";
import { CoffeeCup, CoffeeLink } from "./Coffee";
import { BRAND, OPERATOR } from "@/lib/brand";
import { REPO_URL, STATIC } from "@/lib/mode";
import { FAMILIES } from "@/lib/kit/types";
import { FAMILY_COLOUR } from "@/lib/palette";

const noop = () => () => {};

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

export function Footer() {
  const { t, href } = useI18n();
  const [install, setInstall] = useState<InstallEvent | null>(null);
  const [hint, setHint] = useState(false);
  const year = useSyncExternalStore(noop, () => new Date().getFullYear(), () => null);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstall(e as InstallEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  const doInstall = async () => {
    if (install) {
      await install.prompt();
      setInstall(null);
    } else setHint(true);
  };

  // The contact page works in both builds once the operator's contact is an
  // email address (the static one opens the visitor's email app); otherwise
  // the static build links to the operator's page, or the repository's issues.
  const contact = !STATIC || OPERATOR.contactHref.startsWith("mailto:") ? "/contact" : OPERATOR.contactHref || (REPO_URL ? `${REPO_URL}/issues` : null);
  const company: [string, string][] = [[t("foot.about"), "/about"], [t("foot.security"), "/security"]];
  if (contact) company.push([t("foot.contact"), contact]);
  if (REPO_URL) company.push([t("foot.source"), REPO_URL]);
  const cols: { title: string; links: [string, string][] }[] = [
    { title: t("foot.product"), links: [[t("nav.allTools"), "/"], [t("nav.workflows"), "/workflows"], [t("foot.features"), "/features"]] },
    { title: t("foot.company"), links: company },
    { title: t("foot.help"), links: [[t("foot.faq"), "/faq"], [t("foot.guide"), "/guide"]] },
    { title: t("foot.legal"), links: [[t("foot.privacy"), "/privacy"], [t("foot.terms"), "/terms"], [t("foot.cookies"), "/cookies"], [t("foot.licenses"), "/licenses"]] },
  ];

  return (
    <footer data-site-footer className="mt-28 border-t border-line">
      <div className="foot-top mx-auto max-w-[1240px] px-4 pt-10 sm:px-8">
        <p className="foot-brand">
          <Link href={href("/")} className="inline-block rounded-md" aria-label={`${BRAND.name}: ${t("nav.home")}`}><Logo height={40} /></Link>
          <span className="hand">{t("home.noteYours")} *</span>
        </p>
        <nav aria-label={t("nav.allTools")} className="foot-fams" lang="en">
          <Link href={`${href("/")}#family-pdf`} style={{ "--fam": FAMILY_COLOUR.pdf } as React.CSSProperties}><span className="dir-dot" aria-hidden />PDF</Link>
          {FAMILIES.filter((f) => f.id !== "pdf").map((f) => (
            <Link key={f.id} href={`/en/${f.slug}`} style={{ "--fam": FAMILY_COLOUR[f.id] } as React.CSSProperties}><span className="dir-dot" aria-hidden />{f.name}</Link>
          ))}
        </nav>
      </div>
      <div className="mx-auto grid max-w-[1240px] grid-cols-2 gap-x-6 gap-y-10 px-4 pb-10 pt-14 sm:px-8 md:grid-cols-[1.6fr_repeat(4,1fr)]">
        <div className="col-span-2 md:col-span-1">
          <p className="max-w-[280px] text-pretty text-[15px] leading-snug text-ink-2">{t("foot.tagline")}</p>
          <button onClick={doInstall} className="btn btn-quiet btn-sm mt-5">
            <Download size={15} strokeWidth={1.75} /> {t("foot.install")}
          </button>
          {hint && <div className="rise mt-3 max-w-[320px]"><InstallGuide /></div>}
          <p className="mt-4">
            <CoffeeLink where="footer" className="group inline-flex items-center gap-2 rounded-md text-[14px] text-ink-2 transition-colors hover:text-ink">
              <CoffeeCup size={22} />
              {t("support.coffee")}
            </CoffeeLink>
          </p>
        </div>
        {cols.map((c) => (
          <div key={c.title}>
            <p className="mb-3 text-[13px] font-semibold text-ink">{c.title}</p>
            <ul className="space-y-2">
              {c.links.map(([label, path]) => (
                <li key={path}>
                  {/^(https?|mailto):/.test(path) ? (
                    <a href={path} className="text-[14px] text-ink-2 transition-colors hover:text-ink">{label}</a>
                  ) : (
                    <Link href={href(path)} className="text-[14px] text-ink-2 transition-colors hover:text-ink">{label}</Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="mx-auto max-w-[1240px] border-t border-line px-4 py-5 sm:px-8">
        <p className="text-[13px] text-muted">{t("foot.rights", { year: year ?? "", brand: BRAND.name })}</p>
      </div>
    </footer>
  );
}
