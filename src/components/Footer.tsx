"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { useI18n } from "./I18n";
import { CoffeeCup, CoffeeLink } from "./Coffee";
import { BRAND, OPERATOR } from "@/lib/brand";
import { REPO_URL, STATIC } from "@/lib/mode";
import { FAMILIES } from "@/lib/kit/types";

const noop = () => () => {};

export function Footer() {
  const { t, href } = useI18n();
  const year = useSyncExternalStore(noop, () => new Date().getFullYear(), () => null);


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

  const link = ([label, path]: [string, string]) => /^(https?|mailto):/.test(path)
    ? <a href={path} className="ft-a">{label}</a>
    : <Link href={href(path)} className="ft-a">{label}</Link>;

  // A compact footer at the very bottom: the name and one line with the coffee link, four short link
  // lists, the families as one line of links, the copyright. Quiet on purpose; the tools stay the focus.
  return (
    <footer data-site-footer className="ft2">
      <div className="ft2-in">
        <div className="ft2-brand">
          <Link href={href("/")} className="ft2-name" aria-label={`${BRAND.name}: ${t("nav.home")}`}>{BRAND.name}</Link>
          <p className="ft2-tag">{t("foot.tagline")}</p>
          <CoffeeLink where="footer" className="ft2-coffee"><CoffeeCup size={18} />{t("support.coffee")}</CoffeeLink>
        </div>
        {cols.map((c) => (
          <nav key={c.title} className="ft2-col" aria-label={c.title}>
            <p className="ft2-h">{c.title}</p>
            <ul>{c.links.map((l) => <li key={l[1]}>{link(l)}</li>)}</ul>
          </nav>
        ))}
      </div>
      <div className="ft2-in ft2-bottom">
        <nav aria-label={t("nav.families")} className="ft2-fams" lang="en">
          <Link className="ft-a" href={`${href("/")}#family-pdf`}>PDF</Link>
          {FAMILIES.filter((f) => f.id !== "pdf").map((f) => <Link key={f.id} className="ft-a" href={`/en/${f.slug}`}>{f.name}</Link>)}
        </nav>
        <p className="ft2-small">{t("foot.rights", { year: year ?? "", brand: BRAND.name })}</p>
      </div>
    </footer>
  );
}
