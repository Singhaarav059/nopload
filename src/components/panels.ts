"use client";
import { useEffect, useSyncExternalStore } from "react";
import { loadPanels, panelStore } from "@/lib/panels/words";
import { useI18n } from "./I18n";

// The shared panels' words in the page's language (src/lib/panels/words.ts).
export function usePanels() {
  const { locale } = useI18n();
  useEffect(() => { void loadPanels(locale); }, [locale]);
  return useSyncExternalStore(panelStore.subscribe, panelStore.get, panelStore.server);
}
