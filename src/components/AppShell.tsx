"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Home, LayoutGrid, Workflow, Settings2, Search, X, ChevronDown, BookOpenText, Menu } from "lucide-react";
import { useI18n } from "./I18n";
import { ThemeSwitch } from "./ThemeMenu";
import { ToolIcon } from "./ToolIcon";
import { IntentLink } from "./IntentLink";
import { RememberSwitch } from "./RecentFiles";
import { openCommandBar } from "./CommandBar";
import { CoffeeCup, CoffeeLink } from "./Coffee";
import { FAMILIES } from "@/lib/kit/types";
import { FAMILY_COLOUR } from "@/lib/palette";
import { CATEGORIES, TOOLS } from "@/lib/tools";
import { LOCALES, type Locale } from "@/lib/i18n/locales";
import { switchLanguage } from "@/lib/i18n/slugs";
import { goToLanguage } from "@/lib/session";
import { goHome } from "@/lib/home";
import { useDialog } from "@/lib/useDialog";
import { haptic, subscribeDevice, type Form, type Nav, type Os } from "@/lib/device";

// The installed app's frame (data-app on <html>, src/lib/device.ts). Each
// system gets the navigation its own apps have:
//   phones        a floating bar of five tabs, the chosen one an orange pill
//                 with its name, gliding from tab to tab
//   iPad, Mac     a sidebar of the tools by family
//   Android tablet, ChromeOS  a navigation rail
//   Windows       a navigation pane, the chosen item marked at its edge
// The website on a phone (or a window under 640 px) gets the phones' tab bar
// too, since 12-05: Home, Tools, Search, Workflows and More, one thumb away,
// with the site's own header (slimmer) and footer.

type Device = { os: Os | null; form: Form | null; nav: Nav | null; app: boolean; tabs: boolean };
const SERVER: Device = { os: null, form: null, nav: null, app: false, tabs: false };
let last: Device = SERVER;
const read = (): Device => {
  const d = document.documentElement.dataset;
  const next = { os: (d.os as Os) ?? null, form: (d.form as Form) ?? null, nav: (d.nav as Nav) ?? null, app: !!d.app, tabs: d.tabs !== undefined };
  if (next.os !== last.os || next.form !== last.form || next.nav !== last.nav || next.app !== last.app || next.tabs !== last.tabs) last = next;
  return last;
};

export function useDevice() {
  return useSyncExternalStore(subscribeDevice, read, () => SERVER);
}

type Sheet = null | "tools" | "settings";

export function AppShell() {
  const { os, form, nav, app, tabs } = useDevice();
  const [sheet, setSheet] = useState<Sheet>(null);
  // The sheets are built once, while the app is idle, and then only shown
  // and hidden: a tap opens one at once instead of first building a hundred
  // tool tiles.
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    if (!app && !tabs) return;
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(() => setWarm(true), { timeout: 4000 });
      return () => cancelIdleCallback(id);
    }
    const id = setTimeout(() => setWarm(true), 1500);
    return () => clearTimeout(id);
  }, [app, tabs]);
  // A page can open a sheet: the home's "Tools" tile (HomeBoard.tsx).
  useEffect(() => {
    const show = (e: Event) => {
      const kind = (e as CustomEvent).detail;
      if (kind === "tools" || kind === "settings") setSheet(kind);
    };
    window.addEventListener("nopload:sheet", show);
    return () => window.removeEventListener("nopload:sheet", show);
  }, []);
  const pathname = usePathname();
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setSheet(null);
  }
  useRipple(os === "android");
  // The website keeps its header in place (the coffee cup stays in view); the app tucks it away.
  useHeaderOnScroll(app && form === "phone");
  useMascotGaze();
  // Until the app has started (and in the page as built), the tab bar is
  // there anyway, hidden unless the page turns out to be the app on a phone
  // (app.css): the app's first frame already has it, instead of it arriving.
  if (!app && !tabs) return <TabBar open={setSheet} sheet={null} pre />;
  return (
    <>
      {tabs ? <TabBar open={setSheet} sheet={sheet} /> : <Side nav={nav} open={setSheet} />}
      {(["tools", "settings"] as const).map((kind) =>
        warm || sheet === kind ? <BottomSheet key={kind} os={os} phone={form === "phone"} kind={kind} open={sheet === kind} close={() => setSheet(null)} /> : null,
      )}
    </>
  );
}

