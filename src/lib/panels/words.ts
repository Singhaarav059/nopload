// The words of the panels shared by the kit's tools and the PDF pages: reviews, file checks,
// playback and speech, split and merge previews, the guided workflows. pm("English, {n}", { n }):
// the English is the key, written out in full at the call, so `node scripts/kit-i18n.mjs check`
// can find it; the translations are src/lib/panels/<locale>.json, loaded only on a page that
// shows a panel. Until then, and on the server, it's English.
import { format } from "../i18n/format";

type Words = Record<string, string>;
export type PanelT = (en: string, vars?: Record<string, string | number>) => string;
const LOAD: Record<string, () => Promise<{ default: Words }>> = {
  "es": () => import("./es.json"),
  "fr": () => import("./fr.json"),
  "de": () => import("./de.json"),
  "it": () => import("./it.json"),
  "pt": () => import("./pt.json"),
  "ja": () => import("./ja.json"),
  "ru": () => import("./ru.json"),
  "ko": () => import("./ko.json"),
  "zh-cn": () => import("./zh-cn.json"),
  "zh-tw": () => import("./zh-tw.json"),
  "ar": () => import("./ar.json"),
  "bg": () => import("./bg.json"),
  "ca": () => import("./ca.json"),
  "nl": () => import("./nl.json"),
  "el": () => import("./el.json"),
  "hi": () => import("./hi.json"),
  "id": () => import("./id.json"),
  "ms": () => import("./ms.json"),
  "pl": () => import("./pl.json"),
  "sv": () => import("./sv.json"),
  "th": () => import("./th.json"),
  "tr": () => import("./tr.json"),
  "uk": () => import("./uk.json"),
  "vi": () => import("./vi.json"),
  "sw": () => import("./sw.json"),
  "bn": () => import("./bn.json"),
  "ta": () => import("./ta.json"),
  "te": () => import("./te.json"),
  "mr": () => import("./mr.json"),
  "ur": () => import("./ur.json"),
  "fa": () => import("./fa.json"),
};

const make = (words: Words, lang: string): PanelT => (en, vars) => format(words[en] || en, vars, lang);
const english = make({}, "en");
let now: PanelT = english, wanted = "en";
const listeners = new Set<() => void>();

export async function loadPanels(locale: string) {
  if (wanted === locale) return;
  wanted = locale;
  let words: Words = {};
  try { words = (await LOAD[locale]?.())?.default ?? {}; } catch { if (wanted === locale) wanted = ""; return; }
  if (wanted !== locale) return;
  now = make(words, locale);
  for (const f of listeners) f();
}
export const pm: PanelT = (en, vars) => now(en, vars);
export const panelStore = {
  subscribe: (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; },
  get: () => now,
  server: () => english,
};
