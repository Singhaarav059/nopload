"use client";

import Link from "next/link";
import { IntentLink } from "@/components/IntentLink";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Search, Star, X } from "lucide-react";
import { FAMILY_TINT, type Family, type FamilyId } from "@/lib/kit/types";
import type { KitMeta } from "@/lib/kit";
import { kitMatcher } from "@/lib/kit/search";
import { FamilyChip } from "./FamilyChip";
import { Glyph } from "@/components/Glyph";
import { DropAnything } from "./DropAnything";
import { kui, type KitStrings, type KitUiKey } from "@/lib/kit/i18n";
import type { Locale } from "@/lib/i18n/locales";

const FAV_KEY = "kit-favorites";
const RECENT_KEY = "kit-recent";
const read = (k: string): string[] => { try { return JSON.parse(localStorage.getItem(k) ?? "[]"); } catch { return []; } };
const listeners = new Set<() => void>();
const write = (k: string, v: string[]) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); window.addEventListener("storage", l); return () => { listeners.delete(l); window.removeEventListener("storage", l); }; };
const raw = (k: string) => { try { return localStorage.getItem(k) ?? "[]"; } catch { return "[]"; } };
// The stored list, read without an effect; "[]" on the server.
function useStored(k: string): string[] {
  const s = useSyncExternalStore(subscribe, () => raw(k), () => "[]");
  return useMemo(() => { try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch { return []; } }, [s]);
}

export function useToolHistory() {
  const favs = useStored(FAV_KEY);
  const recent = useStored(RECENT_KEY);
  const toggleFav = (slug: string) => write(FAV_KEY, favs.includes(slug) ? favs.filter((s) => s !== slug) : [slug, ...favs]);
  return { favs, recent, toggleFav };
}

// Remember a tool as recently opened (called from the tool page).
export function rememberRecent(slug: string) {
  write(RECENT_KEY, [slug, ...read(RECENT_KEY).filter((s) => s !== slug)].slice(0, 12));
}