type Tab = { id: string; label: string; icon: typeof Home; href?: string; sheet?: Exclude<Sheet, null>; action?: () => void; current: boolean };

function useTabs(): Tab[] {
  const { t, href } = useI18n();
  const pathname = usePathname();
  const { app } = useDevice();
  const home = href("/");
  const at = (p: string) => pathname === p || pathname === `${p}/`;
  const onTool = TOOLS.some((x) => x.id !== "view" && at(href(`/${x.slug}`)));
  if (!app) {
    // The website on a phone: every way in, one thumb away.
    return [
      { id: "home", label: t("nav.home"), icon: Home, href: home, current: at(home) },
      { id: "tools", label: t("app.tools"), icon: LayoutGrid, sheet: "tools", current: onTool },
      { id: "search", label: t("viewer.search"), icon: Search, action: openCommandBar, current: false },
      { id: "flows", label: t("nav.workflows"), icon: Workflow, href: href("/workflows"), current: at(href("/workflows")) },
      { id: "settings", label: t("nav.more"), icon: Menu, sheet: "settings", current: false },
    ];
  }
  return [
    { id: "home", label: t("nav.home"), icon: Home, href: home, current: at(home) },
    // The reader: recent files and the viewer, as a reader app's library.
    { id: "reader", label: t("app.reader"), icon: BookOpenText, href: href("/pdf-viewer"), current: at(href("/pdf-viewer")) },
    { id: "tools", label: t("app.tools"), icon: LayoutGrid, sheet: "tools", current: onTool },
    { id: "flows", label: t("nav.workflows"), icon: Workflow, href: href("/workflows"), current: at(href("/workflows")) },
    { id: "settings", label: t("app.settings"), icon: Settings2, sheet: "settings", current: false },
  ];
}

function TabBar({ open, sheet, pre }: { open: (s: Sheet) => void; sheet: Sheet; pre?: boolean }) {
  const { t } = useI18n();
  const tabs = useTabs();
  return (
    <nav aria-label={t("app.nav")} data-tabbar={pre ? "pre" : "pill"} className="app-tabbar">
      {tabs.map((tab) => {
        // A sheet tab is lit while its sheet is open, or while on one of its pages (Tools on a tool page).
        const on = sheet ? sheet === tab.sheet : !!tab.current;
        const body = (
          <>
            <span className="app-tab-icon"><tab.icon size={22} strokeWidth={on ? 2.2 : 1.8} /></span>
            <span className="app-tab-label"><span>{tab.label}</span></span>
          </>
        );
        return tab.href ? (
          <Link key={tab.id} href={tab.href} data-tab={tab.id} aria-current={on ? "page" : undefined} aria-label={tab.label} className="app-tab" onClick={(e) => { haptic(); open(null); if (tab.id === "home") goHome(e, tab.href!); }}>
            {body}
          </Link>
        ) : tab.action ? (
          <button key={tab.id} type="button" data-tab={tab.id} aria-label={tab.label} className="app-tab" onClick={() => { haptic(); open(null); tab.action!(); }}>
            {body}
          </button>
        ) : (
          <button key={tab.id} type="button" data-tab={tab.id} aria-expanded={on} aria-current={on ? "page" : undefined} aria-label={tab.label} className="app-tab" onClick={() => { haptic(); open(on ? null : tab.sheet!); }}>
            {body}
          </button>
        );
      })}
    </nav>
  );
}

