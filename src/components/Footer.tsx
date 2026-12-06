"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { useI18n } from "./I18n";
import { CoffeeCup, CoffeeLink } from "./Coffee";
import { Sticker } from "./home2/Stickers";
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

  // The footer is the last two rows of a board: filled tiles, every cell used (home v2). Upper row: what
  // AllKit is with the legal line, the four link lists, the families. Lower row: the name set large on ink,
  // and one tangerine tile that opens the tools.
  return (
    <footer data-site-footer className="ft">
      <div className="ft-grid">
        <div className="ft-tile ft-say">
          <p className="ft-big">{t("foot.tagline")}</p>
          <p><CoffeeLink where="footer" className="ft-coffee"><CoffeeCup size={20} />{t("support.coffee")}</CoffeeLink></p>
          <p className="ft-small">{t("foot.rights", { year: year ?? "", brand: BRAND.name })}</p>
        </div>
        {cols.map((c) => (
          <nav key={c.title} className="ft-tile ft-col" aria-label={c.title}>
            <p className="ft-h">{c.title}</p>
            <ul>{c.links.map((l) => <li key={l[1]}>{link(l)}</li>)}</ul>
          </nav>
        ))}
        <nav aria-label={t("nav.families")} className="ft-tile ft-fams" lang="en">
          <p className="ft-h">{t("nav.families")}</p>
          <ul>
            <li><Link className="ft-a" href={`${href("/")}#family-pdf`}>PDF</Link></li>
            {FAMILIES.filter((f) => f.id !== "pdf").map((f) => <li key={f.id}><Link className="ft-a" href={`/en/${f.slug}`}>{f.name}</Link></li>)}
          </ul>
        </nav>
        <Link href={href("/")} className="ft-tile ft-word" aria-label={`${BRAND.name}: ${t("nav.home")}`}><span aria-hidden>{BRAND.name}</span><Sticker k="star" size={70} rot={14} className="ft-stk-1" /><Sticker k="smile" size={62} rot={-10} className="ft-stk-2" /><Sticker k="heart" size={54} rot={8} className="ft-stk-3" /></Link>
        <a href={`${href("/")}#tools`} className="ft-tile ft-go"><span>{t("nav.allTools")}</span><svg viewBox="0 0 48 48" width="48" height="48" aria-hidden><path d="M10 38L38 10M16 10h22v22" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg></a>
      </div>
    </footer>
  );
}
