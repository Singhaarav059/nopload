"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { useI18n } from "./I18n";
import { CoffeeCup, CoffeeLink } from "./Coffee";
import { BRAND, OPERATOR } from "@/lib/brand";
import { REPO_URL, STATIC } from "@/lib/mode";
import { FAMILIES } from "@/lib/kit/types";

const noop = () => () => {};

// Tactile (12-07): the desk's front edge. Two short lines at the very bottom:
// the name, the promise and the coffee link beside the site's places; then
// the families and the copyright. Quiet on purpose; the tools stay the focus.
export function Footer() {
  const { t, href } = useI18n();
  const year = useSyncExternalStore(noop, () => new Date().getFullYear(), () => null);

  // The contact page works in both builds once the operator's contact is an
  // email address (the static one opens the visitor's email app); otherwise
  // the static build links to the operator's page, or the repository's issues.
  const contact = !STATIC || OPERATOR.contactHref.startsWith("mailto:") ? "/contact" : OPERATOR.contactHref || (REPO_URL ? `${REPO_URL}/issues` : null);
  const links: [string, string][] = [
    [t("nav.workflows"), "/workflows"], [t("foot.guide"), "/guide"], [t("foot.faq"), "/faq"], [t("foot.features"), "/features"],
    [t("foot.about"), "/about"], [t("foot.security"), "/security"],
    ...(contact ? [[t("foot.contact"), contact] as [string, string]] : []),
    [t("foot.privacy"), "/privacy"], [t("foot.terms"), "/terms"], [t("foot.cookies"), "/cookies"], [t("foot.licenses"), "/licenses"],
    ...(REPO_URL ? [[t("foot.source"), REPO_URL] as [string, string]] : []),
  ];
  const link = ([label, path]: [string, string]) => /^(https?|mailto):/.test(path)
    ? <a href={path} className="ft-a">{label}</a>
    : <Link href={href(path)} className="ft-a">{label}</Link>;

  return (
    <footer data-site-footer className="tk-ft">
      <div className="tk-ft-in">
        <div className="tk-ft-brand">
          <Link href={href("/")} className="tk-ft-name" aria-label={`${BRAND.name}: ${t("nav.home")}`}>{BRAND.name}</Link>
          <span className="tk-ft-tag">{t("foot.tagline")}</span>
          <CoffeeLink where="footer" className="tk-ft-coffee"><CoffeeCup size={16} />{t("support.coffee")}</CoffeeLink>
        </div>
        <nav aria-label={t("foot.company")} className="tk-ft-links">
          <ul>{links.map((l) => <li key={l[1]}>{link(l)}</li>)}</ul>
        </nav>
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
