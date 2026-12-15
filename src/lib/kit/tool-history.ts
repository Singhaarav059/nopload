"use client";

import { useMemo, useSyncExternalStore } from "react";

export const FAVORITES = "kit-favorites";
export const RECENT = "kit-recent";
const listeners = new Set<() => void>();
const raw = (key: string) => { try { return localStorage.getItem(key) ?? "[]"; } catch { return "[]"; } };
const parse = (json: string): string[] => {
  try {
    const data: unknown = JSON.parse(json);
    return Array.isArray(data) ? data.filter((entry): entry is string => typeof entry === "string") : [];
  } catch { return []; }
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => { listeners.delete(listener); window.removeEventListener("storage", listener); };
};
const write = (key: string, items: string[]) => {
  try { localStorage.setItem(key, JSON.stringify(items)); } catch { /* storage unavailable */ }
  listeners.forEach((notify) => notify());
};

export function useToolHistory(key: typeof FAVORITES | typeof RECENT) {
  const json = useSyncExternalStore(subscribe, () => raw(key), () => "[]");
  return useMemo(() => parse(json), [json]);
}

export function toggleFavorite(slug: string) {
  const favorites = parse(raw(FAVORITES));
  write(FAVORITES, favorites.includes(slug) ? favorites.filter((id) => id !== slug) : [slug, ...favorites]);
}

export function rememberRecent(slug: string) {
  write(RECENT, [slug, ...parse(raw(RECENT)).filter((id) => id !== slug)].slice(0, 12));
}
