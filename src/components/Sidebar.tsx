"use client";

// The site's left rail on wide screens (from 1100 px): the logo, search,
// the main places, every family with its hand-drawn icon and count, a note
// that it all runs on this device, and the quiet links at the bottom. Narrower screens keep the top bar and its menu. Gone
// in the installed app, which has its own navigation (AppShell).

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { STATIC } from "@/lib/mode";
import { BookOpen, Home, Mail, Search, ShieldCheck, Workflow } from "lucide-react";
import { Logo } from "./Logo";
import { useI18n } from "./I18n";
import { openCommandBar } from "./CommandBar";
import { goHome } from "@/lib/home";
import { TOOLS } from "@/lib/tools";
import { BRAND } from "@/lib/brand";
import { Glyph } from "./Glyph";
import { Padlock } from "./Doodles";
import { CoffeeCup, CoffeeLink } from "./Coffee";

export type SideFamily = { id: string; slug: string; name: string; n: number; colour: string };

type Props = { families: SideFamily[]; contact: string | null };

// The rail reads the address to light the place you're in. The static build
// knows it for every page, so the rail goes in the HTML as it is; the server
// build's catch-all 404 doesn't, so there the same rail with nothing lit
// stands in while it streams.
export function Sidebar(props: Props) {
  if (STATIC) return <Lit {...props} />;
  return (
    <Suspense fallback={<Rail {...props} path="" />}>
      <Lit {...props} />
    </Suspense>
  );
}

function Lit(props: Props) {
  return <Rail {...props} path={usePathname().replace(/\/$/, "")} />;
}

function Rail({ families, contact, path }: Props & { path: string }) {
  const { t, href } = useI18n();
  const home = href("/");
  const at = (p: string) => path === href(p).replace(/\/$/, "");
  const pdfPage = TOOLS.some((x) => path.endsWith(`/${x.slug}`));
  const main: [string, string, typeof Home, boolean][] = [
    [t("nav.home"), "/", Home, path === home.replace(/\/$/, "")],
    [t("nav.workflows"), "/workflows", Workflow, at("/workflows")],
    [t("foot.guide"), "/guide", BookOpen, at("/guide")],
  ];

  return (
    <aside data-web-only data-sidebar className="side" aria-label={t("nav.menu")}>
      <Link href={home} className="side-logo" aria-label={`${BRAND.name}: ${t("nav.home")}`} onClick={(e) => goHome(e, home)}>
        <Logo />
      </Link>
      {/* Named by its visible words (an aria-label must contain them, WCAG 2.5.3), the key hint left out. */}
      <button type="button" data-command className="side-search" onClick={openCommandBar} title={t("cmd.label")} aria-keyshortcuts="Meta+K Control+K">
        <Search size={15} strokeWidth={2} aria-hidden />
        <span>{t("home.searchPlaceholder")}</span>
        <kbd aria-hidden><span className="k-mac">⌘K</span><span className="k-pc">Ctrl K</span></kbd>
      </button>
      <nav className="side-nav">
        <ul>
          {main.map(([label, p, Icon, on]) => (
            <li key={p}>
              <Link href={href(p)} className="side-link" aria-current={on ? "page" : undefined}>
                <Icon size={16} strokeWidth={1.9} aria-hidden /> {label}
              </Link>
            </li>
          ))}
        </ul>
        <p className="side-label">{t("nav.allTools")}</p>
        <ul className="side-fams">
          {families.map((f) => {
            const to = f.id === "pdf" ? `${home}#family-pdf` : `/en/${f.slug}`;
            const on = f.id === "pdf" ? pdfPage : path === `/en/${f.slug}`;
            return (
              <li key={f.id}>
                <Link href={to} className="side-link" aria-current={on ? "page" : undefined} style={{ "--fam": f.colour } as React.CSSProperties}>
                  <Glyph of={{ family: f.id }} size={0} />
                  <span className="flex-1 truncate" lang="en">{f.id === "pdf" ? "PDF" : f.name}</span>
                  <span className="side-n">{f.n}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <Link href={href("/security")} className="side-note" data-gl-host>
        <Padlock />
        <span className="hand">{t("home.noteYours")}</span>
        <p>{t("home.privateBadge")} · {t("home.promiseCheck")}</p>
      </Link>
      <ul className="side-foot">
        <li><Link href={href("/security")} className="side-link"><ShieldCheck size={16} strokeWidth={1.9} aria-hidden /> {t("foot.security")}</Link></li>
        {contact && (
          <li>
            {/^(https?|mailto):/.test(contact)
              ? <a href={contact} className="side-link"><Mail size={16} strokeWidth={1.9} aria-hidden /> {t("foot.contact")}</a>
              : <Link href={href(contact)} className="side-link"><Mail size={16} strokeWidth={1.9} aria-hidden /> {t("foot.contact")}</Link>}
          </li>
        )}
        <li><CoffeeLink where="sidebar" className="side-link"><CoffeeCup size={18} /> {t("support.coffee")}</CoffeeLink></li>
      </ul>
    </aside>
  );
}