// Phones: the header is clear over the top of the page and glass once it
// scrolls (data-scrolled), and goes out of sight while scrolling down,
// back as soon as the page scrolls up (data-hide-header), as apps do.
function useHeaderOnScroll(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const root = document.documentElement;
    let last = scrollY;
    let ticking = false;
    const update = () => {
      ticking = false;
      const y = scrollY;
      root.toggleAttribute("data-scrolled", y > 8);
      if (y < 80 || y < last - 6) root.removeAttribute("data-hide-header");
      else if (y > last + 6) root.setAttribute("data-hide-header", "");
      if (Math.abs(y - last) > 6) last = y;
    };
    const onScroll = () => {
      if (!ticking) requestAnimationFrame(update);
      ticking = true;
    };
    update();
    addEventListener("scroll", onScroll, { passive: true });
    return () => {
      removeEventListener("scroll", onScroll);
      root.removeAttribute("data-scrolled");
      root.removeAttribute("data-hide-header");
    };
  }, [on]);
}

// The mascots' eyes (Logo.tsx) follow the finger or the pointer, and go
// back to looking around a moment after it stops.
function useMascotGaze() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let idle = 0;
    const move = (e: PointerEvent) => {
      for (const m of document.querySelectorAll<HTMLElement>(".mascot")) {
        const r = m.getBoundingClientRect();
        if (!r.width) continue;
        const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height * 0.45);
        const d = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, d / 160);
        m.style.setProperty("--gx", `${((dx / d) * 1.1 * k).toFixed(2)}px`);
        m.style.setProperty("--gy", `${((dy / d) * 1.1 * k).toFixed(2)}px`);
        m.dataset.gaze = "";
      }
      clearTimeout(idle);
      idle = window.setTimeout(() => document.querySelectorAll<HTMLElement>(".mascot").forEach((m) => delete m.dataset.gaze), 2200);
    };
    addEventListener("pointermove", move, { passive: true });
    addEventListener("pointerdown", move, { passive: true });
    return () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerdown", move);
      clearTimeout(idle);
    };
  }, []);
}

// Android's ripple: where the finger lands on a control, for the CSS in app.css.
function useRipple(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const down = (e: PointerEvent) => {
      const el = (e.target as Element).closest?.<HTMLElement>(".btn, .icon-btn, .app-tab, .app-row, .fab");
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--rx", `${e.clientX - r.left}px`);
      el.style.setProperty("--ry", `${e.clientY - r.top}px`);
      el.removeAttribute("data-ripple");
      void el.offsetWidth;
      el.setAttribute("data-ripple", "");
      setTimeout(() => el.removeAttribute("data-ripple"), 560);
    };
    document.addEventListener("pointerdown", down, { passive: true });
    return () => document.removeEventListener("pointerdown", down);
  }, [on]);
}

