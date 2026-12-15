"use client";

import { useRouter, usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Search, Moon, Sun, Monitor, CornerDownLeft, Clock, Sparkles, Wrench } from "lucide-react";
import { useI18n } from "./I18n";
import { ToolIcon } from "./ToolIcon";
import { useTheme } from "./ThemeMenu";
import { TOOLS, descKey, type Tool } from "@/lib/tools";
import { exampleIntent, rankTools } from "@/lib/sayings";
import { rankCatalog } from "@/lib/kit/search";
import { loadKitCatalog } from "@/lib/kit/catalog-client";
import type { KitMeta } from "@/lib/kit";
import { STATIC } from "@/lib/mode";
import { haptic, modKey } from "@/lib/device";
import { usePresence } from "@/lib/presence";

// The command bar: ⌘K or Ctrl+K anywhere (or the search button in the header
// or the app's navigation), then say what you want ("make it smaller", "join
// files", "dark") and Enter. Remembers the tools opened last.

const RECENT_KEY = "nopload:recent";
const POPULAR = ["view", "merge", "compress", "edit", "sign", "pdfToWord", "split"];
const OPEN_EVENT = "nopload:command";

// Anything can open it: dispatchEvent(new Event("nopload:command")).
export const openCommandBar = () => window.dispatchEvent(new Event(OPEN_EVENT));

const readRecent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
  } catch {
    return [];
  }
};

type Row = { id: string; label: string; hint?: string; tool?: Tool; icon?: React.ReactNode; run: () => void };

