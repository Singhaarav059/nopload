"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, Globe2, Menu, Search, X } from "lucide-react";
import { Logo } from "./Logo";
import { BRAND } from "@/lib/brand";
import dynamic from "next/dynamic";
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

// Every tool's icon only shows in the phone menu: loaded when it opens (P3-03).
const ToolIcon = dynamic(() => import("./ToolIcon").then((m) => m.ToolIcon), { ssr: false });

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

export function Header() {
  const { t, href, locale } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const home = pathname === href("/") || pathname === `${href("/")}/`;
  const [menu, setMenu] = useState<null | "tools" | "lang" | "mobile">(null);
  const close = () => setMenu(null);
  const toolsRef = useDismiss(menu === "tools", close);
  const langRef = useDismiss(menu === "lang", close);
  const mobileRef = useDialog<HTMLDivElement>(menu === "mobile", close);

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

  return (
    <header data-site-header className="sticky top-0 z-40 isolate">
      {/* The bar's frosted fill is its own layer: a backdrop-filter on an
          ancestor would make it the containing block of the fixed menus below. */}
      <div aria-hidden className="absolute inset-0 -z-10 border-b border-line bg-[color-mix(in_oklab,var(--bg)_88%,transparent)] backdrop-blur-[14px]" />
      <div className="hdr-bar relative mx-auto flex h-[60px] max-w-[1240px] items-center gap-2 px-4 sm:px-8">
        {/* The app on a phone has no tab bar: Back, on every page but home. */}
        {!home && (
          <span data-tabs-only className="contents">
            <button type="button" data-back className="icon-btn -ms-2 me-1" aria-label={t("app.back")} onClick={() => (history.length > 1 ? router.back() : router.push(href("/")))}>
              <ChevronLeft size={24} className="rtl:rotate-180" />
            </button>
          </span>
        )}
        <Link href={href("/")} className="hdr-narrow me-4 inline-flex min-h-11 items-center rounded-md sm:me-7" aria-label={`${BRAND.name}: ${t("nav.home")}`} onClick={(e) => { close(); goHome(e, href("/")); }}>
          <Logo />
        </Link>

        <nav data-web-only className="hdr-narrow hidden items-center gap-1 md:flex">
          <div ref={toolsRef} className="relative">
            <button
              className="inline-flex h-9 items-center gap-1 rounded-lg px-3 pointer-coarse:h-11 text-[14px] font-medium text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink aria-expanded:bg-surface-2 aria-expanded:text-ink"
              aria-expanded={menu === "tools"}
              onClick={() => setMenu(menu === "tools" ? null : "tools")}
            >
              {t("nav.allTools")}
              <ChevronDown size={14} strokeWidth={2} className={`text-muted transition-transform duration-300 ease-(--ease-spring) ${menu === "tools" ? "rotate-180" : ""}`} />
            </button>
            {menu === "tools" && (
              <div className="fixed inset-x-0 top-[64px] mx-auto max-w-[1240px] px-4 sm:px-8">
                <div className="unfold mega">
                  <div className="mega-pdf">
                    {CATEGORIES.map((c) => (
                      <div key={c.id} className="min-w-0">
                        <p className="mega-title">{t(`cat.${c.id}`)}</p>
                        {TOOLS.filter((x) => x.category === c.id).map((tool) => (
                          <Link key={tool.id} href={href(`/${tool.slug}`)} className="mega-link" onClick={close}>
                            {t(`tool.${tool.id}.name`)}
                          </Link>
                        ))}
                      </div>
                    ))}
                  </div>
                  {/* The other families live in English, under /en. */}
                  <div className="mega-fams">
                    {FAMILIES.filter((f) => f.id !== "pdf").map((f) => (
                      <Link key={f.id} href={`/en/${f.slug}`} className="mega-fam" onClick={close}>{f.name}</Link>
                    ))}
                    <Link href={`${href("/")}#tools`} className="mega-all" onClick={close}>
                      {t("nav.allTools")} <ChevronDown size={14} aria-hidden className="-rotate-90 rtl:rotate-90" />
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </div>
          <Link href={href("/workflows")} aria-current={pathname.endsWith("/workflows") ? "page" : undefined} className="inline-flex h-9 items-center rounded-lg px-3 text-[14px] pointer-coarse:h-11 font-medium text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink aria-[current]:bg-surface-2 aria-[current]:text-ink">
            {t("nav.workflows")}
          </Link>
          <Link href={href("/guide")} aria-current={pathname.endsWith("/guide") ? "page" : undefined} className="inline-flex h-9 items-center rounded-lg px-3 text-[14px] pointer-coarse:h-11 font-medium text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink aria-[current]:bg-surface-2 aria-[current]:text-ink">
            {t("foot.guide")}
          </Link>
        </nav>

        {/* Beside the sidebar: the way back to every tool, on every page but home. */}
        <span data-web-only className="hdr-wide">
          {home ? <span className="hdr-label">{t("nav.home")}</span> : (
            <Link href={`${href("/")}#tools`} className="hdr-back"><ChevronLeft size={16} aria-hidden className="rtl:rotate-180" /> {t("nav.allTools")}</Link>
          )}
        </span>

        <div className="ms-auto flex items-center gap-1">
          <div ref={langRef} data-web-only className="relative hidden sm:block">
            <button
              className="icon-btn h-9 w-auto gap-1.5 px-3 text-[13px] aria-expanded:bg-surface-2"
              aria-label={`${t("nav.language")}: ${locale === "zh-cn" ? "简" : locale === "zh-tw" ? "繁" : locale.toUpperCase()}`}
              aria-expanded={menu === "lang"}
              onClick={() => setMenu(menu === "lang" ? null : "lang")}
            >
              <Globe2 size={16} strokeWidth={1.75} />
              <span className="font-medium uppercase">{locale === "zh-cn" ? "简" : locale === "zh-tw" ? "繁" : locale}</span>
            </button>
            {menu === "lang" && (
              <div className="unfold absolute end-0 top-12 grid w-[420px] grid-cols-2 gap-0.5 rounded-2xl border border-line bg-surface p-1.5 shadow-lift">
                {/* Plain links to this page in each language: they work without
                    scripts, open in a new tab, and a language change loads a
                    new root layout (<html lang>) anyway. */}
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
                    className={`rounded-lg px-3 py-1.5 text-start text-[14px] transition-colors hover:bg-surface-2 ${l.code === locale ? "bg-surface-2 font-medium text-ink" : "text-ink-2"}`}
                  >
                    {l.name}
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* Always in view, on every screen size: the owner's support page (Coffee.tsx). */}
          <CoffeeLink where="header" className="coffee-pill">
            <CoffeeCup size={20} />
            <span className="coffee-label">{t("support.coffee")}</span>
          </CoffeeLink>

          {/* search: a field on wide screens, an icon on phones; both open the command bar */}
          <button type="button" data-command className="hdr-narrow hidden h-9 w-[240px] items-center gap-2 rounded-full border border-line bg-surface ps-3.5 pe-2 text-[13px] text-muted transition-colors hover:border-line-strong lg:inline-flex" title={t("cmd.label")} aria-keyshortcuts="/" onClick={openCommandBar}>
            {/* Named by its visible words (an aria-label must contain them, WCAG 2.5.3), the key hint left out. */}
            <Search size={15} strokeWidth={1.75} aria-hidden />
            <span className="flex-1 text-start">{t("home.searchPlaceholder")}</span>
            <kbd aria-hidden className="rounded border border-line px-1.5 font-mono text-[12px] leading-5">/</kbd>
          </button>
          <button type="button" data-tabs-hide className="icon-btn lg:hidden" aria-label={t("cmd.label")} title={t("cmd.label")} onClick={openCommandBar}>
            <Search size={18} strokeWidth={1.75} />
          </button>

          {/* The app has the theme in its Settings. */}
          <span data-web-only data-tabs-hide className="contents"><ThemeMenu /></span>

          <button data-web-only data-tabs-hide className="icon-btn md:hidden" aria-label={t("nav.menu")} aria-haspopup="dialog" aria-expanded={menu === "mobile"} onClick={() => setMenu("mobile")}>
            <Menu size={22} />
          </button>
        </div>
      </div>

      {menu === "mobile" && (
        <div ref={mobileRef} className="rise fixed inset-0 z-50 flex flex-col bg-bg md:hidden" role="dialog" aria-modal aria-label={t("nav.menu")}>
          <div className="flex h-16 items-center justify-between border-b border-line px-4">
            <Logo />
            <button className="icon-btn" aria-label={t("nav.close")} onClick={close}>
              <X size={22} />
            </button>
          </div>
          <div className="flex-1 overflow-auto px-4 pb-10 pt-4">
            <div className="mb-6 flex gap-2">
              <Link href={href("/workflows")} className="btn btn-quiet btn-sm flex-1">{t("nav.workflows")}</Link>
              <Link href={href("/guide")} className="btn btn-quiet btn-sm flex-1">{t("foot.guide")}</Link>
            </div>
            {CATEGORIES.map((c, ci) => (
              <div key={c.id} className="stagger mb-7" style={{ "--i": ci } as React.CSSProperties}>
                <p className="mb-1 text-[13px] font-semibold text-muted">{t(`cat.${c.id}`)}</p>
                <ul>
                  {TOOLS.filter((x) => x.category === c.id).map((tool) => (
                    <li key={tool.id}>
                      <Link href={href(`/${tool.slug}`)} className="group flex items-center gap-3 rounded-lg px-1 py-1.5 text-[16px] transition-colors hover:bg-surface-2">
                        <ToolIcon tool={tool} size={32} />
                        {t(`tool.${tool.id}.name`)}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div className="mb-8 flex flex-wrap gap-2">
              {FAMILIES.filter((f) => f.id !== "pdf").map((f) => (
                <Link key={f.id} href={`/en/${f.slug}`} className="rounded-lg border border-line px-3 py-1.5 text-[14px] text-ink-2">{f.name}</Link>
              ))}
            </div>
            <p className="mt-2 mb-1.5 text-[13px] font-semibold text-muted">{t("theme.label")}</p>
            <ThemeSwitch />
            <label className="mt-6 block text-[13px] font-semibold text-muted" htmlFor="m-lang">{t("nav.language")}</label>
            <select id="m-lang" className="field mt-1.5" value={locale} onChange={(e) => switchLocale(e.target.value as Locale)}>
              {LOCALES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
          </div>
        </div>
      )}
    </header>
  );
}
