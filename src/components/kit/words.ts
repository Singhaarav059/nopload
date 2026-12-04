"use client";
import { createContext, useContext } from "react";
import { kui, type KitStrings, type KitUiKey } from "@/lib/kit/i18n";

// The workspace's own wording ("@ws.*" in the page language), for the parts of
// a tool page drawn below Generic: buttons, the file tray, results.
const Words = createContext<{ s?: KitStrings; lang: string }>({ lang: "en" });
export const KitWordsProvider = Words.Provider;
export function useKitWords() {
  const { s, lang } = useContext(Words);
  return (k: KitUiKey, v?: Record<string, string | number>) => kui(s, k, v, lang);
}