// `lang`: where the tools' pages are (kitLang); `ui`: the "@search." wording in the page's language.
export function KitSearch({ tools, families, compact, lang, ui }: { tools: KitMeta[]; families: Family[]; compact?: boolean; lang: Locale; ui: KitStrings }) {
  const w = (k: KitUiKey, v?: Record<string, string | number>) => kui(ui, k, v, lang);
  const [q, setQ] = useState("");
  const [fam, setFam] = useState<FamilyId | "all">("all");
  const { favs, recent, toggleFav } = useToolHistory();

  const bySlug = useMemo(() => new Map(tools.map((t) => [t.slug, t])), [tools]);
  const needle = q.trim().toLowerCase();
  const match = kitMatcher(needle);
  const groups = families
    .filter((f) => fam === "all" || f.id === fam)
    .map((f) => ({ f, list: tools.filter((t) => t.family === f.id && match(t)) }))
    .filter((g) => g.list.length);
  const total = groups.reduce((a, g) => a + g.list.length, 0);
  const pinned = favs.map((s) => bySlug.get(s)).filter(Boolean) as KitMeta[];
  const lately = recent.map((s) => bySlug.get(s)).filter(Boolean) as KitMeta[];

  return (
    <div>
      {!compact && <div className="mb-4"><DropAnything tools={tools} /></div>}
      <div className="sticky top-16 z-20 rounded-2xl bg-[color-mix(in_oklab,var(--bg)_86%,transparent)] py-3 backdrop-blur-[14px]">
        <label className="relative block">
          <span className="sr-only">{w("search.label")}</span>
          <Search size={18} strokeWidth={1.75} className="pointer-events-none absolute start-5 top-1/2 -translate-y-1/2 text-muted" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={w("search.placeholder", { n: tools.length })} className="field h-14 rounded-full ps-12 pe-12 text-[16px] shadow-card [&::-webkit-search-cancel-button]:hidden" />
          {q && <button type="button" onClick={() => setQ("")} aria-label={w("search.clear")} className="icon-btn absolute end-2.5 top-1/2 h-9 w-9 -translate-y-1/2"><X size={16} /></button>}
        </label>
        {families.length > 1 && (
          <div role="group" aria-label={w("page.families")} className="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
            {(["all", ...families.map((f) => f.id)] as const).map((id) => (
              <button key={id} type="button" aria-pressed={fam === id} data-cat={id === "all" ? undefined : FAMILY_TINT[id]} onClick={() => setFam(id)}
                className="flex h-9 shrink-0 items-center gap-2 rounded-full border border-line bg-surface px-3.5 text-[13px] font-medium text-ink-2 transition-[background-color,border-color,color] hover:border-line-strong hover:text-ink aria-pressed:border-transparent aria-pressed:bg-(--tint) aria-pressed:text-(--tint-ink) [&:not([data-cat])]:aria-pressed:bg-ink [&:not([data-cat])]:aria-pressed:text-bg">
                {id === "all" ? w("search.all", { n: tools.length }) : <>{families.find((f) => f.id === id)!.name} <span className="tabular">{tools.filter((t) => t.family === id).length}</span></>}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* On a family's page (compact), that family's favourites and recent tools:
          the home page has no shelf of its own since the redesign, and a star should show somewhere. */}
      {!needle && (pinned.length > 0 || lately.length > 0) && (
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          {pinned.length > 0 && <Shelf title={w("search.favs")} list={pinned} favs={favs} onFav={toggleFav} w={w} lang={lang} />}
          {lately.length > 0 && <Shelf title={w("search.recent")} list={lately.slice(0, 8)} favs={favs} onFav={toggleFav} w={w} lang={lang} />}
        </div>
      )}

      {total === 0 ? (
        <p className="py-20 text-center text-[1.2rem] text-muted">{w("search.none", { q })}</p>
      ) : (
        groups.map(({ f, list }) => (
          <section key={f.id} data-cat={FAMILY_TINT[f.id]} aria-label={f.name} className="pt-10">
            {families.length > 1 && (
              <header className="mb-4 flex items-center gap-3">
                <FamilyChip id={f.id} />
                <div className="min-w-0 flex-1">
                  <h3 className="display text-[1.4rem] sm:text-[1.6rem]"><Link href={`/${lang}/${f.slug}`} className="hover:underline">{f.name}</Link></h3>
                  <p className="text-[14px] text-muted">{f.blurb}</p>
                </div>
                <span className="pill tabular">{list.length}</span>
              </header>
            )}
            <ul className="cards">
              {(needle || compact || fam !== "all" ? list : list.slice(0, 12)).map((t) => <Row key={t.slug} t={t} fav={favs.includes(t.slug)} onFav={toggleFav} w={w} lang={lang} />)}
            </ul>
            {!needle && !compact && fam === "all" && list.length > 12 && (
              <Link href={`/${lang}/${f.slug}`} className="link-u mt-4 inline-block text-[14px] font-medium text-ink-2">{w("page.all", { n: list.length, family: lang === "en" ? f.name.toLowerCase() : f.name })} →</Link>
            )}
          </section>
        ))
      )}
    </div>
  );
}

type W = (k: KitUiKey, v?: Record<string, string | number>) => string;
function Shelf({ title, list, favs, onFav, w, lang }: { title: string; list: KitMeta[]; favs: string[]; onFav: (s: string) => void; w: W; lang: Locale }) {
  return (
    <section>
      <h3 className="eyebrow mb-3">{title}</h3>
      <ul className="cards cards-2">{list.map((t) => <Row key={t.slug} t={t} fav={favs.includes(t.slug)} onFav={onFav} w={w} lang={lang} />)}</ul>
    </section>
  );
}

function Row({ t, fav, onFav, w, lang }: { t: KitMeta; fav: boolean; onFav: (s: string) => void; w: W; lang: Locale }) {
  return (
    <li data-cat={FAMILY_TINT[t.family]} className="group relative">
      <IntentLink href={`/${lang}/${t.slug}`} data-kit={t.slug} className="tcard tcard-pin">
        <Glyph of={{ name: t.name, family: t.family, slug: t.slug }} size={0} className="card-still" />
        <span className="card-copy">
          <span className="card-name">{t.name}</span>
          <span className="card-desc">{t.desc}</span>
        </span>
      </IntentLink>
      <button type="button" aria-pressed={fav} aria-label={w(fav ? "search.unpin" : "search.pin", { name: t.name })} onClick={() => onFav(t.slug)} className="icon-btn absolute end-1.5 top-1.5 h-8 w-8 text-muted opacity-60 hover:opacity-100 aria-pressed:text-amber-500 aria-pressed:opacity-100">
        <Star size={15} fill={fav ? "currentColor" : "none"} />
      </button>
    </li>
  );
}
