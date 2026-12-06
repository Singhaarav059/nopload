"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useI18n } from "./I18n";
import { THEME_COLOR, THEME_KEY, THEMES, type Theme } from "@/lib/theme";

const ICONS = { system: Monitor, light: Sun, dark: Moon } as const;

// Theme changes made on this page, so every menu instance re-reads.
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const read = (): Theme => {
  const t = document.documentElement.dataset.theme;
  return t === "light" || t === "dark" ? t : "system";
};

function apply(theme: Theme) {
  const root = document.documentElement;
  const set = () => {
    if (theme === "system") delete root.dataset.theme;
    else root.dataset.theme = theme;
    // The browser bar follows: one colour for a chosen theme, the
    // light/dark pair for the device's.
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
      m.content = theme === "system" ? (m.media.includes("dark") ? THEME_COLOR.dark : THEME_COLOR.light) : THEME_COLOR[theme];
    });
    // After the change: a view transition runs this callback later.
    listeners.forEach((fn) => fn());
  };
  // Cross-fade the whole page where the browser can.
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (document.startViewTransition && !reduce) document.startViewTransition(set);
  else set();
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* storage blocked: the choice lasts for this page */
  }
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, read, () => "system" as Theme);
  return [theme, apply] as const;
}

// The header's pull cord: one tug flips light and dark, the new palette opening as a circle from the cord.
// The three-way choice (with "device setting") stays in the phone menu and settings (ThemeSwitch below).
export function ThemeMenu() {
  const { t } = useI18n();
  const [theme, setTheme] = useTheme();
  const ref = useRef<HTMLButtonElement>(null);
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const read = () => setDark(document.documentElement.dataset.theme === "dark" || (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches));
    read();
    const off = subscribe(read);
    return () => { off(); };
  }, [theme]);
  const pull = () => {
    const next: Theme = dark ? "light" : "dark";
    const el = ref.current;
    if (el) { el.classList.remove("pulled"); void el.offsetWidth; el.classList.add("pulled"); }
    const r = el?.getBoundingClientRect();
    const x = r ? r.left + r.width / 2 : innerWidth - 40, y = r ? r.bottom : 40;
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
    if (!doc.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) { setTheme(next); return; }
    const vt = doc.startViewTransition(() => setTheme(next));
    vt.ready.then(() => {
      const rad = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      document.documentElement.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${rad}px at ${x}px ${y}px)`] }, { duration: 520, easing: "cubic-bezier(.65,0,.35,1)", pseudoElement: "::view-transition-new(root)" });
    }).catch(() => {});
  };
  return (
    <button ref={ref} type="button" className="cord" aria-label={`${t("theme.label")}: ${t(dark ? "theme.dark" : "theme.light")}`} aria-pressed={dark} onClick={pull} onAnimationEnd={() => ref.current?.classList.remove("pulled")}>
      <svg viewBox="0 0 20 64" aria-hidden><line x1="10" y1="-8" x2="10" y2="46" /><circle cx="10" cy="52" r="5.5" /><circle cx="10" cy="52" r="2" className="cord-dot" /></svg>
    </button>
  );
}

// The same three choices as a segmented control, for the phone menu.
export function ThemeSwitch() {
  const { t } = useI18n();
  const [theme, setTheme] = useTheme();
  return (
    <div role="radiogroup" aria-label={t("theme.label")} className="grid grid-cols-3 gap-1 rounded-full border border-line bg-surface p-1">
      {THEMES.map((option) => {
        const OptionIcon = ICONS[option];
        return (
          <button
            key={option}
            role="radio"
            aria-checked={theme === option}
            onClick={() => setTheme(option)}
            className="flex h-9 items-center justify-center gap-1.5 rounded-full text-[13px] text-ink-2 transition-colors aria-checked:bg-ink aria-checked:text-bg"
          >
            <OptionIcon size={14} strokeWidth={1.75} aria-hidden />
            {t(`theme.${option}`)}
          </button>
        );
      })}
    </div>
  );
}