export function CommandBar() {
  const { t, href, locale } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // Opened from the keyboard (⌘K, many times a day): no animation either way. Opened by a click: it
  // focuses in, and both leave in 150 ms (motion.css).
  const [instant, setInstant] = useState(false);
  const [shown, closing] = usePresence(open, instant ? 0 : 150);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [kitIndex, setKitIndex] = useState<{ locale: string; items?: KitMeta[] }>();
  const [retry, setRetry] = useState(0);
  const wantsKit = open && !!q.trim();
  const currentIndex = kitIndex?.locale === locale ? kitIndex : undefined;
  useEffect(() => {
    if (!wantsKit) return;
    let live = true;
    loadKitCatalog(`/kit-index/${locale}.json`).then(
      (items) => { if (live) setKitIndex({ locale, items }); },
      () => { if (live) setKitIndex({ locale }); },
    );
    return () => { live = false; };
  }, [wantsKit, locale, retry]);
  const [, setTheme] = useTheme();
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const key = useSyncExternalStore(() => () => {}, modKey, () => "Ctrl");

  // A tool page opened: it goes to the front of the recent list.
  useEffect(() => {
    const tool = TOOLS.find((x) => pathname.endsWith(`/${x.slug}`) || pathname.endsWith(`/${x.slug}/`));
    if (!tool) return;
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify([tool.id, ...readRecent().filter((id) => id !== tool.id)].slice(0, 6)));
    } catch {
      // Storage blocked: no recent list, nothing else changes.
    }
  }, [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A page that took the keys for itself (the Document Editor's Ctrl+K link) keeps them.
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k" && !e.defaultPrevented) {
        e.preventDefault();
        setInstant(true);
        setQ("");
        setAt(0);
        setOpen((o) => !o);
      }
      // Escape closes it even before focus has reached it (a key pressed as it opens).
      if (e.key === "Escape" && !e.defaultPrevented) { setOpen(false); setQ(""); }
    };
    const onOpen = () => { setInstant(false); setQ(""); setAt(0); setOpen(true); };
    document.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  // The query is cleared as it opens, not as it closes, so the list doesn't change while it leaves.
  const close = () => setOpen(false);

  const rows = useMemo((): { title: string; rows: Row[] }[] => {
    if (!shown) return [];
    const go = (tool: Tool) => () => {
      haptic();
      close();
      router.push(href(`/${tool.slug}`));
    };
    const toolRow = (tool: Tool): Row => ({ id: tool.id, label: t(`tool.${tool.id}.name`), tool, run: go(tool) });
    const actions: Row[] = [
      { id: "dark", label: t("theme.dark"), icon: <Moon size={17} />, run: () => { setTheme("dark"); close(); } },
      { id: "light", label: t("theme.light"), icon: <Sun size={17} />, run: () => { setTheme("light"); close(); } },
      { id: "system", label: t("theme.system"), icon: <Monitor size={17} />, run: () => { setTheme("system"); close(); } },
    ];
    const s = q.trim().toLowerCase();
    if (!s) {
      const recent = readRecent().map((id) => TOOLS.find((x) => x.id === id)).filter((x): x is Tool => !!x);
      const popular = POPULAR.map((id) => TOOLS.find((x) => x.id === id)!).filter((x) => !recent.includes(x));
      return [
        ...(recent.length ? [{ title: t("cmd.recent"), rows: recent.map(toolRow) }] : []),
        { title: t("cmd.suggested"), rows: popular.map(toolRow) },
      ];
    }
    const main = TOOLS.map((tool) => ({
      slug: tool.slug, family: "pdf", name: t(`tool.${tool.id}.name`),
      desc: t(descKey(tool)), keywords: `${tool.id} ${tool.accept.join(" ")}`, tool,
    }));
    const seen = new Set(main.map((m) => m.slug));
    const extra = (currentIndex?.items ?? []).filter((item) => !seen.has(item.slug)).map((item) => ({ ...item, tool: undefined }));
    const ranked = rankCatalog(s, [...main, ...extra], locale, 9).map((item): Row => item.tool ? toolRow(item.tool) : ({
      id: `kit-${item.slug}`, label: item.name, icon: <Wrench size={16} aria-hidden />,
      run: () => { haptic(); close(); router.push(`/${STATIC ? "en" : locale}/${item.slug}`); },
    }));
    const primary = exampleIntent(s);
    const front = primary ? [toolRow(primary), ...ranked.filter((row) => row.id !== primary.id)] : ranked;
    const ids = new Set(front.map((row) => row.id));
    const found = [...front, ...rankTools(s, t).filter((tool) => !ids.has(tool.id)).map(toolRow)].slice(0, 9);
    const acts = actions.filter((a) => a.label.toLowerCase().includes(s) || t("theme.label").toLowerCase().includes(s));
    return [
      ...(found.length ? [{ title: t("app.tools"), rows: found }] : []),
      ...(acts.length ? [{ title: t("theme.label"), rows: acts }] : []),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, q, t, href, locale, currentIndex]);

  const flat = rows.flatMap((g) => g.rows);
  const current = Math.min(at, Math.max(0, flat.length - 1));

  useEffect(() => {
    if (!open) return;
    const trigger = document.activeElement;
    const modal = dialog.current;
    document.documentElement.dataset.sheet = "";
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      delete document.documentElement.dataset.sheet;
      if (trigger instanceof HTMLElement && trigger.isConnected && (modal?.contains(document.activeElement) || document.activeElement === document.body)) {
        trigger.focus({ preventScroll: true });
      }
    };
  }, [open]);

  useEffect(() => {
    list.current?.querySelector(`[data-index="${current}"]`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  if (!shown) return null;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.target instanceof HTMLButtonElement && e.key === "Enter") return;
    if (e.key === "Tab") {
      const stops = [...(dialog.current?.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled), a[href]') ?? [])].filter((el) => el.tabIndex >= 0 && el.getClientRects().length);
      const first = stops[0], last = stops.at(-1);
      if (first && (e.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus();
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setAt((current + 1) % Math.max(1, flat.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setAt((current - 1 + flat.length) % Math.max(1, flat.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      flat[current]?.run();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };

  let index = -1;
  return (
    <div className="cmd-wrap" onKeyDown={onKey} data-closing={closing || undefined} data-instant={instant || undefined}>
      <button type="button" aria-label={t("nav.close")} tabIndex={-1} className="cmd-scrim" onClick={close} />
      <div ref={dialog} role="dialog" aria-modal aria-label={t("cmd.label")} className="cmd">
        <label className="cmd-field">
          <Search size={19} strokeWidth={1.8} className="shrink-0 text-muted" />
          <input
            ref={input}
            role="combobox"
            aria-expanded
            aria-controls="cmd-list"
            aria-activedescendant={flat[current] ? `cmd-${flat[current].id}` : undefined}
            aria-label={t("cmd.label")}
            placeholder={t("cmd.placeholder")}
            value={q}
            onChange={(e) => { setQ(e.target.value); setAt(0); }}
            className="min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-muted"
          />
          <kbd className="cmd-kbd">Esc</kbd>
        </label>
        <ul ref={list} id="cmd-list" role="listbox" className="cmd-list">
          {rows.map((g) => (
            <li key={g.title} role="presentation">
              <p className="cmd-group">
                {g.title === t("cmd.recent") ? <Clock size={12} /> : g.title === t("cmd.suggested") ? <Sparkles size={12} /> : null}
                {g.title}
              </p>
              <ul role="presentation">
                {g.rows.map((r) => {
                  index++;
                  const i = index;
                  return (
                    <li
                      key={r.id}
                      id={`cmd-${r.id}`}
                      role="option"
                      aria-selected={i === current}
                      data-index={i}
                      className="cmd-row"
                      style={{ "--i": i } as React.CSSProperties}
                      onPointerMove={() => i !== current && setAt(i)}
                      onClick={r.run}
                    >
                      {r.tool ? <ToolIcon tool={r.tool} size={30} /> : <span className="grid h-[30px] w-[30px] place-items-center rounded-[10px] bg-surface-2 text-ink-2">{r.icon}</span>}
                      <span className="min-w-0 flex-1 truncate">{r.label}</span>
                      {i === current && <CornerDownLeft size={15} className="text-muted" />}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
          {!flat.length && currentIndex?.items && <li className="px-4 py-8 text-center text-[14px] text-muted">{t("cmd.none")}</li>}

        </ul>
        {wantsKit && !currentIndex?.items && <div className="flex items-center justify-between gap-3 px-4 py-2 text-sm text-muted">
          <span role="status">{t(currentIndex ? "res.error" : "viewer.loading")}</span>
          {currentIndex && <button className="btn btn-quiet btn-sm" type="button" onClick={() => { setKitIndex(undefined); setRetry((n) => n + 1); input.current?.focus(); }}>{t("res.retry")}</button>}
        </div>}
        <p className="cmd-foot">{t("cmd.hint", { key })}</p>
      </div>
    </div>
  );
}
