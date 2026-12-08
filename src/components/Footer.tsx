"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { useI18n } from "./I18n";
import { CoffeeCup, CoffeeLink } from "./Coffee";
import { Logo } from "./Logo";
import { BRAND, OPERATOR } from "@/lib/brand";
import { REPO_URL, STATIC } from "@/lib/mode";
import { FAMILIES } from "@/lib/kit/types";

const noop = () => () => {};

// The desk's front edge (premium pass, 12-08): a paper slab. The logo, the
// promise and the coffee link; three short columns (product, company, legal);
// then the families and the copyright on one quiet line. Compact on purpose:
// the tools stay the focus.
export function Footer() {
  const { t, href } = useI18n();
  const year = useSyncExternalStore(noop, () => new Date().getFullYear(), () => null);

  // The contact page works in both builds once the operator's contact is an
  // email address (the static one opens the visitor's email app); otherwise
  // the static build links to the operator's page, or the repository's issues.
  const contact = !STATIC || OPERATOR.contactHref.startsWith("mailto:") ? "/contact" : OPERATOR.contactHref || (REPO_URL ? `${REPO_URL}/issues` : null);
  const cols: [string, [string, string][]][] = [
    [t("foot.product"), [[t("nav.workflows"), "/workflows"], [t("foot.guide"), "/guide"], [t("foot.features"), "/features"], [t("foot.faq"), "/faq"]]],
    [t("foot.company"), [[t("foot.about"), "/about"], [t("foot.security"), "/security"], ...(contact ? [[t("foot.contact"), contact] as [string, string]] : []), ...(REPO_URL ? [[t("foot.source"), REPO_URL] as [string, string]] : [])]],
    [t("foot.legal"), [[t("foot.privacy"), "/privacy"], [t("foot.terms"), "/terms"], [t("foot.cookies"), "/cookies"], [t("foot.licenses"), "/licenses"]]],
  ];
  const link = ([label, path]: [string, string]) => /^(https?|mailto):/.test(path)
    ? <a href={path} className="ft-a">{label}</a>
    : <Link href={href(path)} className="ft-a">{label}</Link>;

  return (
    <footer data-site-footer className="tk-ft">
      <span className="mc-ft-pull" aria-hidden />
      <div className="tk-ft-in">
        <div className="tk-ft-brand">
          <Link href={href("/")} className="tk-ft-name" aria-label={`${BRAND.name}: ${t("nav.home")}`}><Logo height={24} /></Link>
          <span className="tk-ft-tag">{t("foot.tagline")}</span>
          <CoffeeLink where="footer" className="tk-ft-coffee"><CoffeeCup size={16} />{t("support.coffee")}</CoffeeLink>
        </div>
        <div className="tk-ft-cols">
          {cols.map(([title, links]) => (
            <nav key={title} aria-label={title} className="tk-ft-col">
              <h2>{title}</h2>
              <ul>{links.map((l) => <li key={l[1]}>{link(l)}</li>)}</ul>
            </nav>
          ))}
        </div>
      </div>
      <div className="tk-ft-in tk-ft-low">
        <nav aria-label={t("nav.families")} className="tk-ft-fams" lang="en">
          <Link className="ft-a" href={`${href("/")}#family-pdf`}>PDF</Link>
          {FAMILIES.filter((f) => f.id !== "pdf").map((f) => <Link key={f.id} className="ft-a" href={`/en/${f.slug}`}>{f.name}</Link>)}
        </nav>
        <p className="tk-ft-small">{t("foot.rights", { year: year ?? "", brand: BRAND.name })}</p>
      </div>
    </footer>
  );
}