function Side({ nav, open }: { nav: Nav | null; open: (s: Sheet) => void }) {
  const { t, href } = useI18n();
  const pathname = usePathname();
  const tabs = useTabs();
  const style = nav ?? "sidebar";
  const [shut, setShut] = useState<Set<string>>(new Set());
  if (nav === "rail") {
    return (
      <nav aria-label={t("app.nav")} data-side="rail" className="app-side">
        {tabs.map((tab) => {
          const body = (
            <>
              <span className="app-tab-icon"><tab.icon size={22} strokeWidth={tab.current ? 2.1 : 1.75} /></span>
              <span className="app-tab-label">{tab.label}</span>
            </>
          );
          return tab.href ? (
            <Link key={tab.id} href={tab.href} data-tab={tab.id} aria-current={tab.current ? "page" : undefined} className="app-tab" onClick={(e) => { haptic(); if (tab.id === "home") goHome(e, tab.href!); }}>{body}</Link>
          ) : (
            <button key={tab.id} type="button" data-tab={tab.id} aria-current={tab.current ? "page" : undefined} className="app-tab" onClick={() => { haptic(); open(tab.sheet!); }}>{body}</button>
          );
        })}
      </nav>
    );
  }
  const toggle = (id: string) => setShut((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  return (
    <nav aria-label={t("app.nav")} data-side={style} className="app-side">
      <div className="app-side-drag" />
      <ul className="app-side-top">
        {tabs.filter((x) => x.id !== "tools").map((tab) => (
          <li key={tab.id}>
            {tab.href ? (
              <Link href={tab.href} data-tab={tab.id} aria-current={tab.current ? "page" : undefined} className="app-side-item" onClick={(e) => tab.id === "home" && goHome(e, tab.href!)}>
                <tab.icon size={17} strokeWidth={1.75} /> {tab.label}
              </Link>
            ) : (
              <button type="button" data-tab={tab.id} className="app-side-item" onClick={() => open(tab.sheet!)}>
                <tab.icon size={17} strokeWidth={1.75} /> {tab.label}
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="app-side-list">
        {CATEGORIES.map((c) => {
          const closed = shut.has(c.id);
          return (
            <section key={c.id} data-cat={c.id}>
              <button type="button" className="app-side-head" aria-expanded={!closed} onClick={() => toggle(c.id)}>
                {t(`cat.${c.id}`)}
                <ChevronDown size={13} className="app-side-chev" />
              </button>
              {!closed && (
                <ul>
                  {TOOLS.filter((x) => x.category === c.id).map((tool) => {
                    const to = href(`/${tool.slug}`);
                    const on = pathname === to || pathname === `${to}/`;
                    return (
                      <li key={tool.id}>
                        <IntentLink href={to} aria-current={on ? "page" : undefined} className="app-side-item">
                          <ToolIcon tool={tool} size={22} />
                          <span className="truncate">{t(`tool.${tool.id}.name`)}</span>
                        </IntentLink>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </nav>
  );
}

// A sheet from the bottom on phones (drag it down to close), a centred panel
// on bigger screens. Closed, it stays built but out of the page (hidden).
function BottomSheet({ os, phone, kind, open, close }: { os: Os | null; phone: boolean; kind: Exclude<Sheet, null>; open: boolean; close: () => void }) {
  const { t } = useI18n();
  const { app } = useDevice();
  const title = kind === "tools" ? t("app.tools") : app ? t("app.settings") : t("nav.more");
  // A modal while open: focus inside, Tab kept in, Escape closes, focus back after.
  const ref = useDialog<HTMLDivElement>(open, close);
  const drag = useRef<{ y: number; dy: number; t: number } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const shut = () => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return close();
    setLeaving(true);
    setTimeout(() => {
      setLeaving(false);
      close();
    }, 260);
  };
  useEffect(() => {
    if (!open) return;
    // Back where it rests, if it was last dragged down to close.
    if (ref.current) {
      ref.current.style.transition = "";
      ref.current.style.translate = "";
    }
    document.documentElement.dataset.sheet = "";
    return () => {
      delete document.documentElement.dataset.sheet;
    };
  }, [open, ref]);
  const onDown = (e: React.PointerEvent) => {
    if (!phone) return;
    drag.current = { y: e.clientY, dy: 0, t: performance.now() };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !ref.current) return;
    d.dy = Math.max(0, e.clientY - d.y);
    ref.current.style.transition = "none";
    ref.current.style.translate = `0 ${d.dy}px`;
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d || !ref.current) return;
    ref.current.style.transition = "";
    const fast = d.dy / Math.max(1, performance.now() - d.t) > 0.6;
    if (d.dy > 120 || (fast && d.dy > 30)) {
      haptic();
      shut();
    } else ref.current.style.translate = "";
  };
  return (
    <div className="app-sheet-wrap" hidden={!open} data-leaving={leaving || undefined} data-phone={phone || undefined} data-os={os ?? undefined}>
      <button type="button" aria-label={t("nav.close")} className="app-sheet-scrim" onClick={shut} tabIndex={-1} />
      <div ref={ref} role="dialog" aria-modal aria-label={title} data-sheet={kind} className="app-sheet">
        <div className="app-sheet-grip" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <span aria-hidden className="app-sheet-handle" />
          <div className="flex items-center justify-between px-5 pb-2">
            <h2 className="text-[1.15rem] font-semibold tracking-[-0.02em]">{title}</h2>
            <button type="button" className="icon-btn" aria-label={t("nav.close")} onClick={shut}><X size={20} /></button>
          </div>
        </div>
        <div className="app-sheet-body">{kind === "tools" ? <ToolsList /> : <SettingsList />}</div>
      </div>
    </div>
  );
}

function ToolsList() {
  const { t, href } = useI18n();
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? TOOLS.filter((x) => `${t(`tool.${x.id}.name`)} ${t(`tool.${x.id}.desc`)}`.toLowerCase().includes(s)) : TOOLS;
  }, [q, t]);
  return (
    <div className="px-4 pb-6">
      <label className="relative mb-4 block">
        <span className="sr-only">{t("home.searchPlaceholder")}</span>
        <Search size={17} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("home.searchPlaceholder")} className="field ps-10" />
      </label>
      {/* The other families (images, data, developer…): each a page of its own tools. */}
      {!q && (
        <nav aria-label={t("nav.allTools")} className="app-fams" lang="en">
          {FAMILIES.filter((f) => f.id !== "pdf").map((f) => (
            <Link key={f.id} href={`/en/${f.slug}`} className="app-fam" style={{ "--fam": FAMILY_COLOUR[f.id] } as React.CSSProperties} onClick={() => haptic()}>
              <span className="dir-dot" aria-hidden />{f.name}
            </Link>
          ))}
        </nav>
      )}
      {CATEGORIES.map((c) => {
        const list = shown.filter((x) => x.category === c.id);
        if (!list.length) return null;
        return (
          <section key={c.id} data-cat={c.id} className="mb-5">
            <h3 className="mb-2 px-1 text-[13px] font-semibold text-(--tint-ink)">{t(`cat.${c.id}`)}</h3>
            <ul className="grid grid-cols-4 gap-x-2 gap-y-4 sm:grid-cols-6">
              {list.map((tool) => (
                <li key={tool.id}>
                  <IntentLink href={href(`/${tool.slug}`)} className="app-launch group" onClick={() => haptic()}>
                    <ToolIcon tool={tool} size={52} />
                    <span className="line-clamp-2 text-center text-[11.5px] leading-tight text-ink-2">{t(`tool.${tool.id}.name`)}</span>
                  </IntentLink>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function SettingsList() {
  const { t, href, locale } = useI18n();
  const pathname = usePathname();
  return (
    <div className="space-y-6 px-5 pb-8">
      <div>
        <p className="mb-2 text-[13px] font-semibold text-muted">{t("theme.label")}</p>
        <ThemeSwitch />
      </div>
      <div>
        <label className="mb-2 block text-[13px] font-semibold text-muted" htmlFor="app-lang">{t("nav.language")}</label>
        <select id="app-lang" className="field" value={locale} onChange={(e) => void goToLanguage(switchLanguage(pathname, e.target.value as Locale), () => confirm(t("session.notKept")))}>
          {LOCALES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
        </select>
      </div>
      <RememberSwitch />
      <ul className="app-group">
        {([["foot.guide", "/guide"], ["foot.faq", "/faq"], ["foot.features", "/features"], ["foot.privacy", "/privacy"], ["foot.about", "/about"], ["foot.licenses", "/licenses"]] as const).map(([k, p]) => (
          <li key={p}><Link href={href(p)} className="app-row">{t(k)}</Link></li>
        ))}
      </ul>
      <p><CoffeeLink where="more" className="app-row inline-flex items-center gap-2"><CoffeeCup size={20} /> {t("support.coffee")}</CoffeeLink></p>
    </div>
  );
}
