"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Globe2, Menu, Search, X } from "lucide-react";
import { Logo } from "./Logo";
import { BRAND } from "@/lib/brand";
import { useI18n } from "./I18n";
import { CATEGORIES, TOOLS } from "@/lib/tools";
import { FAMILIES } from "@/lib/kit/types";
import { LOCALES, type Locale } from "@/lib/i18n/locales";
import { switchLanguage } from "@/lib/i18n/slugs";
import { goToLanguage } from "@/lib/session";
import { useDialog } from "@/lib/useDialog";
import { ThemeMenu, ThemeSwitch } from "./ThemeMenu";
import { openCommandBar } from "./CommandBar";
import { CoffeeCup, CoffeeLink } from "./Coffee";
import { goHome } from "@/lib/home";
import { usePresence } from "@/lib/presence";

function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);
  return ref;
}

// Tactile (docs/design/tactile, 12-07): small chrome over the desk. The logo,
// two quiet places, the search that opens the command bar (⌘K), then the
// language, the theme and the coffee link. Phones keep the logo, search, the
// coffee cup and a menu; with the tab bar (data-tabs) the menu goes, and
// pages other than home get Back.
export function Header() {
  const { t, href, locale } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const home = pathname === href("/") || pathname === `${href("/")}/`;
  const [menu, setMenu] = useState<null | "lang" | "mobile">(null);
  const close = () => setMenu(null);
  const langRef = useDismiss(menu === "lang", close);
  const mobileRef = useDialog<HTMLDivElement>(menu === "mobile", close);
  // Both stay for their exit (motion.css): the language menu shrinks back to its chip, the sheet drops away.
  const [langShown, langClosing] = usePresence(menu === "lang", 150);
  const [sheetShown, sheetClosing] = usePresence(menu === "mobile", 270);

  // Close any open menu when the route changes.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMenu(null);
  }
  useEffect(() => {
    document.body.style.overflow = menu === "mobile" ? "hidden" : "";
  }, [menu]);

  // A change of language loads a new page; the work on this one goes along (src/lib/session.ts).
  const switchLocale = (code: Locale) => {
    close();
    void goToLanguage(switchLanguage(pathname, code), () => confirm(t("session.notKept")));
  };
  const short = locale === "zh-cn" ? "简" : locale === "zh-tw" ? "繁" : locale.toUpperCase();
  const at = (p: string) => pathname.replace(/\/$/, "").endsWith(p);

  return (
    <header data-site-header className="tk-hdr sticky top-0 z-40 isolate">
      <div className="tk-hdr-bar">
        {/* The app on a phone has no tab bar: Back, on every page but home. */}
        {!home && (
          <span data-tabs-only className="contents">
            <button type="button" data-back className="icon-btn -ms-2" aria-label={t("app.back")} onClick={() => (history.length > 1 ? router.back() : router.push(href("/")))}>
              <ChevronLeft size={24} className="rtl:rotate-180" />
            </button>
          </span>
        )}
        <Link href={href("/")} className="tk-logo" aria-label={`${BRAND.name}: ${t("nav.home")}`} onClick={(e) => { close(); goHome(e, href("/")); }}>
          <Logo />
        </Link>

        <nav data-web-only className="tk-hdr-nav" aria-label={t("nav.menu")}>
          <Link href={`${href("/")}#tools`} className="tk-hdr-link">{t("nav.allTools")}</Link>
          <Link href={href("/workflows")} aria-current={at("/workflows") ? "page" : undefined} className="tk-hdr-link">{t("nav.workflows")}</Link>
          <Link href={href("/guide")} aria-current={at("/guide") ? "page" : undefined} className="tk-hdr-link">{t("foot.guide")}</Link>
        </nav>

        {/* Named by its visible words (an aria-label must contain them, WCAG 2.5.3), the key hint left out. */}
        <button type="button" data-command className="tk-hdr-search" title={t("cmd.label")} aria-keyshortcuts="Meta+K Control+K" onClick={openCommandBar}>
          <Search size={15} strokeWidth={1.9} aria-hidden />
          <span className="tk-hdr-search-t">{t("home.searchPlaceholder")}</span>
          <kbd aria-hidden><span className="k-mac">⌘K</span><span className="k-pc">Ctrl K</span></kbd>
        </button>

        <div className="tk-hdr-end">
          <button type="button" data-tabs-hide className="icon-btn tk-hdr-find" aria-label={t("cmd.label")} title={t("cmd.label")} onClick={openCommandBar}>
            <Search size={18} strokeWidth={1.9} />
          </button>

          <div ref={langRef} data-web-only className="tk-hdr-lang relative">
            <button type="button" className="tk-chip" aria-label={`${t("nav.language")}: ${short}`} aria-expanded={menu === "lang"} onClick={() => setMenu(menu === "lang" ? null : "lang")}>
              <Globe2 size={15} strokeWidth={1.8} aria-hidden />
              <span>{short}</span>
            </button>
            {langShown && (
              <div className="tk-pop tk-langs" data-closing={langClosing || undefined}>
                {/* Plain links to this page in each language: they work without scripts and open in a new tab. */}
                {LOCALES.map((l) => (
                  <a
                    key={l.code}
                    href={switchLanguage(pathname, l.code)}
                    hrefLang={l.code}
                    lang={l.code}
                    aria-current={l.code === locale ? "true" : undefined}
                    onClick={(e) => {
                      close();
                      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      void goToLanguage(switchLanguage(pathname, l.code), () => confirm(t("session.notKept")));
                    }}
                  >
                    {l.name}
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* The app has the theme in its Settings. */}
          <span data-web-only data-tabs-hide className="tk-hdr-theme contents"><ThemeMenu /></span>

          {/* Always in view, on every screen size: the owner's support page (Coffee.tsx). */}
          <CoffeeLink where="header" className="tk-coffee">
            <CoffeeCup size={18} />
            <span className="tk-coffee-t">{t("support.coffee")}</span>
          </CoffeeLink>

          <button type="button" data-web-only data-tabs-hide className="icon-btn tk-hdr-menu" aria-label={t("nav.menu")} aria-haspopup="dialog" aria-expanded={menu === "mobile"} onClick={() => setMenu("mobile")}>
            <Menu size={22} />
          </button>
        </div>
      </div>

      {sheetShown && (
        <div ref={mobileRef} className="tk-sheet-menu" role="dialog" aria-modal aria-label={t("nav.menu")} data-closing={sheetClosing || undefined}>
          <div className="tk-sheet-menu-top">
            <Logo />
            <button type="button" className="icon-btn" aria-label={t("nav.close")} onClick={close}>
              <X size={22} />
            </button>
          </div>
          <div className="tk-sheet-menu-body">
            <div className="tk-sheet-menu-row">
              <Link href={href("/workflows")} className="btn btn-quiet btn-sm">{t("nav.workflows")}</Link>
              <Link href={href("/guide")} className="btn btn-quiet btn-sm">{t("foot.guide")}</Link>
            </div>
            <p className="tk-sheet-menu-h">{t("nav.families")}</p>
            <ul className="tk-sheet-menu-fams" lang="en">
              {FAMILIES.map((f) => (
                <li key={f.id}><Link href={f.id === "pdf" ? `${href("/")}#family-pdf` : `/en/${f.slug}`}>{f.id === "pdf" ? "PDF" : f.name}</Link></li>
              ))}
            </ul>
            {CATEGORIES.map((c) => (
              <div key={c.id} className="tk-sheet-menu-cat">
                <p className="tk-sheet-menu-h">{t(`cat.${c.id}`)}</p>
                <ul>
                  {TOOLS.filter((x) => x.category === c.id).map((tool) => (
                    <li key={tool.id}><Link href={href(`/${tool.slug}`)}>{t(`tool.${tool.id}.name`)}</Link></li>
                  ))}
                </ul>
              </div>
            ))}
            <p className="tk-sheet-menu-h">{t("theme.label")}</p>
            <ThemeSwitch />
            <label className="tk-sheet-menu-h block" htmlFor="m-lang">{t("nav.language")}</label>
            <select id="m-lang" className="field mt-1.5" value={locale} onChange={(e) => switchLocale(e.target.value as Locale)}>
              {LOCALES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
          </div>
        </div>
      )}
    </header>
  );
}
