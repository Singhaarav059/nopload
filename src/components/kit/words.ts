"use client";
import { createContext, useContext } from "react";
import { kui, type KitStrings, type KitUiKey } from "@/lib/kit/i18n";
import { format } from "@/lib/i18n/format";

// The workspace's own wording ("@ws.*" in the page language), for the parts of
// a tool page drawn below Generic: buttons, the file tray, results.
const Words = createContext<{ s?: KitStrings; lang: string }>({ lang: "en" });
export const KitWordsProvider = Words.Provider;
export function useKitWords() {
  const { s, lang } = useContext(Words);
  return (k: KitUiKey, v?: Record<string, string | number>) => kui(s, k, v, lang);
}

// A tool screen's own words (src/components/kit/custom/*) in the page language:
// t("English, {n} with placeholders", { n }). The English is the key, written out
// in full at the call: `node scripts/kit-i18n.mjs scan` collects every t("…"),
// N_("…") and km("…") literal into src/lib/kit/phrases.json, and the page ships
// only its own tool's phrases (src/lib/kit/phrases.ts).
export function useKitT() {
  const { s, lang } = useContext(Words);
  return (en: string, vars?: Record<string, string | number>) => format((s && s[en]) || en, vars, lang);
}
export type KitT = ReturnType<typeof useKitT>;
// The page language (for numbers and dates a screen writes).
export const useKitLang = () => useContext(Words).lang;
// Marks English kept in a constant (a toolbar's labels) so scan finds it; t() shows it later.
export const N_ = <T extends string>(en: T): T => en;
